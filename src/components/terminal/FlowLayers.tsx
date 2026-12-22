import { useEffect, useState } from 'react';
import { Grid2X2, Waves, Diamond, Bubbles } from 'lucide-react';
import { readLiquidation, recordLiquidation, type Liquidation } from '../../lib/orderflow/observed-liquidations';

export type FlowControls = {
    bubbles: boolean;
    setBubbles: (on: boolean) => void;
    minUsd: number;
    setMinUsd: (n: number) => void;
    liquidations: Liquidation[];
};

export function useFlowLayers(live: boolean, perp: boolean) {
    const [bubbles, setBubbles] = useState(false);
    const [minUsd, setMinUsd] = useState(0);
    const [showLiq, setShowLiq] = useState(false);
    const [rows, setRows] = useState<Liquidation[]>([]);
    const [status, setStatus] = useState('Connecting');
    const enabled = live && perp && showLiq;
    useEffect(() => {
        if (!enabled) return;
        let socket: WebSocket | undefined,
            timer: number | undefined,
            stopped = false,
            attempt = 0;
        function retry() {
            if (stopped) return;
            setStatus('Reconnecting');
            timer = window.setTimeout(connect, Math.min(30000, 1500 * 2 ** attempt++));
        }
        function connect() {
            if (stopped) return;
            try {
                socket = new WebSocket('wss://fstream.binance.com/market/ws/btcusdt@forceOrder');
                socket.onopen = () => {
                    if (!stopped) {
                        setStatus('Listening');
                        attempt = 0;
                    }
                };
                socket.onmessage = (event) => {
                    if (stopped) return;
                    try {
                        const row = readLiquidation(JSON.parse(event.data));
                        if (row) setRows((prev) => recordLiquidation(prev, row));
                    } catch {
                        /* Ignore malformed public events. */
                    }
                };
                socket.onerror = () => socket?.close();
                socket.onclose = retry;
            } catch {
                retry();
            }
        }
        connect();
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            socket?.close();
            setRows([]);
            setStatus('Connecting');
        };
    }, [enabled]);
    return {
        bubbles,
        setBubbles,
        minUsd,
        setMinUsd,
        showLiq,
        setShowLiq,
        liquidations: enabled ? rows : [],
        status,
        live,
        perp,
    };
}

export function FlowLayers({
    flow,
    footprint,
    depth,
    toggle,
    zoomHost,
    hasTape,
    hasDepth,
    hasTrades,
}: {
    flow: ReturnType<typeof useFlowLayers>;
    footprint: boolean;
    depth: boolean;
    toggle: (key: 'footprint' | 'liquidityHeatmap') => void;
    zoomHost: (host: HTMLDivElement | null) => void;
    hasTape: boolean;
    hasDepth: boolean;
    hasTrades: boolean;
}) {
    return (
        <div className="v2-layers" role="group" aria-label="Order flow layers">
            <button
                type="button"
                aria-pressed={footprint}
                onClick={() => toggle('footprint')}
                title="Zoom in to see executed bid × ask volume in BTC"
            >
                <Grid2X2 />
                Footprint
            </button>
            <div className="v2-zoom" ref={zoomHost} />
            <button
                type="button"
                aria-pressed={flow.bubbles}
                onClick={() => flow.setBubbles(!flow.bubbles)}
                title="Large aggressor clusters · adjust in Flow → Tape"
            >
                <Bubbles />
                Big trades
            </button>
            <button
                type="button"
                aria-pressed={flow.showLiq}
                onClick={() => flow.setShowLiq(!flow.showLiq)}
                title="Binance perpetual forced-order snapshots · amber long, violet short"
            >
                <Diamond />
                Liquidations
            </button>
            <button
                type="button"
                aria-pressed={depth}
                onClick={() => toggle('liquidityHeatmap')}
                title="Resting limit orders from live book updates"
            >
                <Waves />
                Heatmap
            </button>
            {footprint && !hasTrades && <small>Awaiting trade rows</small>}
            {flow.bubbles && !hasTape && <small>Live tape required</small>}
            {flow.showLiq && (
                <small>
                    {flow.perp && flow.live
                        ? 'Liq · ' + flow.status + ' · ' + flow.liquidations.length + ' sampled'
                        : 'Live Perp required'}
                </small>
            )}
            {depth && !hasDepth && <small>Live depth required</small>}
        </div>
    );
}
