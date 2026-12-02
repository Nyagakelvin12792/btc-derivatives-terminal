import { describe, expect, it } from 'vitest';
import { detectVisitExhaustion } from '../exhaustion';

const trades = [0, 3000, 6000, 9000, 12000, 16000, 22000, 30000].map((timeMs, i) => ({
    timeMs, price: 100_005, signedBtc: i < 5 ? 0.3 : 0.04,
}));
describe('executed effort exhaustion', () => {
    it('identifies falling buy effort near resistance as a bearish candidate', () => {
        expect(detectVisitExhaustion(trades, 30_000, 99_995, 100_005)?.direction).toBe('BEARISH');
    });
    it('mirrors sell exhaustion at support', () => {
        expect(detectVisitExhaustion(trades.map((t) => ({ ...t, signedBtc: -t.signedBtc })), 30_000, 100_005, 100_015)?.direction).toBe('BULLISH');
    });
    it('rejects partial windows, sustained aggression, and price continuation', () => {
        expect(detectVisitExhaustion(trades.slice(1), 30_000, 99_995, 100_005)).toBeNull();
        expect(detectVisitExhaustion(trades.map((t) => ({ ...t, signedBtc: 0.3 })), 30_000, 99_995, 100_005)).toBeNull();
        expect(detectVisitExhaustion(trades.map((t, i) => ({ ...t, price: t.price + i * 20 })), 30_000, 99_995, 100_145)).toBeNull();
    });
});
