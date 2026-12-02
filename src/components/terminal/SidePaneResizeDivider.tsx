'use client';

import React, { useRef } from 'react';

export interface SidePaneResizeDividerProps {
    width: number;
    minWidth?: number;
    maxWidth?: number;
    paneLabel: string;
    onChangeWidth: (nextWidth: number) => void;
}

export default function SidePaneResizeDivider({
    width,
    minWidth = 280,
    maxWidth = 560,
    paneLabel,
    onChangeWidth,
}: SidePaneResizeDividerProps) {
    const dragStartRef = useRef<{ x: number; startWidth: number } | null>(null);

    const clamp = (w: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(w)));

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        dragStartRef.current = { x: event.clientX, startWidth: width };
        const el = event.currentTarget;
        try {
            el.setPointerCapture(event.pointerId);
        } catch {
            // Fallback to window listeners
        }

        const onMove = (moveEv: PointerEvent) => {
            const st = dragStartRef.current;
            if (!st) return;
            // Moving left widens a right-docked pane; moving right narrows it
            const deltaX = st.x - moveEv.clientX;
            onChangeWidth(clamp(st.startWidth + deltaX));
        };
        const onUp = () => {
            dragStartRef.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            onChangeWidth(clamp(width + 16));
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            onChangeWidth(clamp(width - 16));
        } else if (event.key === 'Home') {
            event.preventDefault();
            onChangeWidth(maxWidth);
        } else if (event.key === 'End') {
            event.preventDefault();
            onChangeWidth(minWidth);
        }
    };

    return (
        <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={`Resize ${paneLabel} panel`}
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            aria-valuenow={width}
            data-testid="side-pane-resize-divider"
            onPointerDown={handlePointerDown}
            onKeyDown={handleKeyDown}
            title="Drag or use ArrowLeft/ArrowRight to resize panel"
            className="hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center border-l border-[var(--border-subtle)] bg-transparent hover:bg-[var(--gold)]/30 focus-visible:bg-[var(--gold)]/45 focus-visible:outline-none transition-colors select-none"
        >
            <div className="h-8 w-[2px] rounded-full bg-[var(--border-strong)]" />
        </div>
    );
}
