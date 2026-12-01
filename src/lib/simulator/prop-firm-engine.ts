export const PROP_FIRM_PRESET_10K = Object.freeze({
    id: 'PROP_10K_3D_5M_12P',
    name: '$10,000 Prop Evaluation',
    startingBalanceUsd: 10_000,
    dailyLossLimitPct: 3,
    maxStaticLossLimitPct: 5,
    staticLossFloorUsd: 9_500,
    profitTargetPct: 12,
    profitTargetUsd: 11_200,
    defaultRiskPct: 1,
    executionModel: {
        makerFeeBps: 2,
        takerFeeBps: 5,
        marketSlippageBps: 1.5,
        stopSlippageBps: 2.5,
        summary:
            'Limit fills: 2 bps maker fee, 0 slippage. Market fills: 5 bps taker fee + 1.5 bps slippage. Stop / breach liquidation: 5 bps taker fee + 2.5 bps slippage.',
    },
} as const);

export type PropEvaluationStatus = 'ACTIVE' | 'PASSED' | 'FAILED_DAILY_LOSS' | 'FAILED_MAX_LOSS';
export type SimulatorOrderType = 'MARKET' | 'LIMIT' | 'STOP';
export type SimulatorSide = 'LONG' | 'SHORT';

export interface TradeAmtContext {
    amtEventType?: string;
    levelSource?: string;
    levelLabel?: string;
    ruleVersion?: string;
    timeframe?: string;
    note?: string;
}

export interface SimulatorPosition {
    id: string;
    side: SimulatorSide;
    quantityBtc: number;
    initialQuantityBtc: number;
    entryPrice: number;
    stopPrice: number | null;
    targetPrice: number | null;
    openedAtMs: number;
    entryFeeUsd: number;
    remainingEntryFeeUsd: number;
    plannedRiskUsd: number;
    timeframe: string;
    amtContext?: TradeAmtContext;
}

export interface SimulatorOrder {
    id: string;
    orderType: SimulatorOrderType;
    side: SimulatorSide;
    quantityBtc: number;
    limitOrStopPrice: number;
    stopPrice: number | null;
    targetPrice: number | null;
    plannedRiskUsd: number;
    timeframe: string;
    amtContext?: TradeAmtContext;
    createdAtMs: number;
    eventKey?: string;
}

export interface SimulatorFill {
    id: string;
    orderId: string;
    positionId: string;
    side: SimulatorSide;
    action: 'OPEN' | 'PARTIAL_CLOSE' | 'CLOSE' | 'LIQUIDATED';
    orderType: SimulatorOrderType;
    quantityBtc: number;
    fillPrice: number;
    feeUsd: number;
    slippageUsd: number;
    realizedPnlNetUsd: number;
    timestampMs: number;
    eventKey?: string;
}

export interface SimulatorJournalEntry {
    id: string;
    evaluationId: string;
    positionId: string;
    side: SimulatorSide;
    quantityBtc: number;
    entryPrice: number;
    exitPrice: number;
    openedAtMs: number;
    closedAtMs: number;
    grossPnlUsd: number;
    totalFeesUsd: number;
    netPnlUsd: number;
    plannedRiskUsd: number;
    realizedR: number | null;
    exitReason: 'MANUAL' | 'PARTIAL' | 'TARGET' | 'STOP' | 'BREACH_LIQUIDATION';
    timeframe: string;
    amtEventType: string;
    levelSource: string;
    levelLabel: string;
    ruleVersion: string;
    note: string;
}

export interface PropEvaluationState {
    evaluationId: string;
    evaluationNumber: number;
    status: PropEvaluationStatus;
    breachReason: string | null;
    startedAtMs: number;
    endedAtMs: number | null;
    currentUtcDayKey: string;
    utcDayStartEquityUsd: number;
    dailyLossFloorUsd: number;
    staticLossFloorUsd: number;
    profitTargetUsd: number;
    closedBalanceUsd: number;
    peakEquityUsd: number;
    maxDrawdownUsd: number;
    maxDrawdownPct: number;
    openPositions: SimulatorPosition[];
    workingOrders: SimulatorOrder[];
    fills: SimulatorFill[];
    journal: SimulatorJournalEntry[];
    processedEventKeys: string[];
}

export interface PropSimulatorRootState {
    activeEvaluation: PropEvaluationState;
    archivedEvaluations: PropEvaluationState[];
    idSeq: number;
}

