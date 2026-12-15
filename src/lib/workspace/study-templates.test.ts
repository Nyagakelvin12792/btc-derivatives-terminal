import { describe, expect, it } from 'vitest';
import {
    applyStudyTemplate,
    cloneStudyForDuplicate,
    deleteStudyTemplate,
    listStudyTemplates,
    reorderStudyByStep,
    saveStudyTemplate,
    STUDY_TEMPLATES_STORAGE_KEY,
    type StudyInstanceLike,
} from './study-templates';

function makeMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
    const map = new Map<string, string>();
    return {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => {
            map.set(k, v);
        },
    };
}

describe('D1.10 per-study duplication, reorder, and template helpers', () => {
    it('clones study settings deeply so editing duplicate never mutates original', () => {
        const original: StudyInstanceLike = {
            id: 'av-1',
            name: 'London AVWAP',
            hidden: false,
            locked: true,
            watch: true,
            av: {
                lineColor: '#38BDF8',
                band1: { enabled: true, multiplier: 1, color: '#60A5FA' },
            },
        };

        const duplicate = cloneStudyForDuplicate(original, 'av-2');
        expect(duplicate.id).toBe('av-2');
        expect(duplicate.locked).toBe(false);
        expect(duplicate.watch).toBe(false);
        expect(duplicate.name).toBe('London AVWAP copy');
        expect(duplicate.av).toEqual(original.av);

        // Mutate nested band1 & lineColor on duplicate only
        (duplicate.av as { lineColor: string; band1: { multiplier: number } }).lineColor = '#F43F5E';
        (duplicate.av as { lineColor: string; band1: { multiplier: number } }).band1.multiplier = 2.5;

        expect((original.av as { lineColor: string }).lineColor).toBe('#38BDF8');
        expect((original.av as { band1: { multiplier: number } }).band1.multiplier).toBe(1);
    });

    it('reorders studies up and down while blocking locked instances and out-of-bounds moves', () => {
        const items: StudyInstanceLike[] = [
            { id: 's-1', hidden: false, locked: false },
            { id: 's-2', hidden: false, locked: true },
            { id: 's-3', hidden: false, locked: false },
        ];

        // Move index 2 up -> swaps s-2 and s-3
        const movedUp = reorderStudyByStep(items, 2, -1);
        expect(movedUp.map((x) => x.id)).toEqual(['s-1', 's-3', 's-2']);

        // Locked item at index 1 cannot move
        const lockedMove = reorderStudyByStep(items, 1, -1);
        expect(lockedMove.map((x) => x.id)).toEqual(['s-1', 's-2', 's-3']);

        // Out-of-bounds returns identical order
        expect(reorderStudyByStep(items, 0, -1).map((x) => x.id)).toEqual(['s-1', 's-2', 's-3']);
        expect(reorderStudyByStep(items, 2, 1).map((x) => x.id)).toEqual(['s-1', 's-2', 's-3']);
    });

    it('saves, applies, lists, and deletes study templates cleanly by study kind and respects locks', () => {
        const storage = makeMemoryStorage();
        const sourceAvwap: StudyInstanceLike = {
            id: 'av-1',
            hidden: false,
            onlyTf: '15M',
            av: { lineColor: '#EAB308', bandsEnabled: true },
        };

        const saved = saveStudyTemplate('NY Open Yellow', sourceAvwap, storage, 1000);
        expect(saved).toHaveLength(1);
        expect(saved[0].kind).toBe('avwap');
        expect(listStudyTemplates(storage)).toHaveLength(1);

        // Apply to unlocked target AVWAP
        const targetAvwap: StudyInstanceLike = { id: 'av-2', hidden: false, av: { lineColor: '#FFFFFF' } };
        const applied = applyStudyTemplate(targetAvwap, saved[0]);
        expect(applied.onlyTf).toBe('15M');
        expect((applied.av as { lineColor: string }).lineColor).toBe('#EAB308');

        // Does not apply to wrong kind or locked study
        const lockedTarget: StudyInstanceLike = { id: 'av-3', hidden: false, locked: true, av: { lineColor: '#111111' } };
        expect(applyStudyTemplate(lockedTarget, saved[0])).toBe(lockedTarget);

        const wrongKind: StudyInstanceLike = { id: 'vp-1', hidden: false, profile: true };
        expect(applyStudyTemplate(wrongKind, saved[0])).toBe(wrongKind);

        // Corrupt storage gracefully yields []
        storage.setItem(STUDY_TEMPLATES_STORAGE_KEY, '{bad-json');
        expect(listStudyTemplates(storage)).toEqual([]);

        // Save then delete template cleanly
        const savedAfterCorrupt = saveStudyTemplate('Scalp Band', sourceAvwap, storage, 2000);
        expect(savedAfterCorrupt).toHaveLength(1);
        const remaining = deleteStudyTemplate(savedAfterCorrupt[0].id, storage);
        expect(remaining).toHaveLength(0);
    });
});
