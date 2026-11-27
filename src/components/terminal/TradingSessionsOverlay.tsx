'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { TradingSessionBox } from '../../lib/orderflow/trading-sessions';

export interface TradingSessionsOverlayHandle {
    draw: () => void;
}

export interface TradingSessionsOverlayProps {
    sessions: TradingSessionBox[];
    timeToX: (time: number) => number | null;
    priceToY: (price: number) => number | null;
    width: number;
    height: number;
    lastBarX?: number | null;
    opacityPercent?: number;
    showHighLowLines?: boolean;
    showOpeningRange?: boolean;
    className?: string;
}

const TradingSessionsOverlay = forwardRef<TradingSessionsOverlayHandle, TradingSessionsOverlayProps>(
    function TradingSessionsOverlay(props, ref) {
        const {
            sessions,
            timeToX,
            priceToY,
            width,
            height,
            lastBarX = null,
            opacityPercent = 65,
            showHighLowLines = false,
            showOpeningRange = false,
            className,
        } = props;

        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const sizeRef = useRef<{ width: number; height: number }>({ width, height });
        const latestPropsRef = useRef(props);
        latestPropsRef.current = props;

        const draw = useCallback(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const p = latestPropsRef.current;
            const w = sizeRef.current.width > 0 ? sizeRef.current.width : p.width;
            const h = sizeRef.current.height > 0 ? sizeRef.current.height : p.height;
            if (w <= 0 || h <= 0) return;

            const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
            const targetW = Math.round(w * dpr);
            const targetH = Math.round(h * dpr);
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }

            const ctx = canvas.getContext('2d');
            if (!ctx) return;

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, w, h);

            if (!p.sessions.length) return;

            const alphaMultiplier = Math.max(0.1, Math.min(1, (p.opacityPercent ?? 65) / 100));
            const maxRightBoundary =
                p.lastBarX !== null && p.lastBarX !== undefined && Number.isFinite(p.lastBarX)
                    ? Math.min(w, p.lastBarX + 4)
                    : w;

            for (const session of p.sessions) {
                const rawX1 = p.timeToX(session.startTime);
                const rawX2 = p.timeToX(session.endTime);
                const rawYTop = p.priceToY(session.high);
                const rawYBottom = p.priceToY(session.low);

                if (rawX1 === null && rawX2 === null) continue;
                if (rawYTop === null && rawYBottom === null) continue;

                const x1 = rawX1 !== null ? rawX1 : 0;
                const unclampedX2 = rawX2 !== null ? rawX2 : maxRightBoundary;
                const x2 = Math.min(unclampedX2, maxRightBoundary);
                const left = Math.min(x1, x2);
                const right = Math.max(x1, x2);
                const boxWidth = Math.max(4, right - left);

                const yTop = rawYTop !== null ? rawYTop : 0;
                const yBottom = rawYBottom !== null ? rawYBottom : h;
                const top = Math.min(yTop, yBottom);
                const bottom = Math.max(yTop, yBottom);
                const boxHeight = Math.max(4, bottom - top);

                if (right < 0 || left > w || bottom < 0 || top > h) {
                    continue;
                }

                // 1. Restrained subtle session fill
                ctx.save();
                ctx.globalAlpha = alphaMultiplier * 0.45;
                ctx.fillStyle = session.fillColor;
                ctx.fillRect(left, top, boxWidth, boxHeight);
                ctx.restore();

                // 2. Subtle dashed border
                ctx.save();
                ctx.globalAlpha = alphaMultiplier * 0.72;
                ctx.strokeStyle = session.borderColor;
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 3]);
                ctx.strokeRect(left, top, boxWidth, boxHeight);
                ctx.restore();

                // 3. Optional Session High / Low solid accent caps
                if (p.showHighLowLines) {
                    ctx.save();
                    ctx.globalAlpha = alphaMultiplier * 0.9;
                    ctx.strokeStyle = session.tagColor;
                    ctx.lineWidth = 1.25;
                    ctx.beginPath();
                    ctx.moveTo(left, top);
                    ctx.lineTo(right, top);
                    ctx.moveTo(left, bottom);
                    ctx.lineTo(right, bottom);
                    ctx.stroke();
                    ctx.restore();
                }

                // 4. Optional Opening Range highlight
                if (p.showOpeningRange && boxWidth >= 16) {
                    ctx.save();
                    ctx.globalAlpha = alphaMultiplier * 0.35;
                    ctx.fillStyle = session.borderColor;
                    ctx.fillRect(left, top, Math.min(28, boxWidth * 0.2), boxHeight);
                    ctx.restore();
                }

                // 5. Compact session tag
                ctx.save();
                ctx.globalAlpha = Math.min(1, alphaMultiplier * 0.95);
                ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
                ctx.fillStyle = session.tagColor;
                ctx.textBaseline = 'top';
                ctx.fillText(session.label, left + 4, top + 3);
                ctx.restore();
            }
        }, []);

        useImperativeHandle(ref, () => ({ draw }), [draw]);

        useEffect(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const updateSize = () => {
                const parent = canvas.parentElement;
                if (!parent) return;
                const rect = parent.getBoundingClientRect();
                sizeRef.current = { width: rect.width, height: rect.height };
                draw();
            };
            updateSize();
            const observer = new ResizeObserver(updateSize);
            if (canvas.parentElement) observer.observe(canvas.parentElement);
            return () => observer.disconnect();
        }, [draw]);

        useEffect(() => {
            draw();
        }, [draw, sessions, timeToX, priceToY, width, height, lastBarX, opacityPercent, showHighLowLines, showOpeningRange]);

        return (
            <canvas
                ref={canvasRef}
                className={className ?? 'pointer-events-none absolute inset-0 z-10 h-full w-full'}
                data-testid="trading-sessions-overlay"
                aria-hidden="true"
            />
        );
    },
);

export default TradingSessionsOverlay;