function roundCents(value: number): number {
    return Math.round(value * 100) / 100;
}

function roundBtc(value: number): number {
    return Math.round(value * 10_000) / 10_000;
}

export function formatUtcDayKey(timestampMs: number): string {
    return new Date(timestampMs).toISOString().slice(0, 10);
}

export function createFreshEvaluation(evaluationNumber = 1, nowMs = Date.now()): PropEvaluationState {
    const start = PROP_FIRM_PRESET_10K.startingBalanceUsd;
    return {
        evaluationId: `eval-${evaluationNumber}-${Math.floor(nowMs)}`,
        evaluationNumber,
        status: 'ACTIVE',
        breachReason: null,
        startedAtMs: nowMs,
        endedAtMs: null,
        currentUtcDayKey: formatUtcDayKey(nowMs),
        utcDayStartEquityUsd: start,
        dailyLossFloorUsd: roundCents(start * (1 - PROP_FIRM_PRESET_10K.dailyLossLimitPct / 100)),
        staticLossFloorUsd: PROP_FIRM_PRESET_10K.staticLossFloorUsd,
        profitTargetUsd: PROP_FIRM_PRESET_10K.profitTargetUsd,
        closedBalanceUsd: start,
        peakEquityUsd: start,
        maxDrawdownUsd: 0,
        maxDrawdownPct: 0,
        openPositions: [],
        workingOrders: [],
        fills: [],
        journal: [],
        processedEventKeys: [],
    };
}

export function createInitialPropSimulatorRoot(nowMs = Date.now()): PropSimulatorRootState {
    return {
        activeEvaluation: createFreshEvaluation(1, nowMs),
        archivedEvaluations: [],
        idSeq: 1,
    };
}

export function activeLossFloorUsd(evalState: PropEvaluationState): number {
    return Math.max(evalState.dailyLossFloorUsd, evalState.staticLossFloorUsd);
}

export function computeUnrealizedPnlUsd(position: SimulatorPosition, markPrice: number): number {
    const signedDiff =
        position.side === 'LONG' ? markPrice - position.entryPrice : position.entryPrice - markPrice;
    return signedDiff * position.quantityBtc;
}

export function computeMarkEquityUsd(evalState: PropEvaluationState, markPrice: number): number {
    const unrealized = evalState.openPositions.reduce(
        (sum, pos) => sum + computeUnrealizedPnlUsd(pos, markPrice),
        0,
    );
    const estCloseFees = evalState.openPositions.reduce(
        (sum, pos) => sum + pos.quantityBtc * markPrice * (PROP_FIRM_PRESET_10K.executionModel.takerFeeBps / 10_000),
        0,
    );
    return roundCents(evalState.closedBalanceUsd + unrealized - estCloseFees);
}

export function computeAvailableRiskAndSize(params: {
    evalState: PropEvaluationState;
    markPrice: number;
    entryPrice: number;
    stopPrice: number;
    requestedRiskPct?: number;
}): {
    equityUsd: number;
    activeFloorUsd: number;
    remainingBufferUsd: number;
    effectiveRiskUsd: number;
    recommendedQuantityBtc: number;
    cappedByFloor: boolean;
} {
    const equityUsd = computeMarkEquityUsd(params.evalState, params.markPrice);
    const activeFloorUsd = activeLossFloorUsd(params.evalState);
    const remainingBufferUsd = Math.max(0, roundCents(equityUsd - activeFloorUsd));
    const riskPct = Math.max(0.1, Math.min(5, params.requestedRiskPct ?? PROP_FIRM_PRESET_10K.defaultRiskPct));
    const desiredRiskUsd = equityUsd * (riskPct / 100);
    const cappedByFloor = desiredRiskUsd > remainingBufferUsd;
    const effectiveRiskUsd = roundCents(Math.min(desiredRiskUsd, remainingBufferUsd));

    const stopDist = Math.abs(params.entryPrice - params.stopPrice);
    const feeBufferPerBtc =
        params.entryPrice *
        ((PROP_FIRM_PRESET_10K.executionModel.takerFeeBps * 2 + PROP_FIRM_PRESET_10K.executionModel.stopSlippageBps) /
            10_000);
    const perBtcRisk = stopDist + feeBufferPerBtc;
    const recommendedQuantityBtc =
        perBtcRisk > 0 && effectiveRiskUsd > 0 ? roundBtc(effectiveRiskUsd / perBtcRisk) : 0;

    return {
        equityUsd,
        activeFloorUsd,
        remainingBufferUsd,
        effectiveRiskUsd,
        recommendedQuantityBtc,
        cappedByFloor,
    };
}

