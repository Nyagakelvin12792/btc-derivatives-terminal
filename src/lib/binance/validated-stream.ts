import type { MarketFeedState } from './types';

export interface StreamSocket {
    onopen: (() => void) | null;
    onmessage: ((event: { data: unknown }) => void) | null;
    onerror: (() => void) | null;
    onclose: (() => void) | null;
    close(): void;
}

/** A handshake or an unrelated/invalid packet never makes a stream LIVE. */
export class ValidatedBinanceStream {
    private socket: StreamSocket | null = null;
    private retry: ReturnType<typeof setTimeout> | null = null;
    private watchdog: ReturnType<typeof setInterval> | null = null;
    private stopped = true;
    private attempt = 0;
    private lastProgress = 0;
    private hasReceived = false;

    constructor(private readonly options: {
        url: string;
        accept(data: unknown): boolean;
        state(state: MarketFeedState): void;
        onRecovery?(): void;
        createSocket?: (url: string) => StreamSocket;
        now?: () => number;
        staleAfterMs?: number;
    }) {}

    start(): void {
        this.stop();
        this.stopped = false;
        this.attempt = 0;
        this.hasReceived = false;
        this.watchdog = setInterval(() => {
            if (this.socket && this.now() - this.lastProgress > (this.options.staleAfterMs ?? 10_000)) {
                this.reconnect('STALE');
            }
        }, 1_000);
        this.connect();
    }

    stop(): void {
        this.stopped = true;
        if (this.retry !== null) clearTimeout(this.retry);
        if (this.watchdog !== null) clearInterval(this.watchdog);
        this.retry = null;
        this.watchdog = null;
        this.detach();
    }

    private now(): number { return this.options.now?.() ?? Date.now(); }

    private detach(): void {
        const socket = this.socket;
        this.socket = null;
        if (!socket) return;
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
        socket.close();
    }

    private connect(): void {
        if (this.stopped) return;
        this.options.state('CONNECTING');
        this.lastProgress = this.now();
        let socket: StreamSocket;
        try {
            socket = this.options.createSocket?.(this.options.url) ?? new WebSocket(this.options.url) as unknown as StreamSocket;
        } catch {
            this.reconnect('OFFLINE');
            return;
        }
        this.socket = socket;
        let receivedOnSocket = false;
        const current = () => !this.stopped && this.socket === socket;
        socket.onopen = () => { /* Wait for validated data before claiming LIVE. */ };
        socket.onmessage = (event) => {
            if (!current()) return;
            try {
                if (!this.options.accept(event.data)) return;
            } catch { return; }
            this.lastProgress = this.now();
            this.attempt = 0;
            this.options.state('LIVE');
            if (!receivedOnSocket && this.hasReceived) this.options.onRecovery?.();
            this.hasReceived = receivedOnSocket = true;
        };
        socket.onerror = () => { if (current()) this.reconnect('STALE'); };
        socket.onclose = () => { if (current()) this.reconnect('OFFLINE'); };
    }

    private reconnect(state: MarketFeedState): void {
        if (this.stopped || this.retry !== null) return;
        this.detach();
        this.options.state(state);
        const delay = Math.min(15_000, 1_000 * 2 ** Math.min(this.attempt++, 4));
        this.retry = setTimeout(() => { this.retry = null; this.connect(); }, delay);
    }
}
