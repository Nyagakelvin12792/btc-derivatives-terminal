import { afterEach, expect, it, vi } from 'vitest';
import { loadPersistedStudySettings, savePersistedStudySettings } from './study-pane-settings';

afterEach(() => vi.unstubAllGlobals());

it('enables calls and puts for old layouts, then respects explicit changes', () => {
    let saved = JSON.stringify({ style: { showCallPutBreakdown: false, opacityPct: 76 } });
    vi.stubGlobal('window', { localStorage: {
        getItem: () => saved,
        setItem: (_key: string, value: string) => { saved = value; },
    } });
    const settings = loadPersistedStudySettings();
    expect(settings.style).toMatchObject({ showCallPutBreakdown: true, opacityPct: 76 });
    settings.style.showCallPutBreakdown = false;
    savePersistedStudySettings(settings);
    expect(loadPersistedStudySettings().style.showCallPutBreakdown).toBe(false);
});

it('defaults new charts to all three drift lines', () => {
    expect(loadPersistedStudySettings().style.showCallPutBreakdown).toBe(true);
});