function nextId(root: PropSimulatorRootState, prefix: string): [PropSimulatorRootState, string] {
    const id = `${prefix}-${root.activeEvaluation.evaluationNumber}-${root.idSeq}`;
    return [{ ...root, idSeq: root.idSeq + 1 }, id];
}

function recordEventKey(keys: readonly string[], key?: string): string[] {
    if (!key) return [...keys];
    return [...keys, key].slice(-500);
}

function updateDrawdownAndPeak(evalState: PropEvaluationState, equityUsd: number): PropEvaluationState {
    const peakEquityUsd = Math.max(evalState.peakEquityUsd, equityUsd);
    const drawdownUsd = Math.max(0, roundCents(peakEquityUsd - equityUsd));
    const maxDrawdownUsd = Math.max(evalState.maxDrawdownUsd, drawdownUsd);
    const drawdownPct = peakEquityUsd > 0 ? Math.round((maxDrawdownUsd / peakEquityUsd) * 10_000) / 100 : 0;
    return {
        ...evalState,
        peakEquityUsd,
        maxDrawdownUsd,
        maxDrawdownPct: Math.max(evalState.maxDrawdownPct, drawdownPct),
    };
}

function maybeFinalizeTargetOrRollover(
    evalState: PropEvaluationState,
    markPrice: number,
    timestampMs: number,
): PropEvaluationState {
    if (evalState.status !== 'ACTIVE') return evalState;
    let next = evalState;

    // Profit target requires closed balance >= $11,200 AFTER fees/slippage with zero open positions and zero breach
    if (next.openPositions.length === 0 && next.closedBalanceUsd >= next.profitTargetUsd) {
        return {
            ...next,
            status: 'PASSED',
            endedAtMs: timestampMs,
            workingOrders: [],
        };
    }

    // 00:00 UTC daily rollover recalculates daily 3% floor off current mark-to-market equity
    const dayKey = formatUtcDayKey(timestampMs);
    if (dayKey !== next.currentUtcDayKey) {
        const markEquity = computeMarkEquityUsd(next, markPrice);
        next = {
            ...next,
            currentUtcDayKey: dayKey,
            utcDayStartEquityUsd: markEquity,
            dailyLossFloorUsd: roundCents(markEquity * (1 - PROP_FIRM_PRESET_10K.dailyLossLimitPct / 100)),
        };
    }

    return next;
}

