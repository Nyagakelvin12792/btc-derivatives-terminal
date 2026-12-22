# E.03 Archive Benchmark — DuckDB + Parquet vs JSONL

**Status:** Measured locally (synthetic busy-hour benchmark)
**Supabase Status:** **DEFERRED** (zero live execution, zero paid cloud dependencies)
**Stray Repo Artifacts:** None (all temp files created inside OS `tempfile.TemporaryDirectory()` and verified deleted: `temp_dir_cleaned: true`)

---

## Command & Environment

```powershell
python -m pip install --user duckdb pyarrow --quiet
python scripts/research/duckdb_parquet_archive.py
```

| Field | Measured Value |
|---|---|
| Script | `scripts/research/duckdb_parquet_archive.py` |
| Benchmark mode | `duckdb_parquet` |
| Python | `3.13.5` |
| DuckDB | `2.0.1` |
| PyArrow | `24.0.0` |
| Platform | `Windows-10-10.0.19045-SP0` |
| Total benchmark runtime | `35,204.78 ms` |
| Temp directory cleaned | `true` |
| Import errors | `[]` |

---

## Synthetic Dataset

Deterministic seeded generator (`seed = 20261222`, window = `3,600,000 ms` / 1 hour, anchor epoch `1766371200000`):

- **Aggregate trade ticks:** `60,000` rows (~16.7 prints/sec, grouped into bursts of 4 prints sharing millisecond timestamps to stress tie-break ordering)
- **L2 depth changes:** `12,000` rows (~3.3 events/sec across bid/ask offsets and `UPDATE` / `ADD` / `REMOVE` actions)
- **Total rows:** `72,000` rows/hour

---

## Storage & Compression Comparison

