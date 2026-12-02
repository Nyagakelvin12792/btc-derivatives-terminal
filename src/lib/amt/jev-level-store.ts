'use client';
import { create } from 'zustand';
import type { JevLevelFrame } from './jev-level-watch';

// Transient observations only. Reloading never resurrects an old confirmed setup.
export const useJevLevelStore = create<{
    frame: JevLevelFrame | null;
    publish: (frame: JevLevelFrame) => void;
    clear: (contextKey: string) => void;
}>((set) => ({
    frame: null,
    publish: (frame) => set({ frame }),
    clear: (contextKey) => set((state) => state.frame?.contextKey === contextKey ? { frame: null } : state),
}));