function applyBreachLiquidation(
    root: PropSimulatorRootState,
    markPrice: number,
    timestampMs: number,
): PropSimulatorRootState {
    const evalState = root.activeEvaluation;
    if (evalState.status !== 'ACTIVE') return root;
    const activeFloor = activeLossFloorUsd(evalState);
    const breachType: PropEvaluationStatus =
        evalState.dailyLossFloorUsd >= evalState.staticLossFloorUsd ? 'FAILED_DAILY_LOSS' : 'FAILED_MAX_LOSS';

    let curRoot = root;
    let balance = evalState.closedBalanceUsd;
    const fills = [...evalState.fills];
    const journal = [...evalState.journal];

    for (const pos of evalState.openPositions) {
        const slipFactor = PROP_FIRM_PRESET_10K.executionModel.stopSlippageBps / 10_000;
        const exitPrice = pos.side === 'LONG' ? markPrice * (1 - slipFactor) : markPrice * (1 + slipFactor);
        const grossPnl =
            (pos.side === 'LONG' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.quantityBtc;
        const exitFeeUsd = roundCents(pos.quantityBtc * exitPrice * (PROP_FIRM_PRESET_10K.executionModel.takerFeeBps / 10_000));
        const slippageUsd = roundCents(Math.abs(markPrice - exitPrice) * pos.quantityBtc);
        const netRealizedForClose = grossPnl - exitFeeUsd;
        const lifetimeNetPnl = grossPnl - exitFeeUsd - pos.remainingEntryFeeUsd;
        balance = roundCents(balance + netRealizedForClose);

        let fillId: string;
        [curRoot, fillId] = nextId(curRoot, 'fill');
        fills.push({
            id: fillId,
            orderId: 'breach-liquidation',
            positionId: pos.id,
            side: pos.side,
            action: 'LIQUIDATED',
            orderType: 'STOP',
            quantityBtc: pos.quantityBtc,
            fillPrice: exitPrice,
            feeUsd: exitFeeUsd,
            slippageUsd,
            realizedPnlNetUsd: roundCents(lifetimeNetPnl),
            timestampMs,
        });

        let jId: string;
        [curRoot, jId] = nextId(curRoot, 'jrnl');
        journal.push({
            id: jId,
            evaluationId: evalState.evaluationId,
            positionId: pos.id,
            side: pos.side,
            quantityBtc: pos.quantityBtc,
            entryPrice: pos.entryPrice,
            exitPrice,
            openedAtMs: pos.openedAtMs,
            closedAtMs: timestampMs,
            grossPnlUsd: roundCents(grossPnl),
            totalFeesUsd: roundCents(pos.remainingEntryFeeUsd + exitFeeUsd),
            netPnlUsd: roundCents(lifetimeNetPnl),
            plannedRiskUsd: pos.plannedRiskUsd,
            realizedR: pos.plannedRiskUsd > 0 ? Math.round((lifetimeNetPnl / pos.plannedRiskUsd) * 100) / 100 : null,
            exitReason: 'BREACH_LIQUIDATION',
            timeframe: pos.timeframe,
            amtEventType: pos.amtContext?.amtEventType ?? 'NONE',
            levelSource: pos.amtContext?.levelSource ?? 'NONE',
            levelLabel: pos.amtContext?.levelLabel ?? 'Manual',
            ruleVersion: pos.amtContext?.ruleVersion ?? 'manual',
            note: pos.amtContext?.note ?? '',
        });
    }

    const updated = updateDrawdownAndPeak(
        {
            ...evalState,
            status: breachType,
            breachReason:
                breachType === 'FAILED_DAILY_LOSS'
                    ? `Equity touched 3% daily loss floor ($${activeFloor.toFixed(2)})`
                    : `Equity touched 5% max static loss floor ($${activeFloor.toFixed(2)})`,
            endedAtMs: timestampMs,
            closedBalanceUsd: balance,
            openPositions: [],
            workingOrders: [],
            fills,
            journal,
        },
        balance,
    );

    return { ...curRoot, activeEvaluation: updated };
}

function closePositionInternal(
    root: PropSimulatorRootState,
    params: {
        positionId: string;
        closeQtyBtc: number;
        executionPrice: number;
        isStopOrLiquidation: boolean;
        reason: SimulatorJournalEntry['exitReason'];
        timestampMs: number;
        orderId: string;
        eventKey?: string;
    },
): PropSimulatorRootState {
    const evalState = root.activeEvaluation;
    if (evalState.status !== 'ACTIVE') return root;
    if (params.eventKey && evalState.processedEventKeys.includes(params.eventKey)) return root;

    const posIndex = evalState.openPositions.findIndex((p) => p.id === params.positionId);
    if (posIndex < 0) return root;
    const pos = evalState.openPositions[posIndex];
    const closeQty = Math.min(pos.quantityBtc, roundBtc(params.closeQtyBtc));
    if (closeQty <= 0) return root;

    const slipBps = params.reason === 'TARGET'
        ? 0
        : params.isStopOrLiquidation
          ? PROP_FIRM_PRESET_10K.executionModel.stopSlippageBps
          : PROP_FIRM_PRESET_10K.executionModel.marketSlippageBps;
    const feeBps =
        params.reason === 'TARGET'
            ? PROP_FIRM_PRESET_10K.executionModel.makerFeeBps
            : PROP_FIRM_PRESET_10K.executionModel.takerFeeBps;
    const slipFrac = slipBps / 10_000;
    const exitPrice =
        pos.side === 'LONG' ? params.executionPrice * (1 - slipFrac) : params.executionPrice * (1 + slipFrac);
    const grossPnl = (pos.side === 'LONG' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * closeQty;
    const exitFeeUsd = roundCents(closeQty * exitPrice * (feeBps / 10_000));
    const slippageUsd = roundCents(Math.abs(params.executionPrice - exitPrice) * closeQty);
    const qtyFraction = closeQty / pos.quantityBtc;
    const allocatedEntryFee = roundCents(pos.remainingEntryFeeUsd * qtyFraction);
    const allocatedRisk = roundCents(pos.plannedRiskUsd * qtyFraction);
    const netBalanceDelta = grossPnl - exitFeeUsd;
    const lifetimeNetPnl = grossPnl - exitFeeUsd - allocatedEntryFee;

    let curRoot = root;
    let fillId: string;
    let journalId: string;
    [curRoot, fillId] = nextId(curRoot, 'fill');
    [curRoot, journalId] = nextId(curRoot, 'jrnl');

    const remainingQty = roundBtc(pos.quantityBtc - closeQty);
    const nextPositions =
        remainingQty > 0
            ? evalState.openPositions.map((p, i) =>
                  i === posIndex
                      ? {
                            ...p,
                            quantityBtc: remainingQty,
                            remainingEntryFeeUsd: roundCents(Math.max(0, p.remainingEntryFeeUsd - allocatedEntryFee)),
                            plannedRiskUsd: roundCents(Math.max(0, p.plannedRiskUsd - allocatedRisk)),
                        }
                      : p,
              )
            : evalState.openPositions.filter((_, i) => i !== posIndex);

    const nextBalance = roundCents(evalState.closedBalanceUsd + netBalanceDelta);
    const action: SimulatorFill['action'] = remainingQty > 0 ? 'PARTIAL_CLOSE' : 'CLOSE';
    const nextEval: PropEvaluationState = maybeFinalizeTargetOrRollover(
        updateDrawdownAndPeak(
            {
                ...evalState,
                closedBalanceUsd: nextBalance,
                openPositions: nextPositions,
                fills: [
                    ...evalState.fills,
                    {
                        id: fillId,
                        orderId: params.orderId,
                        positionId: pos.id,
                        side: pos.side,
                        action,
                        orderType: params.isStopOrLiquidation ? 'STOP' : params.reason === 'TARGET' ? 'LIMIT' : 'MARKET',
                        quantityBtc: closeQty,
                        fillPrice: exitPrice,
                        feeUsd: exitFeeUsd,
                        slippageUsd,
                        realizedPnlNetUsd: roundCents(lifetimeNetPnl),
                        timestampMs: params.timestampMs,
                        eventKey: params.eventKey,
                    },
                ],
                journal: [
                    ...evalState.journal,
                    {
                        id: journalId,
                        evaluationId: evalState.evaluationId,
                        positionId: pos.id,
                        side: pos.side,
                        quantityBtc: closeQty,
                        entryPrice: pos.entryPrice,
                        exitPrice,
                        openedAtMs: pos.openedAtMs,
                        closedAtMs: params.timestampMs,
                        grossPnlUsd: roundCents(grossPnl),
                        totalFeesUsd: roundCents(allocatedEntryFee + exitFeeUsd),
                        netPnlUsd: roundCents(lifetimeNetPnl),
                        plannedRiskUsd: allocatedRisk,
                        realizedR: allocatedRisk > 0 ? Math.round((lifetimeNetPnl / allocatedRisk) * 100) / 100 : null,
                        exitReason: remainingQty > 0 ? 'PARTIAL' : params.reason,
                        timeframe: pos.timeframe,
                        amtEventType: pos.amtContext?.amtEventType ?? 'NONE',
                        levelSource: pos.amtContext?.levelSource ?? 'NONE',
                        levelLabel: pos.amtContext?.levelLabel ?? 'Manual',
                        ruleVersion: pos.amtContext?.ruleVersion ?? 'manual',
                        note: pos.amtContext?.note ?? '',
                    },
                ],
                processedEventKeys: recordEventKey(evalState.processedEventKeys, params.eventKey),
            },
            computeMarkEquityUsd(
                { ...evalState, closedBalanceUsd: nextBalance, openPositions: nextPositions },
                params.executionPrice,
            ),
        ),
        params.executionPrice,
        params.timestampMs,
    );

    return { ...curRoot, activeEvaluation: nextEval };
}

export function placeSimulatorOrder(
    root: PropSimulatorRootState,
    params: {
        orderType: SimulatorOrderType;
        side: SimulatorSide;
        quantityBtc: number;
        marketPrice: number;
        limitOrStopPrice?: number;
        stopPrice?: number | null;
        targetPrice?: number | null;
        plannedRiskUsd?: number;
        timeframe?: string;
        amtContext?: TradeAmtContext;
        timestampMs?: number;
        eventKey?: string;
    },
): { state: PropSimulatorRootState; error?: string } {
    const evalState = root.activeEvaluation;
    if (evalState.status !== 'ACTIVE') {
        return { state: root, error: `Evaluation is locked (${evalState.status}). Start a new evaluation.` };
    }
    if (params.eventKey && evalState.processedEventKeys.includes(params.eventKey)) {
        return { state: root };
    }

    const qty = roundBtc(params.quantityBtc);
    if (!Number.isFinite(qty) || qty <= 0) {
        return { state: root, error: 'Order quantity must be positive.' };
    }

    const nowMs = params.timestampMs ?? Date.now();
    let curRoot = root;
    curRoot = {
        ...curRoot,
        activeEvaluation: maybeFinalizeTargetOrRollover(curRoot.activeEvaluation, params.marketPrice, nowMs),
    };

    if (params.orderType !== 'MARKET') {
        const trigger = params.limitOrStopPrice ?? params.marketPrice;
        if (!Number.isFinite(trigger) || trigger <= 0) {
            return { state: curRoot, error: 'Trigger price must be positive.' };
        }
        let orderId: string;
        [curRoot, orderId] = nextId(curRoot, 'ord');
        const order: SimulatorOrder = {
            id: orderId,
            orderType: params.orderType,
            side: params.side,
            quantityBtc: qty,
            limitOrStopPrice: trigger,
            stopPrice: params.stopPrice ?? null,
            targetPrice: params.targetPrice ?? null,
            plannedRiskUsd: Math.max(0, roundCents(params.plannedRiskUsd ?? 0)),
            timeframe: params.timeframe ?? '1H',
            amtContext: params.amtContext,
            createdAtMs: nowMs,
            eventKey: params.eventKey,
        };
        return {
            state: {
                ...curRoot,
                activeEvaluation: {
                    ...curRoot.activeEvaluation,
                    workingOrders: [...curRoot.activeEvaluation.workingOrders, order],
                    processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, params.eventKey),
                },
            },
        };
    }

    // Immediate Market execution with taker fee + market slippage
    const slipFrac = PROP_FIRM_PRESET_10K.executionModel.marketSlippageBps / 10_000;
    const fillPrice = params.side === 'LONG' ? params.marketPrice * (1 + slipFrac) : params.marketPrice * (1 - slipFrac);
    const feeUsd = roundCents(qty * fillPrice * (PROP_FIRM_PRESET_10K.executionModel.takerFeeBps / 10_000));
    const slippageUsd = roundCents(Math.abs(fillPrice - params.marketPrice) * qty);

    let posId: string;
    let fillId: string;
    [curRoot, posId] = nextId(curRoot, 'pos');
    [curRoot, fillId] = nextId(curRoot, 'fill');

    const nextPos: SimulatorPosition = {
        id: posId,
        side: params.side,
        quantityBtc: qty,
        initialQuantityBtc: qty,
        entryPrice: fillPrice,
        stopPrice: params.stopPrice ?? null,
        targetPrice: params.targetPrice ?? null,
        openedAtMs: nowMs,
        entryFeeUsd: feeUsd,
        remainingEntryFeeUsd: feeUsd,
        plannedRiskUsd: Math.max(0, roundCents(params.plannedRiskUsd ?? 0)),
        timeframe: params.timeframe ?? '1H',
        amtContext: params.amtContext,
    };

    const nextBalance = roundCents(curRoot.activeEvaluation.closedBalanceUsd - feeUsd);
    const nextEval = {
        ...curRoot.activeEvaluation,
        closedBalanceUsd: nextBalance,
        openPositions: [...curRoot.activeEvaluation.openPositions, nextPos],
        fills: [
            ...curRoot.activeEvaluation.fills,
            {
                id: fillId,
                orderId: `mkt-${posId}`,
                positionId: posId,
                side: params.side,
                action: 'OPEN' as const,
                orderType: 'MARKET' as const,
                quantityBtc: qty,
                fillPrice,
                feeUsd,
                slippageUsd,
                realizedPnlNetUsd: -feeUsd,
                timestampMs: nowMs,
                eventKey: params.eventKey,
            },
        ],
        processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, params.eventKey),
    };

    curRoot = { ...curRoot, activeEvaluation: nextEval };
    if (computeMarkEquityUsd(curRoot.activeEvaluation, params.marketPrice) <= activeLossFloorUsd(curRoot.activeEvaluation)) {
        curRoot = applyBreachLiquidation(curRoot, params.marketPrice, nowMs);
    }
    return { state: curRoot };
}

