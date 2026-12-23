import { useEffect, useState } from 'react';
import { Waves, Diamond } from 'lucide-react';
import { readLiquidation, recordLiquidation, type Liquidation } from '../../lib/orderflow/observed-liquidations';

export type FlowControls = {
    liquidations: Liquidation[];
};

export function useFlowLayers(live: boolean, perp: boolean) {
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
    depth,
    toggle,
    hasDepth,
}: {
    flow: ReturnType<typeof useFlowLayers>;
    depth: boolean;
    toggle: (key: 'liquidityHeatmap') => void;
    hasDepth: boolean;
}) {
    return (
        <div className="v2-layers" role="group" aria-label="Order flow layers">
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
