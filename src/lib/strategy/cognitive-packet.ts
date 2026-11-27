import type { SvafOptionsHandoffV1 } from '../macro/svaf-engine';
import type { IvWallSnapshotV1 } from '../options/iv-walls';

export type GexDealerRegime = 'POSITIVE_GAMMA' | 'NEGATIVE_GAMMA' | 'TRANSITION';
export type AmtPriceLocation = 'ABOVE_VAH' | 'INSIDE_VA_UPPER' | 'AT_POC' | 'INSIDE_VA_LOWER' | 'BELOW_VAL';
export type TrappedTraderSide = 'LONGS' | 'SHORTS' | 'NONE';

export interface CognitivePacketV1 {
    schemaVersion: 1;
    capturedAtMs: number;
    symbol: 'BTCUSDT';
    timeframe: string;
    macro: {
        svafRegime: 'SUPPORTIVE' | 'MIXED' | 'RESTRICTIVE' | 'MANUAL_RISK_VETO';
        layer0Status: 'GREEN' | 'CAUTION' | 'HALT';
        sizeMultiplier: 1.0 | 0.5 | 0.0;
        biasScore: number;
        netLiquidity90dPct: number | null;
        realYield28dBps: number | null;
        hyOas28dBps: number | null;
        coinbasePremiumBps: number | null;
        cotNetLeveragedPct: number | null;
        blackoutSeverity: 'CLEAR' | 'ELEVATED_24H' | 'BLACKOUT_2H';
    };
    options: {
        spotPrice: number;
        netGexUsd: number;
        localSpotGexUsd?: number;
        gexRegime: GexDealerRegime;
        gammaFlip: number;
        callWall: number;
        putWall: number;
        ivCallWall: number;
        ivPutWall: number;
        atmIvPct: number;
        expectedMove1SdUp: number;
        expectedMove1SdDown: number;
        skew25dPct: number;
        maxPain: number;
        vannaDirection: 'SUPPORTIVE_BID' | 'SUPPLY_DRAG' | 'NEUTRAL';
        charmDrift: 'PINNING' | 'UNPINNING' | 'NEUTRAL';
        charmHedgeFlowUsdPerDay?: number;
    };
    amt: {
        poc: number;
        vah: number;
        val: number;
        tpoPoc: number;
        tpoVah: number;
        tpoVal: number;
        ibHigh: number;
        ibLow: number;
        singlePrints: Array<{ low: number; high: number }>;
        nakedPocs: number[];
        avwapSession: number;
        avwapStd1Up: number;
        avwapStd1Down: number;
        avwapStd2Up: number;
        avwapStd2Down: number;
        atr14: number;
        priceLocation: AmtPriceLocation;
    };
    orderflow: {
        cvdSlope: 'RISING' | 'FALLING' | 'FLAT';
        spotPerpCvdDivergence: 'BULLISH_ABSORPTION' | 'BEARISH_DISTRIBUTION' | 'NONE';
        barDeltaUsd: number;
        absorptionDetected: boolean;
        trappedSide: TrappedTraderSide;
        imbalanceRatio: number;
        fundingRate8h: number | null;
    };
}

export function classifyAmtPriceLocation(price: number, poc: number, vah: number, val: number): AmtPriceLocation {
    if (price > vah) return 'ABOVE_VAH';
    if (price < val) return 'BELOW_VAL';
    const tolerance = Math.max(25, price * 0.0012);
    if (Math.abs(price - poc) <= tolerance) return 'AT_POC';
    return price >= poc ? 'INSIDE_VA_UPPER' : 'INSIDE_VA_LOWER';
}

export function classifyGexRegime(spotPrice: number, netGexUsd: number, gammaFlip: number): GexDealerRegime {
    const band = Math.max(150, spotPrice * 0.0035);
    if (Math.abs(spotPrice - gammaFlip) <= band && Math.abs(netGexUsd) < 25_000_000) {
        return 'TRANSITION';
    }
    return netGexUsd >= 0 ? 'POSITIVE_GAMMA' : 'NEGATIVE_GAMMA';
}

