import { it, expect } from "vitest";
import { tdi, extremes } from "./Momentum";
it("warms up and handles one-way and flat closes", () => {
  const rows = Array.from({ length: 47 }, (_, time) => ({ time, close: time }));
  expect(tdi(rows)[45].v[2]).toBeNaN();
  expect(tdi(rows)[46].v).toEqual([100, 100, 100, 100, 100]);
  expect(tdi(rows.map((b) => ({ ...b, close: 1 })))[46].v[0]).toBe(50);
});
it("excludes today and requires complete UTC periods across January rollover", () => {
  const t = Date.UTC(2024, 0, 1) / 1000;
  const rows = Array.from({ length: 32 }, (_, i) => ({
    time: t - i * 86400,
    high: i || 999,
    low: -i,
  }));
  expect(extremes(rows, t).map((l) => l.price)).toEqual([
    1, -1, 7, -7, 31, -31,
  ]);
  expect(extremes(rows.slice(0, 8), t)).toHaveLength(4);
});
