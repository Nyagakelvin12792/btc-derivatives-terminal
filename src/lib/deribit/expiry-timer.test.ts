import { describe, expect, it } from 'vitest';
import {
    buildExpiryCountdownSummary,
    classifyUtcSession,
    formatCountdownMs,
    parseDeribitExpiryCodeUtcMs,
} from './expiry-timer';

describe('Deribit expiry timer & London/NY session phases', () => {
    it('parses Deribit expiry codes strictly to 08:00 UTC', () => {
        const ts = parseDeribitExpiryCodeUtcMs('2DEC26');
        expect(ts).toBe(Date.UTC(2026, 11, 2, 8, 0, 0));
        expect(parseDeribitExpiryCodeUtcMs('31FEB26')).toBeNull();
        expect(parseDeribitExpiryCodeUtcMs('INVALID')).toBeNull();
    });

    it('formats countdowns cleanly across sub-day HH:MM:SS and multi-day formats', () => {
        expect(formatCountdownMs(0)).toBe('00:00:00');
        expect(formatCountdownMs(3_661_000)).toBe('01:01:01');
        expect(formatCountdownMs(2 * 86_400_000 + 5 * 3_600_000 + 7 * 60_000)).toBe('2d 5h 07m');
    });

    it('identifies Asia, London Open 08:00Z unpin, and NY reversal windows cleanly', () => {
        // 06:30 UTC (1.5h before 08:00Z London expiry -> Asia session + PIN_WINDOW)
        const preExpiry = Date.UTC(2026, 11, 2, 6, 30, 0);
        expect(classifyUtcSession(preExpiry).id).toBe('ASIA');
        const pinSummary = buildExpiryCountdownSummary({
            expirations: ['2DEC26', '4DEC26'],
            dtes: [0.06, 2.06],
            dteFilter: '0D',
            nowMs: preExpiry,
        });
        expect(pinSummary.activeExpiry.code).toBe('2DEC26');
        expect(pinSummary.activeExpiry.countdownText).toBe('01:30:00');
        expect(pinSummary.phase).toBe('PIN_WINDOW');
        expect(pinSummary.milestones).toHaveLength(4);
        expect(pinSummary.milestones[0].sessionTag).toBe('LONDON');

        // 08:30 UTC (just after London expiry -> POST_EXPIRY_UNPIN)
        const londonUnpin = Date.UTC(2026, 11, 2, 8, 30, 0);
        expect(classifyUtcSession(londonUnpin).id).toBe('LONDON');
        const unpinSummary = buildExpiryCountdownSummary({
            expirations: ['3DEC26', '4DEC26'],
            dtes: [0.98, 1.98],
            dteFilter: '0D',
            nowMs: londonUnpin,
        });
        expect(unpinSummary.phase).toBe('POST_EXPIRY_UNPIN');

        // 14:45 UTC (US / NY Cash Open + London overlap -> NY_REVERSAL_WINDOW)
        const nyOpen = Date.UTC(2026, 11, 2, 14, 45, 0);
        expect(classifyUtcSession(nyOpen).id).toBe('LDN_NY_OVERLAP');
        const nySummary = buildExpiryCountdownSummary({
            expirations: ['3DEC26', '4DEC26'],
            dtes: [0.72, 1.72],
            dteFilter: '0D',
            nowMs: nyOpen,
        });
        expect(nySummary.phase).toBe('NY_REVERSAL_WINDOW');

        // Expired historical fixture strings must fall back cleanly to next 08:00 UTC 0DTE timer
        const staleFallbackSummary = buildExpiryCountdownSummary({
            expirations: ['2025-05-23'],
            dtes: [7],
            dteFilter: '0D',
            nowMs: preExpiry,
        });
        expect(staleFallbackSummary.activeExpiry.is0Dte).toBe(true);
        expect(staleFallbackSummary.activeExpiry.countdownText).toBe('01:30:00');
    });
});