export function assembleCognitivePacket(params: {
    capturedAtMs?: number;
    timeframe?: string;
    spotPrice: number;
    ivSnapshot: Pick<
        IvWallSnapshotV1,
        | 'netGex'
        | 'netVanna'
        | 'netCharm'
        | 'gammaFlip'
        | 'callIvWall'
        | 'putIvWall'
        | 'atmIvPct'
        | 'upper1Sigma'
        | 'lower1Sigma'
        | 'skew25dPct'
        | 'maxPain'
    >;
    gexCallWall?: number;
    gexPutWall?: number;
    localSpotGexUsd?: number;
    charmHedgeFlowUsdPerDay?: number;
    macroHandoff?: SvafOptionsHandoffV1 | null;
    amt: {
        poc: number;
        vah: number;
        val: number;
        tpoPoc?: number;
        tpoVah?: number;
        tpoVal?: number;
        ibHigh?: number;
        ibLow?: number;
        singlePrints?: Array<{ low: number; high: number }>;
        nakedPocs?: number[];
        avwapSession: number;
        avwapStd1Up: number;
        avwapStd1Down: number;
        avwapStd2Up?: number;
        avwapStd2Down?: number;
        atr14: number;
    };
    orderflow: {
        cvdSlope: 'RISING' | 'FALLING' | 'FLAT';
        spotPerpCvdDivergence?: 'BULLISH_ABSORPTION' | 'BEARISH_DISTRIBUTION' | 'NONE';
        barDeltaUsd: number;
        absorptionDetected?: boolean;
        trappedSide?: TrappedTraderSide;
        imbalanceRatio?: number;
        fundingRate8h?: number | null;
    };
}): CognitivePacketV1 {
    const { spotPrice, ivSnapshot, macroHandoff, amt, orderflow } = params;
    const gexRegime = classifyGexRegime(spotPrice, ivSnapshot.netGex, ivSnapshot.gammaFlip);
    const callWall = params.gexCallWall ?? ivSnapshot.callIvWall;
    const putWall = params.gexPutWall ?? ivSnapshot.putIvWall;

    const vannaDirection: CognitivePacketV1['options']['vannaDirection'] =
        ivSnapshot.netVanna > 50_000
            ? 'SUPPORTIVE_BID'
            : ivSnapshot.netVanna < -50_000
              ? 'SUPPLY_DRAG'
              : 'NEUTRAL';
    const charmDrift: CognitivePacketV1['options']['charmDrift'] =
        gexRegime === 'POSITIVE_GAMMA' && Math.abs(ivSnapshot.netCharm) > 0
            ? 'PINNING'
            : gexRegime === 'NEGATIVE_GAMMA'
              ? 'UNPINNING'
              : 'NEUTRAL';

    return {
        schemaVersion: 1,
        capturedAtMs: params.capturedAtMs ?? Date.now(),
        symbol: 'BTCUSDT',
        timeframe: params.timeframe ?? '1h',
        macro: {
            svafRegime: macroHandoff?.overall ?? 'MIXED',
            layer0Status: macroHandoff?.layer0.status ?? 'GREEN',
            sizeMultiplier: macroHandoff?.layer0.sizeMultiplier ?? 1.0,
            biasScore: macroHandoff?.biasScore ?? 0,
            netLiquidity90dPct: macroHandoff?.netLiquidity90dPct ?? null,
            realYield28dBps: macroHandoff?.realYield28dBps ?? null,
            hyOas28dBps: macroHandoff?.hyOas28dBps ?? null,
            coinbasePremiumBps: macroHandoff?.coinbasePremiumBps ?? null,
            cotNetLeveragedPct: macroHandoff?.cotNetLeveragedPct ?? null,
            blackoutSeverity: macroHandoff?.layer0.blackout.severity ?? 'CLEAR',
        },
        options: {
            spotPrice,
            netGexUsd: ivSnapshot.netGex,
            localSpotGexUsd: params.localSpotGexUsd ?? 0,
            gexRegime,
            gammaFlip: ivSnapshot.gammaFlip,
            callWall,
            putWall,
            ivCallWall: ivSnapshot.callIvWall,
            ivPutWall: ivSnapshot.putIvWall,
            atmIvPct: ivSnapshot.atmIvPct,
            expectedMove1SdUp: ivSnapshot.upper1Sigma,
            expectedMove1SdDown: ivSnapshot.lower1Sigma,
            skew25dPct: ivSnapshot.skew25dPct,
            maxPain: ivSnapshot.maxPain,
            vannaDirection,
            charmDrift,
            charmHedgeFlowUsdPerDay: params.charmHedgeFlowUsdPerDay ?? -ivSnapshot.netCharm,
        },
        amt: {
            poc: amt.poc,
            vah: amt.vah,
            val: amt.val,
            tpoPoc: amt.tpoPoc ?? amt.poc,
            tpoVah: amt.tpoVah ?? amt.vah,
            tpoVal: amt.tpoVal ?? amt.val,
            ibHigh: amt.ibHigh ?? amt.vah,
            ibLow: amt.ibLow ?? amt.val,
            singlePrints: amt.singlePrints ?? [],
            nakedPocs: amt.nakedPocs ?? [],
            avwapSession: amt.avwapSession,
            avwapStd1Up: amt.avwapStd1Up,
            avwapStd1Down: amt.avwapStd1Down,
            avwapStd2Up: amt.avwapStd2Up ?? amt.avwapSession + 2 * (amt.avwapStd1Up - amt.avwapSession),
            avwapStd2Down: amt.avwapStd2Down ?? amt.avwapSession - 2 * (amt.avwapSession - amt.avwapStd1Down),
            atr14: amt.atr14,
            priceLocation: classifyAmtPriceLocation(spotPrice, amt.poc, amt.vah, amt.val),
        },
        orderflow: {
            cvdSlope: orderflow.cvdSlope,
            spotPerpCvdDivergence: orderflow.spotPerpCvdDivergence ?? 'NONE',
            barDeltaUsd: orderflow.barDeltaUsd,
            absorptionDetected: Boolean(orderflow.absorptionDetected),
            trappedSide: orderflow.trappedSide ?? 'NONE',
            imbalanceRatio: orderflow.imbalanceRatio ?? 1.0,
            fundingRate8h: orderflow.fundingRate8h ?? null,
        },
    };
}
