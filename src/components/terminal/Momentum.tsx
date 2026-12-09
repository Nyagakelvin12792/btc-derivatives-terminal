import React, { useEffect, useMemo, useState } from "react";
type Bar = { time: number; close: number };
export function tdi(bars: readonly Bar[]) {
  let gain = 0,
    loss = 0;
  const r: number[] = [];
  return bars.map(({ time, close }, i) => {
    if (!i) return { time, v: [] };
    const d = close - bars[i - 1].close;
    gain = (i <= 13 ? gain : (gain * 12) / 13) + Math.max(d, 0) / 13;
    loss = (i <= 13 ? loss : (loss * 12) / 13) + Math.max(-d, 0) / 13;
    if (i < 13) return { time, v: [] };
    r.push(gain + loss ? (100 * gain) / (gain + loss) : 50);
    const avg = (n: number) =>
      r.length < n ? NaN : r.slice(-n).reduce((a, b) => a + b, 0) / n;
    const m = avg(34),
      w =
        1.618 *
        Math.sqrt(r.slice(-34).reduce((a, b) => a + (b - m) ** 2, 0) / 34);
    return { time, v: [avg(2), avg(7), m, m + w, m - w] };
  });
}
export function Momentum({
  bars,
  x,
  inverse,
  hover,
  time,
  width,
}: {
  bars: readonly Bar[];
  x?: (t: number) => number | null;
  inverse?: (x: number) => number | null;
  hover?: (t: number | null) => void;
  time: number | null;
  width: number | null | undefined;
}) {
  const rows = useMemo(() => tdi(bars), [bars]);
  const points = rows
    .map((p) => ({ ...p, x: x?.(p.time) ?? NaN }))
    .filter((p) => p.x >= -100 && p.x <= (width ?? 2000) + 100);
  const active =
    time === null ? rows.at(-1) : rows.findLast((p) => p.time <= time);
  const colors = ["#24cf99", "#fa6679", "#e7bc58", "#629be9", "#629be9"];
  const cursor = time === null ? null : x?.(time);
  return (
    <div
      className="relative h-full cursor-crosshair"
      style={{ width: width ?? "100%" }}
      onPointerMove={(e) =>
        hover?.(
          inverse?.(e.clientX - e.currentTarget.getBoundingClientRect().left) ??
            null,
        )
      }
      onPointerLeave={() => hover?.(null)}
    >
      <div
        className="absolute top-2 right-2 text-xs"
        title="Wilder RSI 13 · simple averages 2, 7 and 34 · bands ±1.618 population standard deviations"
      >
        {["Fast", "Signal", "Base"].map((l, i) => (
          <span key={l} style={{ color: colors[i], marginLeft: 10 }}>
            {l} {Number.isFinite(active?.v[i]) ? active!.v[i].toFixed(1) : "—"}
          </span>
        ))}
      </div>
      <svg
        className="absolute top-9 overflow-hidden"
        width="100%"
        height="calc(100% - 38px)"
        aria-label="Traders Dynamic Index"
      >
        {[32, 50, 68].map((n) => (
          <g key={n}>
            <line
              x2="100%"
              y1={100 - n + "%"}
              y2={100 - n + "%"}
              stroke="#607389"
              strokeDasharray="4 5"
            />
            <text x="98%" y={100 - n + "%"} fill="#93a5bf" fontSize="10">
              {n}
            </text>
          </g>
        ))}
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${width || 1000} 100`}
          preserveAspectRatio="none"
        >
          {colors.map((c, i) => (
            <polyline
              key={c + i}
              points={points
                .filter((p) => Number.isFinite(p.v[i]))
                .map((p) => p.x + "," + (100 - p.v[i]))
                .join(" ")}
              fill="none"
              stroke={c}
              strokeWidth={i < 2 ? 1.9 : 1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {cursor != null && (
          <line
            x1={cursor}
            x2={cursor}
            y2="100%"
            stroke="#94a3b8"
            strokeDasharray="3 3"
          />
        )}
      </svg>
    </div>
  );
}
const day = 86400;
export function extremes(
  rows: { time: number; high: number; low: number }[],
  today: number,
) {
  const date = new Date(today * 1000),
    week = today - ((date.getUTCDay() + 6) % 7) * day;
  const month = (offset: number) =>
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1) / 1000;
  const map = new Map(rows.map((b) => [b.time, b]));
  return (
    [
      ["PD", today - day, today],
      ["PW", week - 7 * day, week],
      ["PM", month(-1), month(0)],
    ] as const
  ).flatMap(([name, start, end]) => {
    let high = -Infinity,
      low = Infinity;
    for (let t: number = start; t < end; t += day) {
      const b = map.get(t);
      if (
        !b ||
        !Number.isFinite(b.high) ||
        !Number.isFinite(b.low) ||
        b.high < b.low
      )
        return [];
      high = Math.max(high, b.high);
      low = Math.min(low, b.low);
    }
    return [
      { name: name + "H", price: high },
      { name: name + "L", price: low },
    ];
  });
}
export function PriorLabels({
  venue,
  asOf,
  y,
  height,
}: {
  venue: string;
  asOf: number;
  y: (p: number) => number | null | undefined;
  height: number;
}) {
  const today = Math.floor(asOf / 86400000) * day,
    key = venue + today;
  const [data, set] = useState<{
    key: string;
    levels: ReturnType<typeof extremes>;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      fetch(
        "/api/binance/history?interval=1d&limit=65&venue=" +
          encodeURIComponent(venue) +
          "&endTime=" +
          (today * 1000 - 1),
        { signal: controller.signal },
      )
        .then((r) => r.json())
        .then((d) => {
          if (!controller.signal.aborted)
            set({ key, levels: extremes(d.candles ?? [], today) });
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 300000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [venue, today, key]);
  const lanes: number[] = [];
  return (
    <>
      {(data?.key === key ? data.levels : [])
        .map((l) => ({ ...l, y: y(l.price) ?? NaN }))
        .filter((l) => l.y >= 0 && l.y < height)
        .sort((a, b) => a.y - b.y)
        .map((l) => {
          let lane = lanes.findIndex((v) => l.y - v > 19);
          if (lane < 0) lane = lanes.length;
          lanes[lane] = l.y;
          return (
            <span
              key={l.name}
              data-testid={"prior-" + l.name}
              className="pointer-events-none absolute z-20 -translate-y-1/2 rounded bg-slate-950/90 px-1 text-[11px] tabular-nums"
              style={{
                top: l.y,
                right: 88 + lane * 112,
                color: l.name.endsWith("H") ? "#fda4af" : "#5eead4",
              }}
            >
              {l.name} {l.price.toLocaleString()} ─
            </span>
          );
        })}
    </>
  );
}
