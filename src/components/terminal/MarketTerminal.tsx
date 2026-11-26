'use client';

import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import CalmMarketTerminal from './CalmMarketTerminal';

export { DRAWING_TOOLS } from './CalmMarketTerminal';

interface MarketTerminalProps {
    data: TerrainDataContractV2;
    isError: boolean;
}

/**
 * UX21 Authoritative Institutional Terminal Container (Apple × Binance Pro × TradingView).
 */
export default function MarketTerminal(props: MarketTerminalProps) {
    return <CalmMarketTerminal {...props} />;
}
