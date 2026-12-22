"""E.03 Archive Benchmark: Synthetic busy-hour tick + L2 depth archival.

Generates a deterministic busy-hour BTC tick + L2 depth dataset inside an OS
temporary directory (leaving zero .parquet or .jsonl artifacts in the repo),
compares raw JSONL, gzip JSONL, and Parquet (snappy / zstd) storage sizes,
projects 30-day retention footprint, and benchmarks DuckDB analytical queries
when duckdb and pyarrow are installed.

Gracefully falls back to compressed gzip JSONL benchmarking if duckdb or
pyarrow are unavailable.

Usage:
    python scripts/research/duckdb_parquet_archive.py
"""

from __future__ import annotations

import gzip
import json
import os
import platform
import random
import statistics
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

SEED = 20261222
HOUR_OPEN_MS = 1_766_371_200_000  # 2025-12-22T02:40:00Z (deterministic epoch anchor)
TICK_COUNT = 60_000
DEPTH_COUNT = 12_000
HOURS_IN_30_DAYS = 24 * 30
MIB = 1024 * 1024
GIB = 1024 * 1024 * 1024


def generate_busy_hour_dataset(
    seed: int = SEED,
    tick_count: int = TICK_COUNT,
    depth_count: int = DEPTH_COUNT,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Generate deterministic busy-hour aggTrade ticks and L2 depth changes."""
    rng = random.Random(seed)
    base_price = 89_250.0
    price = base_price
    agg_trade_id = 510_000_000

    ticks: list[dict[str, Any]] = []
    gt_buy_vol = 0.0
    gt_sell_vol = 0.0
    gt_notional = 0.0
    gt_min_price = float("inf")
    gt_max_price = float("-inf")

    for i in range(tick_count):
        # Burst multiple prints into shared millisecond timestamps to stress ordering
        burst_slot = i // 4
        ts_ms = HOUR_OPEN_MS + min(3_599_999, int(burst_slot * (3_600_000 / (tick_count / 4))))
        price = round(max(1_000.0, price + rng.choice([-2.5, -1.0, -0.5, 0.0, 0.5, 1.0, 2.5])), 2)
        qty = round(max(0.001, rng.lognormvariate(-2.6, 1.1)), 6)
        is_buyer_maker = rng.random() < 0.495
        agg_trade_id += 1
        receipt_ms = ts_ms + rng.randint(4, 38)

        ticks.append(
            {
                "agg_trade_id": agg_trade_id,
                "exchange_time_ms": ts_ms,
                "receipt_time_ms": receipt_ms,
                "venue": "BINANCE_PERP",
                "symbol": "BTCUSDT",
                "price": price,
                "quantity": qty,
                "is_buyer_maker": is_buyer_maker,
                "feed_quality": "LIVE",
                "feature_version": "e3.v1",
            }
        )

        if is_buyer_maker:
            gt_sell_vol += qty
        else:
            gt_buy_vol += qty
        gt_notional += price * qty
        if price < gt_min_price:
            gt_min_price = price
        if price > gt_max_price:
            gt_max_price = price

    depth_events: list[dict[str, Any]] = []
    seq = 9_000_000
    depth_price = base_price
    gt_bid_events = 0
    gt_ask_events = 0

    for i in range(depth_count):
        ts_ms = HOUR_OPEN_MS + min(3_599_999, int(i * (3_600_000 / depth_count)))
        receipt_ms = ts_ms + rng.randint(5, 45)
        seq += 1
        side = "BID" if (i % 2 == 0) else "ASK"
        if side == "BID":
            gt_bid_events += 1
            level_offset = -rng.randint(1, 25) * 5.0
        else:
            gt_ask_events += 1
            level_offset = rng.randint(1, 25) * 5.0
        level_price = round(depth_price + level_offset, 2)
        action = rng.choices(["UPDATE", "ADD", "REMOVE"], weights=[0.6, 0.25, 0.15], k=1)[0]
        new_qty = 0.0 if action == "REMOVE" else round(max(0.01, rng.lognormvariate(0.3, 0.9)), 4)

        depth_events.append(
            {
                "sequence_id": seq,
                "exchange_time_ms": ts_ms,
                "receipt_time_ms": receipt_ms,
                "venue": "BINANCE_PERP",
                "symbol": "BTCUSDT",
                "side": side,
                "action": action,
                "price": level_price,
                "quantity": new_qty,
                "feed_quality": "LIVE",
                "feature_version": "e3.v1",
            }
        )

    total_vol = gt_buy_vol + gt_sell_vol
    ground_truth = {
        "tick_count": tick_count,
        "depth_count": depth_count,
        "buy_volume": gt_buy_vol,
        "sell_volume": gt_sell_vol,
        "total_volume": total_vol,
        "delta": gt_buy_vol - gt_sell_vol,
        "vwap": gt_notional / total_vol if total_vol > 0 else 0.0,
        "min_price": gt_min_price,
        "max_price": gt_max_price,
        "bid_events": gt_bid_events,
        "ask_events": gt_ask_events,
    }
    return ticks, depth_events, ground_truth


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> int:
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        for row in rows:
            fh.write(json.dumps(row, separators=(",", ":")))
            fh.write("\n")
    return path.stat().st_size


def write_jsonl_gzip(path: Path, rows: list[dict[str, Any]], compresslevel: int = 6) -> int:
    with gzip.open(path, "wt", encoding="utf-8", newline="\n", compresslevel=compresslevel) as fh:
        for row in rows:
            fh.write(json.dumps(row, separators=(",", ":")))
            fh.write("\n")
    return path.stat().st_size


def benchmark_query(fn: Any, warmup_runs: int = 1, measured_runs: int = 5) -> dict[str, Any]:
    t0 = time.perf_counter()
    first_result = fn()
    cold_ms = (time.perf_counter() - t0) * 1000.0

    warm_latencies: list[float] = []
    for _ in range(max(0, warmup_runs - 1)):
        fn()
    for _ in range(measured_runs):
        ts = time.perf_counter()
        fn()
        warm_latencies.append((time.perf_counter() - ts) * 1000.0)

    return {
        "cold_ms": round(cold_ms, 3),
        "warm_median_ms": round(statistics.median(warm_latencies), 3),
        "warm_min_ms": round(min(warm_latencies), 3),
        "warm_max_ms": round(max(warm_latencies), 3),
        "result": first_result,
    }


def run_benchmark() -> dict[str, Any]:
    start_total = time.perf_counter()
    ticks, depth_events, gt = generate_busy_hour_dataset()

    duckdb_mod = None
    pa_mod = None
    pq_mod = None
    import_errors: list[str] = []

    try:
        import duckdb  # type: ignore

        duckdb_mod = duckdb
    except Exception as exc:  # pragma: no cover - fallback path
        import_errors.append(f"duckdb import failed: {exc}")

    try:
        import pyarrow as pa  # type: ignore
        import pyarrow.parquet as pq  # type: ignore

        pa_mod = pa
        pq_mod = pq
    except Exception as exc:  # pragma: no cover - fallback path
        import_errors.append(f"pyarrow import failed: {exc}")

    parquet_available = pa_mod is not None and pq_mod is not None
    duckdb_available = duckdb_mod is not None

    with tempfile.TemporaryDirectory(prefix="btc_e3_archive_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)

        # 1. Raw uncompressed JSONL
        ticks_jsonl = tmp_dir / "ticks.jsonl"
        depth_jsonl = tmp_dir / "depth.jsonl"
        t_raw = time.perf_counter()
        ticks_raw_bytes = write_jsonl(ticks_jsonl, ticks)
        depth_raw_bytes = write_jsonl(depth_jsonl, depth_events)
        raw_write_ms = (time.perf_counter() - t_raw) * 1000.0

        # 2. Gzip JSONL (always benchmarked as baseline / fallback)
        ticks_gz = tmp_dir / "ticks.jsonl.gz"
        depth_gz = tmp_dir / "depth.jsonl.gz"
        t_gz = time.perf_counter()
        ticks_gz_bytes = write_jsonl_gzip(ticks_gz, ticks)
        depth_gz_bytes = write_jsonl_gzip(depth_gz, depth_events)
        gz_write_ms = (time.perf_counter() - t_gz) * 1000.0

        raw_total_bytes = ticks_raw_bytes + depth_raw_bytes
        gz_total_bytes = ticks_gz_bytes + depth_gz_bytes

        formats: dict[str, Any] = {
            "raw_jsonl": {
                "ticks_bytes": ticks_raw_bytes,
                "depth_bytes": depth_raw_bytes,
                "total_bytes_per_hour": raw_total_bytes,
                "compression_ratio": 1.0,
                "bytes_per_row": round(raw_total_bytes / (TICK_COUNT + DEPTH_COUNT), 2),
                "projected_30d_mib": round((raw_total_bytes * HOURS_IN_30_DAYS) / MIB, 2),
                "projected_30d_gib": round((raw_total_bytes * HOURS_IN_30_DAYS) / GIB, 3),
                "write_ms": round(raw_write_ms, 2),
            },
            "gzip_jsonl": {
                "ticks_bytes": ticks_gz_bytes,
                "depth_bytes": depth_gz_bytes,
                "total_bytes_per_hour": gz_total_bytes,
                "compression_ratio": round(raw_total_bytes / gz_total_bytes, 2),
                "bytes_per_row": round(gz_total_bytes / (TICK_COUNT + DEPTH_COUNT), 2),
                "projected_30d_mib": round((gz_total_bytes * HOURS_IN_30_DAYS) / MIB, 2),
                "projected_30d_gib": round((gz_total_bytes * HOURS_IN_30_DAYS) / GIB, 3),
                "write_ms": round(gz_write_ms, 2),
            },
        }

        parquet_paths: dict[str, tuple[Path, Path]] = {}
        if parquet_available:
            ticks_table = pa_mod.Table.from_pylist(ticks)
            depth_table = pa_mod.Table.from_pylist(depth_events)

            for codec in ("snappy", "zstd"):
                t_pq = time.perf_counter()
                t_path = tmp_dir / f"ticks_{codec}.parquet"
                d_path = tmp_dir / f"depth_{codec}.parquet"
                pq_mod.write_table(
                    ticks_table,
                    t_path,
                    compression=codec,
                    compression_level=3 if codec == "zstd" else None,
                    use_dictionary=True,
                )
                pq_mod.write_table(
                    depth_table,
                    d_path,
                    compression=codec,
                    compression_level=3 if codec == "zstd" else None,
                    use_dictionary=True,
                )
                pq_write_ms = (time.perf_counter() - t_pq) * 1000.0
                t_bytes = t_path.stat().st_size
                d_bytes = d_path.stat().st_size
                tot_bytes = t_bytes + d_bytes
                parquet_paths[codec] = (t_path, d_path)
                formats[f"parquet_{codec}"] = {
                    "ticks_bytes": t_bytes,
                    "depth_bytes": d_bytes,
                    "total_bytes_per_hour": tot_bytes,
                    "compression_ratio": round(raw_total_bytes / tot_bytes, 2),
                    "bytes_per_row": round(tot_bytes / (TICK_COUNT + DEPTH_COUNT), 2),
                    "projected_30d_mib": round((tot_bytes * HOURS_IN_30_DAYS) / MIB, 2),
                    "projected_30d_gib": round((tot_bytes * HOURS_IN_30_DAYS) / GIB, 3),
                    "write_ms": round(pq_write_ms, 2),
                }

        # 3. Analytical query benchmarks (DuckDB over Parquet zstd, or gzip JSONL fallback)
        queries: dict[str, Any] = {}
        reconciliation: dict[str, Any] = {"engine": "none", "passed": False}

        if duckdb_available and "zstd" in parquet_paths:
            t_zstd, d_zstd = parquet_paths["zstd"]
            t_zstd_sql = t_zstd.as_posix()
            d_zstd_sql = d_zstd.as_posix()
            con = duckdb_mod.connect(database=":memory:")

            q_summary = benchmark_query(
                lambda: con.execute(
                    f"""
                    SELECT
                        COUNT(*) AS trade_count,
                        SUM(CASE WHEN is_buyer_maker THEN 0.0 ELSE quantity END) AS buy_vol,
                        SUM(CASE WHEN is_buyer_maker THEN quantity ELSE 0.0 END) AS sell_vol,
                        SUM(CASE WHEN is_buyer_maker THEN -quantity ELSE quantity END) AS delta,
                        SUM(price * quantity) / SUM(quantity) AS vwap,
                        MIN(price) AS min_price,
                        MAX(price) AS max_price
                    FROM read_parquet('{t_zstd_sql}')
                    """
                ).fetchone()
            )
            row = q_summary.pop("result")
            trade_count, buy_vol, sell_vol, delta, vwap, min_p, max_p = row
            queries["duckdb_parquet_zstd_tick_summary"] = q_summary

            q_bars = benchmark_query(
                lambda: con.execute(
                    f"""
                    SELECT
                        (exchange_time_ms // 300000) * 300000 AS bucket_5m_ms,
                        COUNT(*) AS trades,
                        SUM(quantity) AS volume,
                        SUM(CASE WHEN is_buyer_maker THEN -quantity ELSE quantity END) AS delta,
                        MIN(price) AS low_p,
                        MAX(price) AS high_p
                    FROM read_parquet('{t_zstd_sql}')
                    GROUP BY 1
                    ORDER BY 1
                    """
                ).fetchall()
            )
            bar_rows = q_bars.pop("result")
            q_bars["buckets_returned"] = len(bar_rows)
            queries["duckdb_parquet_zstd_5m_rollup"] = q_bars

            q_depth = benchmark_query(
                lambda: con.execute(
                    f"""
                    SELECT side, action, COUNT(*) AS cnt, SUM(quantity) AS total_qty
                    FROM read_parquet('{d_zstd_sql}')
                    GROUP BY 1, 2
                    ORDER BY 1, 2
                    """
                ).fetchall()
            )
            depth_rows = q_depth.pop("result")
            q_depth["groups_returned"] = len(depth_rows)
            queries["duckdb_parquet_zstd_depth_summary"] = q_depth

            # Verify exact reconciliation against generator ground truth
            vol_err = abs((buy_vol + sell_vol) - gt["total_volume"])
            delta_err = abs(delta - gt["delta"])
            vwap_err = abs(vwap - gt["vwap"])
            bid_cnt = sum(r[2] for r in depth_rows if r[0] == "BID")
            ask_cnt = sum(r[2] for r in depth_rows if r[0] == "ASK")
            passed = (
                trade_count == gt["tick_count"]
                and vol_err < 1e-6
                and delta_err < 1e-6
                and vwap_err < 1e-6
                and abs(min_p - gt["min_price"]) < 1e-6
                and abs(max_p - gt["max_price"]) < 1e-6
                and bid_cnt == gt["bid_events"]
                and ask_cnt == gt["ask_events"]
            )
            reconciliation = {
                "engine": "duckdb+parquet_zstd",
                "passed": passed,
                "trade_count": int(trade_count),
                "volume_abs_error": round(vol_err, 12),
                "delta_abs_error": round(delta_err, 12),
                "vwap_abs_error": round(vwap_err, 12),
                "bid_events": int(bid_cnt),
                "ask_events": int(ask_cnt),
            }
            con.close()
        else:
            # Pure-stdlib gzip JSONL scan fallback
            def scan_gzip() -> tuple[int, float, float]:
                cnt = 0
                b_vol = 0.0
                s_vol = 0.0
                with gzip.open(ticks_gz, "rt", encoding="utf-8") as fh:
                    for line in fh:
                        rec = json.loads(line)
                        cnt += 1
                        if rec["is_buyer_maker"]:
                            s_vol += rec["quantity"]
                        else:
                            b_vol += rec["quantity"]
                return cnt, b_vol, s_vol

            q_gz = benchmark_query(scan_gzip, warmup_runs=1, measured_runs=3)
            cnt, b_vol, s_vol = q_gz.pop("result")
            queries["stdlib_gzip_jsonl_tick_scan_fallback"] = q_gz
            vol_err = abs((b_vol + s_vol) - gt["total_volume"])
            reconciliation = {
                "engine": "stdlib_gzip_jsonl_fallback",
                "passed": cnt == gt["tick_count"] and vol_err < 1e-6,
                "trade_count": cnt,
                "volume_abs_error": round(vol_err, 12),
            }

        # Temp dir auto-cleans upon exiting context manager
        temp_dir_used = tmp_dir_str

    total_runtime_ms = (time.perf_counter() - start_total) * 1000.0

    report = {
        "benchmark": "E.03_duckdb_parquet_archive",
        "mode": "duckdb_parquet" if (duckdb_available and parquet_available) else "gzip_jsonl_fallback",
        "supabase_status": "DEFERRED",
        "temp_dir_cleaned": not os.path.exists(temp_dir_used),
        "environment": {
            "python": sys.version.split()[0],
            "platform": platform.platform(),
            "duckdb": getattr(duckdb_mod, "__version__", None),
            "pyarrow": getattr(pa_mod, "__version__", None),
            "import_errors": import_errors,
        },
        "dataset": {
            "seed": SEED,
            "tick_count": TICK_COUNT,
            "depth_count": DEPTH_COUNT,
            "total_rows": TICK_COUNT + DEPTH_COUNT,
            "window_ms": 3_600_000,
        },
        "formats": formats,
        "queries": queries,
        "reconciliation": reconciliation,
        "total_runtime_ms": round(total_runtime_ms, 2),
    }
    return report


def main() -> int:
    report = run_benchmark()
    print(json.dumps(report, indent=2))
    if not report["reconciliation"]["passed"]:
        print("ERROR: Reconciliation failed!", file=sys.stderr)
        return 1
    if not report["temp_dir_cleaned"]:
        print("ERROR: Temporary archive directory was not cleaned up!", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