| Format | Ticks (B/hr) | Depth (B/hr) | Combined (B/hr) | Compression Ratio | B/row | Projected 30d (MiB) | Projected 30d (GiB) | Write Time (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `raw_jsonl` | 14,423,596 | 2,912,667 | 17,336,263 | `1.00×` | 240.78 | 11,903.87 | 11.625 | 8,300.15 |
| `gzip_jsonl` (level 6) | 952,299 | 209,433 | 1,161,732 | `14.92×` | 16.14 | 797.70 | 0.779 | 6,478.65 |
| `parquet_snappy` | 1,515,305 | 317,683 | 1,832,988 | `9.46×` | 25.46 | 1,258.61 | 1.229 | 461.86 |
| `parquet_zstd` (level 3) | 993,163 | 189,879 | 1,183,042 | `14.65×` | 16.43 | 812.33 | 0.793 | 403.74 |

### Key Observation

- **`parquet_zstd` achieves `14.65×` compression** (`1.18 MB/hr`, projected `0.793 GiB` for 30 continuous busy hours) while writing **`16.0×` faster** than `gzip_jsonl` (`403.74 ms` vs `6,478.65 ms`) and supporting direct columnar DuckDB SQL queries without row-by-row JSON deserialization.
- On the tick table specifically, `gzip_jsonl` was slightly smaller (`952,299 B` vs `993,163 B`, `14.92×` vs `14.65×` overall), whereas `parquet_zstd` was smaller on L2 depth (`189,879 B` vs `209,433 B`).

---

## DuckDB Query Latency (over `parquet_zstd`)

All queries ran in-memory (`duckdb.connect(":memory:")`) directly against the compressed Parquet files in OS temp storage (1 cold run + 5 warm runs).

| Query | Cold (ms) | Warm Median (ms) | Warm Min (ms) | Warm Max (ms) | Notes |
|---|---:|---:|---:|---:|---|
| `duckdb_parquet_zstd_tick_summary` | 56.325 | 24.100 | 21.215 | 29.819 | Full-hour count, buy/sell vol, delta, VWAP, min/max |
| `duckdb_parquet_zstd_5m_rollup` | 33.155 | 35.219 | 32.553 | 41.474 | 12 five-minute buckets |
| `duckdb_parquet_zstd_depth_summary` | 33.165 | 33.241 | 29.010 | 40.219 | 6 side × action groups |

---

## Exact Ground-Truth Reconciliation

| Check | Measured Value |
|---|---|
| Engine | `duckdb+parquet_zstd` |
| Passed | `true` |
| `trade_count` | `60000` |
| `volume_abs_error` | `0.0` |
| `delta_abs_error` | `4.5e-11` |
| `vwap_abs_error` | `8.7e-11` |
| `bid_events` | `6000` |
| `ask_events` | `6000` |

---

## Raw JSON Output

```json
{
  "benchmark": "E.03_duckdb_parquet_archive",
  "mode": "duckdb_parquet",
  "supabase_status": "DEFERRED",
  "temp_dir_cleaned": true,
  "environment": {
    "python": "3.13.5",
    "platform": "Windows-10-10.0.19045-SP0",
    "duckdb": "2.0.1",
    "pyarrow": "24.0.0",
    "import_errors": []
  },
  "dataset": {
    "seed": 20261222,
    "tick_count": 60000,
    "depth_count": 12000,
    "total_rows": 72000,
    "window_ms": 3600000
  },
  "formats": {
    "raw_jsonl": {
      "ticks_bytes": 14423596,
      "depth_bytes": 2912667,
      "total_bytes_per_hour": 17336263,
      "compression_ratio": 1.0,
      "bytes_per_row": 240.78,
      "projected_30d_mib": 11903.87,
      "projected_30d_gib": 11.625,
      "write_ms": 8300.15
    },
    "gzip_jsonl": {
      "ticks_bytes": 952299,
      "depth_bytes": 209433,
      "total_bytes_per_hour": 1161732,
      "compression_ratio": 14.92,
      "bytes_per_row": 16.14,
      "projected_30d_mib": 797.7,
      "projected_30d_gib": 0.779,
      "write_ms": 6478.65
    },
    "parquet_snappy": {
      "ticks_bytes": 1515305,
      "depth_bytes": 317683,
      "total_bytes_per_hour": 1832988,
      "compression_ratio": 9.46,
      "bytes_per_row": 25.46,
      "projected_30d_mib": 1258.61,
      "projected_30d_gib": 1.229,
      "write_ms": 461.86
    },
    "parquet_zstd": {
      "ticks_bytes": 993163,
      "depth_bytes": 189879,
      "total_bytes_per_hour": 1183042,
      "compression_ratio": 14.65,
      "bytes_per_row": 16.43,
      "projected_30d_mib": 812.33,
      "projected_30d_gib": 0.793,
      "write_ms": 403.74
    }
  },
  "queries": {
    "duckdb_parquet_zstd_tick_summary": {
      "cold_ms": 56.325,
      "warm_median_ms": 24.1,
      "warm_min_ms": 21.215,
      "warm_max_ms": 29.819
    },
    "duckdb_parquet_zstd_5m_rollup": {
      "cold_ms": 33.155,
      "warm_median_ms": 35.219,
      "warm_min_ms": 32.553,
      "warm_max_ms": 41.474,
      "buckets_returned": 12
    },
    "duckdb_parquet_zstd_depth_summary": {
      "cold_ms": 33.165,
      "warm_median_ms": 33.241,
      "warm_min_ms": 29.01,
      "warm_max_ms": 40.219,
      "groups_returned": 6
    }
  },
  "reconciliation": {
    "engine": "duckdb+parquet_zstd",
    "passed": true,
    "trade_count": 60000,
    "volume_abs_error": 0.0,
    "delta_abs_error": 4.5e-11,
    "vwap_abs_error": 8.7e-11,
    "bid_events": 6000,
    "ask_events": 6000
  },
  "total_runtime_ms": 35204.78
}
```

---

## Limitations & Caveats

- **Synthetic data:** Projections (`bytes_per_hour × 720`) extrapolate one constant busy-hour distribution (`60k` ticks + `12k` depth deltas/hr) across 30 days. Real BTC market activity fluctuates significantly across quiet vs liquidation hours.
- **Unmodeled payloads:** Full options chains, skew surfaces, nested `settingsSnapshot` / `originalWalls` JSON blobs, and multi-venue duplication are excluded from this micro-benchmark and would increase absolute footprint.
- **Single-machine timing:** Write and query latencies reflect local Windows 10 disk/CPU conditions with OS page cache active for warm runs.
- **Cloud archival:** Supabase and any paid object storage remain **DEFERRED**.
