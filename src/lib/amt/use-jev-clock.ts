'use client';
import { useSyncExternalStore } from 'react';

let nowMs = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();
const snapshot = () => nowMs;
const serverSnapshot = () => 0;
function subscribe(listener: () => void) {
    listeners.add(listener);
    if (!timer) {
        nowMs = Date.now();
        timer = setInterval(() => {
            nowMs = Date.now();
            listeners.forEach((notify) => notify());
        }, 1000);
    }
    return () => {
        listeners.delete(listener);
        if (!listeners.size && timer) {
            clearInterval(timer);
            timer = null;
        }
    };
}

/** Producer and consumer share one clock, avoiding false future-frame rejection between independent timers. */
export function useJevClock(): number {
    return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
