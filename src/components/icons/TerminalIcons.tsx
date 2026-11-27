'use client';

import React from 'react';

type IconProps = {
    className?: string;
};

/** Precision 1.35px stroke TradingView-caliber geometric SVG icons (no generic Lucide boilerplate). */
export function BrandBtcMark({ className = 'size-5' }: IconProps) {
    return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
            <path
                d="M12 2L20.5 6.9V17.1L12 22L3.5 17.1V6.9L12 2Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
            />
            <path
                d="M9.5 7.5H13C14.3 7.5 15.2 8.2 15.2 9.4C15.2 10.6 14.3 11.4 13 11.4H9.5V7.5ZM9.5 11.4H13.5C14.9 11.4 15.8 12.2 15.8 13.6C15.8 15 14.8 15.8 13.5 15.8H9.5V11.4ZM11.5 6V7.5M11.5 15.8V17.5M13.5 6V7.5M13.5 15.8V17.5"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

export function CandlesTabIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M5 2.5V5M5 12.5V15.5M13 2V4.5M13 11.5V15.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <rect x="3.25" y="5" width="3.5" height="7.5" rx="0.6" stroke="currentColor" strokeWidth="1.35" />
            <rect x="11.25" y="4.5" width="3.5" height="7" rx="0.6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.35" />
        </svg>
    );
}

export function SurfaceMeshTabIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M2.5 12.5L9 5.5L15.5 12.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M2.5 9.2L9 13.2L15.5 9.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M9 5.5V15" stroke="currentColor" strokeWidth="1.2" strokeDasharray="1.5 1.8" strokeLinecap="round" />
        </svg>
    );
}

export function MacroYieldTabIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M2.5 14.5H15.5M2.5 14.5V3.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <path d="M4.5 11.5L7.5 8.5L10.3 10.2L14.8 4.8" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="14.8" cy="4.8" r="1.25" fill="currentColor" />
        </svg>
    );
}

export function FootprintLadderTabIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M9 2.5V15.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
            <path d="M4.5 5H8.5M3 8.5H8.5M5.5 12H8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M9.5 5H14.5M9.5 8.5H12.5M9.5 12H15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
        </svg>
    );
}

export function JevReticleIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.35" />
            <circle cx="9" cy="9" r="1.6" fill="currentColor" />
            <path d="M9 1.8V4.2M9 13.8V16.2M1.8 9H4.2M13.8 9H16.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
    );
}

export function StrategyCurveIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M2.5 13.5C5 13.5 5.5 9.5 7.8 9.5C9.8 9.5 10.2 11.5 12 10.2C13.6 9 14.2 5.2 15.8 4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M3 15H15.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" strokeLinecap="round" opacity="0.7" />
        </svg>
    );
}

export function IndicatorsFxIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M6.8 14.5V6.2C6.8 4.7 7.6 3.8 9 3.8C9.7 3.8 10.2 4 10.5 4.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M4.6 8.2H9.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <path d="M11 8.8L14.8 13.8M14.8 8.8L11 13.8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
    );
}

export function LayersStackIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M9 3L15.2 6.4L9 9.8L2.8 6.4L9 3Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
            <path d="M2.8 9.6L9 13L15.2 9.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M2.8 12.6L9 15.8L15.2 12.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" opacity="0.72" />
        </svg>
    );
}

export function TvCrosshairIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M9 2.5V7M9 11V15.5M2.5 9H7M11 9H15.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="9" cy="9" r="1.4" stroke="currentColor" strokeWidth="1.25" />
        </svg>
    );
}

export function TvTrendlineIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M4.2 13.8L13.8 4.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="3.8" cy="14.2" r="1.6" stroke="currentColor" strokeWidth="1.25" />
            <circle cx="14.2" cy="3.8" r="1.6" stroke="currentColor" strokeWidth="1.25" />
        </svg>
    );
}

export function TvHorizLineIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M2.5 9H7.4M10.6 9H15.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="9" cy="9" r="1.6" stroke="currentColor" strokeWidth="1.25" />
        </svg>
    );
}

export function TvVertLineIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M9 2.5V7.4M9 10.6V15.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="9" cy="9" r="1.6" stroke="currentColor" strokeWidth="1.25" />
        </svg>
    );
}

export function TvRectIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <rect x="3.5" y="4.5" width="11" height="9" rx="0.8" stroke="currentColor" strokeWidth="1.35" />
            <circle cx="3.5" cy="4.5" r="1.2" fill="currentColor" />
            <circle cx="14.5" cy="13.5" r="1.2" fill="currentColor" />
        </svg>
    );
}

export function TvFibIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M3 4H15M3 7.5H15M3 10.5H15M3 14H15" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            <circle cx="4.5" cy="4" r="1.2" fill="currentColor" />
            <circle cx="13.5" cy="14" r="1.2" fill="currentColor" />
        </svg>
    );
}

export function TvLongPosIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <rect x="3.2" y="3.5" width="11.6" height="5.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.25" />
            <rect x="3.2" y="9" width="11.6" height="5" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeWidth="1.25" />
            <path d="M5.5 11.5L12.5 6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
    );
}

export function TvShortPosIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <rect x="3.2" y="3.5" width="11.6" height="5" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeWidth="1.25" />
            <rect x="3.2" y="8.5" width="11.6" height="5.8" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.25" />
            <path d="M5.5 6L12.5 12" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
    );
}

export function TvTextIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M4 4.5H14M9 4.5V14.2M6.5 14.2H11.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
    );
}

export function TvVolumeProfileIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M3 3V15" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            <rect x="4" y="4" width="5" height="2" rx="0.4" fill="currentColor" fillOpacity="0.65" />
            <rect x="4" y="7" width="10.5" height="2.2" rx="0.4" fill="currentColor" />
            <rect x="4" y="10.2" width="7.5" height="2" rx="0.4" fill="currentColor" fillOpacity="0.65" />
            <rect x="4" y="13.1" width="4" height="1.8" rx="0.4" fill="currentColor" fillOpacity="0.45" />
        </svg>
    );
}

export function JumpToLatestIcon({ className = 'size-3.5' }: IconProps) {
    return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
            <path d="M4 5.2L7.8 9L4 12.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M8.8 5.2L12.6 9L8.8 12.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M14.6 4.5V13.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
    );
}
