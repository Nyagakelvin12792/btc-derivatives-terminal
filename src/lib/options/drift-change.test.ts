import { describe, it, expect } from 'vitest';
import { driftChange } from './drift-change';
import type { NetDriftPoint } from './net-drift';
const point = (minute: number, value: number) => ({ timestampMs: minute * 60_000, netDriftUsd: value } as NetDriftPoint);
describe('recent drift change', () => {
 it('shows improvement even when cumulative premium remains negative', () => {
  expect(driftChange([point(0,-200000),point(60,-130000)],60)).toBe(70000);
 });
 it('does not invent a baseline from a future point or a distant sample', () => {
  expect(driftChange([point(1,-200000),point(60,-130000)],60)).toBeNull();
  expect(driftChange([point(0,-200000),point(90,-130000)],60)).toBeNull();
  expect(driftChange([],60)).toBeNull();
 });
 it('shows deterioration while the cumulative level is still positive', () => {
  expect(driftChange([point(0,200000),point(15,130000)],15)).toBe(-70000);
 });
});
