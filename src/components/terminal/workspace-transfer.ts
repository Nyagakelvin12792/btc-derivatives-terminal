// Explicit chart keys only. Never include auth, journal or simulator storage.
const fixed = [
    ...[
        'ui',
        'ux21',
        'drawings',
        'chart-scale',
        'study-settings',
        'study-pane',
        'avwap-anchor',
        'tdi-scale',
        'delta-profile-settings',
        'lux-sessions',
        'custom-workspace-presets',
    ].map((k) => 'btc-terminal-' + k + '-v1'),
    'btc-terminal-avwap-settings-v2',
    'btc-terminal-amt-delta-v3',
    'btc-terminal-vp-settings-v4',
    'btc-terminal-tpo-settings-v2',
    'btc-extra-anchors-v1',
    'btc-chart-layout-b1',
    'btc-drift-days',
];
const custom = (k: string) => ['btc-tile-scale:', 'btc-template-b1:', 'btc-tile-drawings:', 'btc-style-b1:'].some((p) => k.startsWith(p));
export type LayoutData = Record<string, string | null>;
export function chartSnapshot(): LayoutData {
    return Object.fromEntries(
        [...fixed, ...Object.keys(localStorage).filter(custom).sort()].map((k) => [k, localStorage.getItem(k)]),
    );
}
export function validateLayout(data: LayoutData) {
    if (!data || !Object.hasOwn(data, 'btc-terminal-ui-v1') || !data['btc-terminal-ui-v1'])
        throw Error('Missing chart preferences');
    for (const [k, v] of Object.entries(data)) {
        if (!fixed.includes(k) && !custom(k)) throw Error('Unexpected layout key');
        if (v === null) continue;
        if (typeof v !== 'string') throw Error('Invalid layout');
        const obj = JSON.parse(v);
        if (k === 'btc-drift-days') {
            if (![0, 7, 30].includes(obj)) throw Error('Invalid history length');
        } else if (k === 'btc-extra-anchors-v1') {
            if (
                !Array.isArray(obj) ||
                obj.some(
                    (x) =>
                        !x ||
                        typeof x.id !== 'string' ||
                        !Number.isFinite(x.time) ||
                        Math.abs(x.time) > 8640000000000 ||
                        (x.tile !== undefined && ![1, 2, 3, 4].includes(x.tile)),
                )
            )
                throw Error('Invalid study');
        } else if (k === 'btc-chart-layout-b1') {
            if (
                !obj ||
                ![1, 2, 4].includes(obj.grid) ||
                !Array.isArray(obj.stack) ||
                !obj.sizes ||
                obj.stack.some((v: unknown) => !['CVD', 'DELTA', 'TDI', 'NET_DRIFT'].includes(String(v))) ||
                Object.values(obj.intervals ?? {}).some(
                    (v) => !['1m', '5m', '15m', '1H', '4H', '1D'].includes(String(v)),
                )
            )
                throw Error('Invalid chart grid');
        }
    }
}
export function restoreChart(data: LayoutData, backup: string, finish?: () => void) {
    validateLayout(data);
    const before = chartSnapshot();
    const apply = (payload: LayoutData) =>
        Object.entries(payload).forEach(([k, v]) =>
            v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v),
        );
    localStorage.setItem(backup, JSON.stringify({ version: 1, values: before }));
    // Legacy files omit the newer fields. Keep existing local values for those.
    try {
        apply(data);
        finish?.();
    } catch (error) {
        Object.keys(data)
            .filter((k) => !(k in before))
            .forEach((k) => localStorage.removeItem(k));
        apply(before);
        throw error;
    }
}