export function cancelWorkingOrder(root: PropSimulatorRootState, orderId: string): PropSimulatorRootState {
    if (root.activeEvaluation.status !== 'ACTIVE') return root;
    return {
        ...root,
        activeEvaluation: {
            ...root.activeEvaluation,
            workingOrders: root.activeEvaluation.workingOrders.filter((o) => o.id !== orderId),
        },
    };
}

export function closeOpenPosition(
    root: PropSimulatorRootState,
    params: {
        positionId: string;
        marketPrice: number;
        quantityBtc?: number;
        timestampMs?: number;
        eventKey?: string;
    },
): PropSimulatorRootState {
    const pos = root.activeEvaluation.openPositions.find((p) => p.id === params.positionId);
    if (!pos) return root;
    return closePositionInternal(root, {
        positionId: pos.id,
        closeQtyBtc: params.quantityBtc ?? pos.quantityBtc,
        executionPrice: params.marketPrice,
        isStopOrLiquidation: false,
        reason: params.quantityBtc && params.quantityBtc < pos.quantityBtc ? 'PARTIAL' : 'MANUAL',
        timestampMs: params.timestampMs ?? Date.now(),
        orderId: 'manual-close',
        eventKey: params.eventKey,
    });
}

export function evaluateMarketPriceTick(
    root: PropSimulatorRootState,
    params: {
        price: number;
        lowPrice?: number;
        highPrice?: number;
        timestampMs: number;
        eventKey?: string;
    },
): PropSimulatorRootState {
    let curRoot = root;
    let evalState = curRoot.activeEvaluation;
    if (evalState.status !== 'ACTIVE') return curRoot;
    if (params.eventKey && evalState.processedEventKeys.includes(params.eventKey)) return curRoot;

    const low = Math.min(params.price, params.lowPrice ?? params.price);
    const high = Math.max(params.price, params.highPrice ?? params.price);

    // 1. Touch breach check FIRST across tick/wick range [low, high] before any rollover or new fills
    const eqAtLow = computeMarkEquityUsd(evalState, low);
    const eqAtHigh = computeMarkEquityUsd(evalState, high);
    const activeFloor = activeLossFloorUsd(evalState);
    if (eqAtLow <= activeFloor || eqAtHigh <= activeFloor) {
        const breachPrice = eqAtLow <= eqAtHigh ? low : high;
        return applyBreachLiquidation(curRoot, breachPrice, params.timestampMs);
    }

    // 2. Check UTC day rollover cleanly
    evalState = maybeFinalizeTargetOrRollover(evalState, params.price, params.timestampMs);
    curRoot = { ...curRoot, activeEvaluation: evalState };
    if (curRoot.activeEvaluation.status !== 'ACTIVE') return curRoot;

    // 3. Trigger working Limit & Stop orders idempotently
    const remainingOrders: SimulatorOrder[] = [];
    for (const order of curRoot.activeEvaluation.workingOrders) {
        const triggered =
            order.orderType === 'LIMIT'
                ? order.side === 'LONG'
                    ? low <= order.limitOrStopPrice
                    : high >= order.limitOrStopPrice
                : order.side === 'LONG'
                  ? high >= order.limitOrStopPrice
                  : low <= order.limitOrStopPrice;

        if (!triggered) {
            remainingOrders.push(order);
            continue;
        }

        const fillKey = `ordfill-${order.id}`;
        if (curRoot.activeEvaluation.processedEventKeys.includes(fillKey)) continue;

        const isStop = order.orderType === 'STOP';
        const slipFrac = isStop ? PROP_FIRM_PRESET_10K.executionModel.stopSlippageBps / 10_000 : 0;
        const feeBps = isStop
            ? PROP_FIRM_PRESET_10K.executionModel.takerFeeBps
            : PROP_FIRM_PRESET_10K.executionModel.makerFeeBps;
        const fillPrice =
            order.side === 'LONG' ? order.limitOrStopPrice * (1 + slipFrac) : order.limitOrStopPrice * (1 - slipFrac);
        const feeUsd = roundCents(order.quantityBtc * fillPrice * (feeBps / 10_000));
        const slippageUsd = roundCents(Math.abs(fillPrice - order.limitOrStopPrice) * order.quantityBtc);

        let posId: string;
        let fillId: string;
        [curRoot, posId] = nextId(curRoot, 'pos');
        [curRoot, fillId] = nextId(curRoot, 'fill');

        curRoot = {
            ...curRoot,
            activeEvaluation: {
                ...curRoot.activeEvaluation,
                closedBalanceUsd: roundCents(curRoot.activeEvaluation.closedBalanceUsd - feeUsd),
                openPositions: [
                    ...curRoot.activeEvaluation.openPositions,
                    {
                        id: posId,
                        side: order.side,
                        quantityBtc: order.quantityBtc,
                        initialQuantityBtc: order.quantityBtc,
                        entryPrice: fillPrice,
                        stopPrice: order.stopPrice,
                        targetPrice: order.targetPrice,
                        openedAtMs: params.timestampMs,
                        entryFeeUsd: feeUsd,
                        remainingEntryFeeUsd: feeUsd,
                        plannedRiskUsd: order.plannedRiskUsd,
                        timeframe: order.timeframe,
                        amtContext: order.amtContext,
                    },
                ],
                fills: [
                    ...curRoot.activeEvaluation.fills,
                    {
                        id: fillId,
                        orderId: order.id,
                        positionId: posId,
                        side: order.side,
                        action: 'OPEN',
                        orderType: order.orderType,
                        quantityBtc: order.quantityBtc,
                        fillPrice,
                        feeUsd,
                        slippageUsd,
                        realizedPnlNetUsd: -feeUsd,
                        timestampMs: params.timestampMs,
                        eventKey: fillKey,
                    },
                ],
                processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, fillKey),
            },
        };
    }

    curRoot = {
        ...curRoot,
        activeEvaluation: {
            ...curRoot.activeEvaluation,
            workingOrders: remainingOrders,
        },
    };

    // 4. Evaluate Stop-Loss / Take-Profit exits conservatively (Stop checked first if same bar hits both)
    for (const pos of [...curRoot.activeEvaluation.openPositions]) {
        const hitStop =
            pos.stopPrice !== null && (pos.side === 'LONG' ? low <= pos.stopPrice : high >= pos.stopPrice);
        if (hitStop && pos.stopPrice !== null) {
            curRoot = closePositionInternal(curRoot, {
                positionId: pos.id,
                closeQtyBtc: pos.quantityBtc,
                executionPrice: pos.stopPrice,
                isStopOrLiquidation: true,
                reason: 'STOP',
                timestampMs: params.timestampMs,
                orderId: 'sl-auto',
                eventKey: `sl-${pos.id}`,
            });
            continue;
        }
        const hitTarget =
            pos.targetPrice !== null && (pos.side === 'LONG' ? high >= pos.targetPrice : low <= pos.targetPrice);
        if (hitTarget && pos.targetPrice !== null) {
            curRoot = closePositionInternal(curRoot, {
                positionId: pos.id,
                closeQtyBtc: pos.quantityBtc,
                executionPrice: pos.targetPrice,
                isStopOrLiquidation: false,
                reason: 'TARGET',
                timestampMs: params.timestampMs,
                orderId: 'tp-auto',
                eventKey: `tp-${pos.id}`,
            });
        }
    }

    // 5. Re-check equity breach and drawdown after fills/exits
    if (curRoot.activeEvaluation.status === 'ACTIVE') {
        const latestEq = computeMarkEquityUsd(curRoot.activeEvaluation, params.price);
        if (latestEq <= activeLossFloorUsd(curRoot.activeEvaluation)) {
            curRoot = applyBreachLiquidation(curRoot, params.price, params.timestampMs);
        } else {
            curRoot = {
                ...curRoot,
                activeEvaluation: maybeFinalizeTargetOrRollover(
                    updateDrawdownAndPeak(
                        {
                            ...curRoot.activeEvaluation,
                            processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, params.eventKey),
                        },
                        latestEq,
                    ),
                    params.price,
                    params.timestampMs,
                ),
            };
        }
    }

    return curRoot;
}

export function startNewEvaluation(root: PropSimulatorRootState, nowMs = Date.now()): PropSimulatorRootState {
    const prev = root.activeEvaluation;
    const archivedEntry: PropEvaluationState =
        prev.status === 'ACTIVE'
            ? { ...prev, endedAtMs: nowMs }
            : prev;
    const nextNum = prev.evaluationNumber + 1;
    return {
        archivedEvaluations: [archivedEntry, ...root.archivedEvaluations],
        activeEvaluation: createFreshEvaluation(nextNum, nowMs),
        idSeq: 1,
    };
}
