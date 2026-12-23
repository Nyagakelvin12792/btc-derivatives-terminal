import { expect, test } from 'vitest';
import { readLiquidation, recordLiquidation } from '../../lib/orderflow/observed-liquidations';
import { BUILTIN_WORKSPACE_PRESETS, WorkspacePresetConfigSchema } from '../../lib/workspace/presets';
import { migratePersistedTerminalState } from '../../lib/dashboard/store';

test('legacy chart layers drop only the retired overlays', () => {
    const saved = { avwap: true, volumeProfile: false, liquidityHeatmap: true, walls: false };
    const state = migratePersistedTerminalState({
        chartLayers: { ...saved, footprint: true, leftExecutionPane: true },
        activeOrderFlowStudy: 'TDI',
    });
    expect(state.chartLayers).toMatchObject(saved);
    expect(state.chartLayers).not.toHaveProperty('footprint');
    expect(state.chartLayers).not.toHaveProperty('leftExecutionPane');
    expect(state.activeOrderFlowStudy).toBe('TDI');
});

test('old split presets keep all indicator choices on the candle chart', () => {
    const original = BUILTIN_WORKSPACE_PRESETS.TRADE_EXECUTION;
    const updated = WorkspacePresetConfigSchema.parse({
        ...original, splitLayoutMode: 'MODE_B_CANDLE_AND_FOOTPRINT', footprintPreset: 'BID_ASK',
    });
    expect(updated).toEqual(original);
});

test('forced orders are classified by position, deduplicated and sized by executed quantity', () => {
    const o = { s: 'BTCUSDT', S: 'SELL', z: '0.5', q: '8', ap: '80000', T: 123 };
    const row = readLiquidation({ e: 'forceOrder', o })!;
    expect(row).toMatchObject({ side: 'Long', usd: 40000 });
    expect(readLiquidation({ e: 'forceOrder', o: { ...o, S: 'BUY' } })?.side).toBe('Short');
    expect(readLiquidation({ e: 'aggTrade', o })).toBeNull();
    for (const bad of [{ s: 'ETHUSDT' }, { st: 'CM' }, { z: '0' }, { ap: 'bad' }, { S: 'invalid' }]) {
        expect(readLiquidation({ e: 'forceOrder', o: { ...o, ...bad } })).toBeNull();
    }
    expect(recordLiquidation([row], row)).toHaveLength(1);
    expect(recordLiquidation(Array(500).fill(row), { ...row, id: 'next' })).toHaveLength(500);
});
