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

export type SimulatorExecutionMode = 'LIVE_PAPER' | 'REPLAY';
export type SimulatorFillAssumption = 'TRADE_SEQUENCE' | 'NEXT_BAR_OPEN' | 'STOP_FIRST_CONSERVATIVE';

export type DriftConfirmationStatus = 'NONE' | 'ALIGNED' | 'DISAGREES' | 'UNAVAILABLE';

export interface TradeAmtContext {
    amtEventType?: string;
    levelSource?: string;
    levelLabel?: string;
    ruleVersion?: string;
    timeframe?: string;
    driftConfirmation?: DriftConfirmationStatus;
    note?: string;
}

export interface OrderSubmissionReceipt {
    id: string;
    status: 'FILLED' | 'WORKING' | 'QUEUED' | 'REJECTED';
    side: SimulatorSide;
    orderType: SimulatorOrderType;
    quantityBtc: number;
    price: number | null;
    executionMode: SimulatorExecutionMode;
    sessionId: string;
    positionId?: string;
    orderId?: string;
    reason?: string;
    timestampMs: number;
}

export interface SimulatorPosition {
    preserveInitialRisk?: boolean;
    leverage?: number;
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
    executionMode?: SimulatorExecutionMode;
    sessionId?: string;
    fillAssumption?: SimulatorFillAssumption;
    amtContext?: TradeAmtContext;
}

export interface SimulatorOrder {
    leverage?: number;
    requestedRiskPct?: number;
    originalBudgetUsd?: number;
    id: string;
    orderType: SimulatorOrderType;
    side: SimulatorSide;
    quantityBtc: number;
    limitOrStopPrice: number;
    stopPrice: number | null;
    targetPrice: number | null;
    plannedRiskUsd: number;
    timeframe: string;
    executionMode?: SimulatorExecutionMode;
    sessionId?: string;
    queuedUntilNextTick?: boolean;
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
    executionMode?: SimulatorExecutionMode;
    sessionId?: string;
    fillAssumption?: SimulatorFillAssumption;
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
    executionMode?: SimulatorExecutionMode;
    sessionId?: string;
    fillAssumption?: SimulatorFillAssumption;
    driftConfirmation?: DriftConfirmationStatus;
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
    riskCancellations?: Array<{orderId:string, timestampMs:number, reason:string}>;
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

export function computeMarkEquityUsd(
    evalState: PropEvaluationState,
    markPrice: number,
    modeFilter?: SimulatorExecutionMode,
): number {
    const positions = modeFilter
        ? evalState.openPositions.filter((pos) => (pos.executionMode ?? 'LIVE_PAPER') === modeFilter)
        : evalState.openPositions;
    const unrealized = positions.reduce(
        (sum, pos) => sum + computeUnrealizedPnlUsd(pos, markPrice),
        0,
    );
    const estCloseFees = positions.reduce(
        (sum, pos) => sum + pos.quantityBtc * markPrice * (PROP_FIRM_PRESET_10K.executionModel.takerFeeBps / 10_000),
        0,
    );
    return roundCents(evalState.closedBalanceUsd + unrealized - estCloseFees);
}

// Linear BTC paper contracts. Gross margin reservation, no hedging offsets.
export function estimateDraftEconomics(
    entry: number, stop: number, target: number | null, side: SimulatorSide,
    kind: SimulatorOrderType, qty: number,
) {
    const c = PROP_FIRM_PRESET_10K.executionModel;
    const sign = side === 'LONG' ? 1 : -1;
    const slip = kind === 'LIMIT' ? 0 : kind === 'STOP' ? c.stopSlippageBps : c.marketSlippageBps;
    const fill = entry * (1 + sign * slip / 10000);
    const exit = stop * (1 - sign * c.stopSlippageBps / 10000);
    const entryFee = qty * fill * (kind === 'LIMIT' ? c.makerFeeBps : c.takerFeeBps) / 10000;
    const stopCosts = entryFee + qty * (exit * c.takerFeeBps / 10000 + Math.abs(fill-entry) + Math.abs(exit-stop));
    const loss = qty * sign * (entry-stop) + stopCosts;
    const reward = target === null ? null :
        qty * (sign * (target-fill) - target * c.makerFeeBps / 10000) - entryFee;
    return {fill,entryFee,stopCosts,loss,reward,ratio:reward !== null && loss > 0 ? reward/loss : null};
}

export function draftMargin(state:PropEvaluationState, mark:number, fill:number, qty:number, leverage:number, fee:number) {
    const valid = Number.isInteger(leverage) && leverage >= 1 && leverage <= 100;
    const open = state.openPositions.reduce((total,p)=>total + mark*p.quantityBtc/(p.leverage ?? 1),0);
    const pending = state.workingOrders.reduce((total,o)=>{
        const q=estimateDraftEconomics(o.limitOrStopPrice,o.stopPrice ?? 0,null,o.side,o.orderType,o.quantityBtc);
        return total + q.fill*o.quantityBtc/(o.leverage ?? 1) + q.entryFee;
    },0);
    const free = Math.max(0,computeMarkEquityUsd(state,mark)-open-pending);
    const required = valid ? fill*qty/leverage : Infinity;
    return {free,required,allowed:valid && Number.isFinite(required) && required+fee<=free};
}

export function computeAvailableRiskAndSize(params: {
    evalState: PropEvaluationState;
    markPrice: number;
    entryPrice: number;
    stopPrice: number;
    requestedRiskPct?: number;
    side?: SimulatorSide;
    orderType?: SimulatorOrderType;
}): {
    equityUsd: number;
    activeFloorUsd: number;
    remainingBufferUsd: number;
    effectiveRiskUsd: number;
    recommendedQuantityBtc: number;
    plannedLossUsd: number;
    reservedRiskUsd: number;
    cappedByFloor: boolean;
} {
    const equityUsd = computeMarkEquityUsd(params.evalState, params.markPrice);
    const activeFloorUsd = activeLossFloorUsd(params.evalState);
    const remainingBufferUsd = Math.max(0, roundCents(equityUsd - activeFloorUsd));
    const pct = params.requestedRiskPct ?? PROP_FIRM_PRESET_10K.defaultRiskPct;
    const desiredRiskUsd = Number.isFinite(pct) && pct > 0 && pct <= 5 ? equityUsd * pct / 100 : 0;
    const costs = PROP_FIRM_PRESET_10K.executionModel;
    const unitLoss = (entry:number,stop:number,side:SimulatorSide,kind:SimulatorOrderType) =>
        estimateDraftEconomics(entry,stop,null,side,kind,1).loss;
    // Mark equity already accounts for entry costs. Reserve adverse movement
    // from the current mark, including a conservative stop execution buffer.
    const open = params.evalState.openPositions.reduce((sum, p) => {
        if (!p.stopPrice) return Infinity;
        const sign = p.side === 'LONG' ? 1 : -1;
        return sum + p.quantityBtc * Math.max(0, sign * (params.markPrice - p.stopPrice)
            + p.stopPrice * (costs.stopSlippageBps + costs.takerFeeBps) / 10000);
    }, 0);
    const pending = params.evalState.workingOrders.reduce((sum, p) => p.stopPrice
        ? sum + p.quantityBtc * Math.max(0, unitLoss(p.limitOrStopPrice, p.stopPrice, p.side, p.orderType))
        : Infinity, 0);
    const reservedRiskUsd = open + pending;
    const available = Math.max(0, remainingBufferUsd - reservedRiskUsd);
    const cappedByFloor = desiredRiskUsd > available;
    const effectiveRiskUsd = Math.floor(Math.max(0, Math.min(desiredRiskUsd, available)) * 100) / 100;
    const {entryPrice, stopPrice, markPrice} = params;
    const side = params.side ?? (stopPrice < entryPrice ? 'LONG' : 'SHORT');
    const valid = [entryPrice, stopPrice, markPrice].every(v => Number.isFinite(v) && v > 0)
        && (side === 'LONG' ? stopPrice < entryPrice : stopPrice > entryPrice);
    const loss = unitLoss(entryPrice, stopPrice, side, params.orderType ?? 'MARKET');
    const steps = valid && loss > 0 ? Math.floor(effectiveRiskUsd * 10000 / loss) : 0;
    const recommendedQuantityBtc = Number.isSafeInteger(steps) ? steps / 10000 : 0;
    const plannedLossUsd = Math.ceil(recommendedQuantityBtc * loss * 100) / 100 || 0;

    return {
        equityUsd,
        activeFloorUsd,
        remainingBufferUsd,
        effectiveRiskUsd,
        plannedLossUsd, reservedRiskUsd, recommendedQuantityBtc,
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
            executionMode: pos.executionMode ?? 'LIVE_PAPER',
            sessionId: pos.sessionId,
            fillAssumption: pos.fillAssumption,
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
            executionMode: pos.executionMode ?? 'LIVE_PAPER',
            sessionId: pos.sessionId,
            fillAssumption: pos.fillAssumption,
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
        fillAssumption?: SimulatorFillAssumption;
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
                        executionMode: pos.executionMode ?? 'LIVE_PAPER',
                        sessionId: pos.sessionId,
                        fillAssumption: params.fillAssumption ?? pos.fillAssumption,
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
                        executionMode: pos.executionMode ?? 'LIVE_PAPER',
                        sessionId: pos.sessionId,
                        fillAssumption: params.fillAssumption ?? pos.fillAssumption,
                        driftConfirmation: pos.amtContext?.driftConfirmation ?? 'NONE',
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
        requestedRiskPct?: number;
        leverage?: number;
        timeframe?: string;
        amtContext?: TradeAmtContext;
        timestampMs?: number;
        eventKey?: string;
        executionMode?: SimulatorExecutionMode;
        sessionId?: string;
        replayPaused?: boolean;
        queueUntilNextTick?: boolean;
    },
): { state: PropSimulatorRootState; error?: string; receipt: OrderSubmissionReceipt } {
    const evalState = root.activeEvaluation;
    const nowMs = params.timestampMs ?? Date.now();
    const executionMode: SimulatorExecutionMode = params.executionMode ?? 'LIVE_PAPER';
    const sessionId = params.sessionId ?? (executionMode === 'REPLAY' ? 'replay-default' : 'live-paper');
    const makeRejectedReceipt = (reason: string): OrderSubmissionReceipt => ({
        id: `rcpt-rej-${root.idSeq}-${Math.round(nowMs)}`,
        status: 'REJECTED',
        side: params.side,
        orderType: params.orderType,
        quantityBtc: Number.isFinite(params.quantityBtc) ? params.quantityBtc : 0,
        price: null,
        executionMode,
        sessionId,
        reason,
        timestampMs: nowMs,
    });

    if (evalState.status !== 'ACTIVE') {
        const error = `Evaluation is locked (${evalState.status}). Start a new evaluation.`;
        return { state: root, error, receipt: makeRejectedReceipt(error) };
    }
    if (params.eventKey && evalState.processedEventKeys.includes(params.eventKey)) {
        return {
            state: root,
            receipt: makeRejectedReceipt('Duplicate order event suppressed.'),
        };
    }

    let originalBudgetUsd: number | undefined;
    if (params.requestedRiskPct !== undefined) {
        const entryPrice = params.orderType === 'MARKET' ? params.marketPrice : params.limitOrStopPrice ?? 0;
        const sizing = computeAvailableRiskAndSize({evalState, markPrice:params.marketPrice, entryPrice,
            stopPrice:params.stopPrice ?? 0, requestedRiskPct:params.requestedRiskPct,
            side:params.side, orderType:params.orderType});
        const estimate = estimateDraftEconomics(entryPrice,params.stopPrice ?? 0,params.targetPrice ?? null,
            params.side,params.orderType,params.quantityBtc);
        const margin = draftMargin(evalState,params.marketPrice,estimate.fill,params.quantityBtc,params.leverage ?? 5,estimate.entryFee);
        if (!margin.allowed || (estimate.reward !== null && !(estimate.reward > 0))) {
            const error = !margin.allowed ? 'Insufficient free margin or invalid simulated leverage.' : 'Target must cover estimated fees.';
            return {state:root,error,receipt:makeRejectedReceipt(error)};
        }
        originalBudgetUsd = sizing.effectiveRiskUsd;
        const invalidTrigger = params.orderType === 'STOP' &&
            (params.side === 'LONG' ? entryPrice <= params.marketPrice : entryPrice >= params.marketPrice);
        if (invalidTrigger || !sizing.recommendedQuantityBtc || params.quantityBtc !== sizing.recommendedQuantityBtc ||
            params.plannedRiskUsd !== sizing.plannedLossUsd) {
            const error = 'Draft risk or entry changed. Review quantity, trigger and protective stop.';
            return {state:root,error,receipt:makeRejectedReceipt(error)};
        }
    }

    const qty = roundBtc(params.quantityBtc);
    if (!Number.isFinite(qty) || qty <= 0) {
        const error = 'Order quantity must be positive.';
        return { state: root, error, receipt: makeRejectedReceipt(error) };
    }

    let curRoot = root;
    curRoot = {
        ...curRoot,
        activeEvaluation: maybeFinalizeTargetOrRollover(curRoot.activeEvaluation, params.marketPrice, nowMs),
    };

    const queueWhilePausedReplay =
        executionMode === 'REPLAY' && params.orderType === 'MARKET' && params.queueUntilNextTick === true;

    if (params.orderType !== 'MARKET' || queueWhilePausedReplay) {
        const trigger =
            params.orderType === 'MARKET'
                ? params.marketPrice
                : params.limitOrStopPrice ?? params.marketPrice;
        if (!Number.isFinite(trigger) || trigger <= 0) {
            const error = 'Trigger price must be positive.';
            return { state: curRoot, error, receipt: makeRejectedReceipt(error) };
        }
        let orderId: string;
        [curRoot, orderId] = nextId(curRoot, 'ord');
        const order: SimulatorOrder = {
            requestedRiskPct:params.requestedRiskPct, originalBudgetUsd,
            leverage:params.leverage ?? (params.requestedRiskPct === undefined ? 1 : 5),
            id: orderId,
            orderType: params.orderType,
            side: params.side,
            quantityBtc: qty,
            limitOrStopPrice: trigger,
            stopPrice: params.stopPrice ?? null,
            targetPrice: params.targetPrice ?? null,
            plannedRiskUsd: Math.max(0, roundCents(params.plannedRiskUsd ?? 0)),
            timeframe: params.timeframe ?? '1H',
            executionMode,
            sessionId,
            queuedUntilNextTick: queueWhilePausedReplay,
            amtContext: params.amtContext,
            createdAtMs: nowMs,
            eventKey: params.eventKey,
        };
        const status: OrderSubmissionReceipt['status'] = queueWhilePausedReplay ? 'QUEUED' : 'WORKING';
        return {
            state: {
                ...curRoot,
                activeEvaluation: {
                    ...curRoot.activeEvaluation,
                    workingOrders: [...curRoot.activeEvaluation.workingOrders, order],
                    processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, params.eventKey),
                },
            },
            receipt: {
                id: `rcpt-${orderId}`,
                status,
                side: params.side,
                orderType: params.orderType,
                quantityBtc: qty,
                price: queueWhilePausedReplay ? null : trigger,
                executionMode,
                sessionId,
                orderId,
                timestampMs: nowMs,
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
        preserveInitialRisk:params.requestedRiskPct!==undefined,
        leverage:params.leverage ?? (params.requestedRiskPct === undefined ? 1 : 5),
        entryPrice: fillPrice,
        stopPrice: params.stopPrice ?? null,
        targetPrice: params.targetPrice ?? null,
        openedAtMs: nowMs,
        entryFeeUsd: feeUsd,
        remainingEntryFeeUsd: feeUsd,
        plannedRiskUsd: Math.max(0, roundCents(params.plannedRiskUsd ?? 0)),
        timeframe: params.timeframe ?? '1H',
        executionMode,
        sessionId,
        fillAssumption: executionMode === 'REPLAY' ? 'TRADE_SEQUENCE' : undefined,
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
                executionMode,
                sessionId,
                fillAssumption: executionMode === 'REPLAY' ? ('TRADE_SEQUENCE' as const) : undefined,
                eventKey: params.eventKey,
            },
        ],
        processedEventKeys: recordEventKey(curRoot.activeEvaluation.processedEventKeys, params.eventKey),
    };

    curRoot = { ...curRoot, activeEvaluation: nextEval };
    if (computeMarkEquityUsd(curRoot.activeEvaluation, params.marketPrice) <= activeLossFloorUsd(curRoot.activeEvaluation)) {
        curRoot = applyBreachLiquidation(curRoot, params.marketPrice, nowMs);
    }
    return {
        state: curRoot,
        receipt: {
            id: `rcpt-${posId}`,
            status: 'FILLED',
            side: params.side,
            orderType: 'MARKET',
            quantityBtc: qty,
            price: fillPrice,
            executionMode,
            sessionId,
            positionId: posId,
            orderId: `mkt-${posId}`,
            timestampMs: nowMs,
        },
    };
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
        barOpenTimeMs?: number;
        eventKey?: string;
        executionMode?: SimulatorExecutionMode;
        sessionId?: string;
        tradeSequence?: ReadonlyArray<{ price: number; timestampMs: number }>;
    },
): PropSimulatorRootState {
    let curRoot = root;
    const evalState = curRoot.activeEvaluation;
    if (evalState.status !== 'ACTIVE') return curRoot;
    if (params.eventKey && evalState.processedEventKeys.includes(params.eventKey)) return curRoot;

    const targetMode: SimulatorExecutionMode = params.executionMode ?? 'LIVE_PAPER';
    const matchesOrder = (o: SimulatorOrder): boolean => {
        if ((o.executionMode ?? 'LIVE_PAPER') !== targetMode) return false;
        if (targetMode === 'REPLAY' && params.sessionId && o.sessionId && o.sessionId !== params.sessionId) {
            return false;
        }
        return true;
    };
    const matchesPosition = (p: SimulatorPosition): boolean => {
        if ((p.executionMode ?? 'LIVE_PAPER') !== targetMode) return false;
        if (targetMode === 'REPLAY' && params.sessionId && p.sessionId && p.sessionId !== params.sessionId) {
            return false;
        }
        return true;
    };

    const matchingPosCount = evalState.openPositions.filter(matchesPosition).length;
    const matchingOrderCount = evalState.workingOrders.filter(matchesOrder).length;
    if (matchingPosCount === 0 && matchingOrderCount === 0) {
        if (targetMode === 'LIVE_PAPER') {
            const rolled = maybeFinalizeTargetOrRollover(evalState, params.price, params.timestampMs);
            return rolled === evalState ? curRoot : { ...curRoot, activeEvaluation: rolled };
        }
        return curRoot;
    }

    const triggerWorkingOrder = (
        workingRoot: PropSimulatorRootState,
        order: SimulatorOrder,
        triggerPrice: number,
        triggerTimeMs: number,
        fillAssumption?: SimulatorFillAssumption,
    ): PropSimulatorRootState => {
        const fillKey = `ordfill-${order.id}`;
        if (workingRoot.activeEvaluation.processedEventKeys.includes(fillKey)) return workingRoot;

        const isStop = order.orderType === 'STOP';
        const isMarket = order.orderType === 'MARKET';
        const slipBps = isStop
            ? PROP_FIRM_PRESET_10K.executionModel.stopSlippageBps
            : isMarket
              ? PROP_FIRM_PRESET_10K.executionModel.marketSlippageBps
              : 0;
        const slipFrac = slipBps / 10_000;
        const feeBps =
            isStop || isMarket
                ? PROP_FIRM_PRESET_10K.executionModel.takerFeeBps
                : PROP_FIRM_PRESET_10K.executionModel.makerFeeBps;
        const sign = order.side === 'LONG' ? 1 : -1;
        const managed = order.requestedRiskPct !== undefined;
        const gap = Math.max(0, sign * (triggerPrice - order.limitOrStopPrice));
        const baseExecPrice = isMarket ? triggerPrice : order.limitOrStopPrice + (managed && isStop ? sign * gap : 0);
        // Remove this reservation before pricing the fill. Later orders in the same
        // tick must see either the new position or released capacity, never both.
        workingRoot = {...workingRoot,activeEvaluation:{...workingRoot.activeEvaluation,
            workingOrders:workingRoot.activeEvaluation.workingOrders.filter(o=>o.id!==order.id)}};
        if (managed) {
            const stop = order.stopPrice ?? 0;
            const sizing = computeAvailableRiskAndSize({
                evalState:workingRoot.activeEvaluation, markPrice:triggerPrice, entryPrice:baseExecPrice,
                stopPrice:stop, side:order.side, orderType:order.orderType, requestedRiskPct:order.requestedRiskPct,
            });
            const estimate = estimateDraftEconomics(baseExecPrice,stop,order.targetPrice,order.side,order.orderType,order.quantityBtc);
            const {fill:entry,loss} = estimate;
            const margin = draftMargin(workingRoot.activeEvaluation,triggerPrice,entry,order.quantityBtc,order.leverage ?? 5,estimate.entryFee);
            const cap = Math.min(order.originalBudgetUsd ?? 0,sizing.effectiveRiskUsd);
            const invalid = sign*(triggerPrice-stop)<=0 ||
                (order.targetPrice!==null && sign*(order.targetPrice-entry)<=0);
            if (!margin.allowed || invalid || (estimate.reward !== null && !(estimate.reward > 0)) || !Number.isFinite(loss) || loss>cap || order.quantityBtc>sizing.recommendedQuantityBtc) {
                const reason = !margin.allowed ? 'Insufficient free margin at trigger.' : invalid || (estimate.reward !== null && !(estimate.reward > 0)) ? 'Trigger invalidated the protective stop or target.'
                    : 'Estimated loss exceeds the approved or remaining risk budget.';
                const history = workingRoot.activeEvaluation.riskCancellations ?? [];
                return {...workingRoot,activeEvaluation:{...workingRoot.activeEvaluation,
                    riskCancellations:[...history,{orderId:order.id,timestampMs:triggerTimeMs,reason}].slice(-100)}};
            }
            order = {...order,plannedRiskUsd:Math.ceil(loss*100)/100};
        }
        const fillPrice = order.side === 'LONG' ? baseExecPrice * (1 + slipFrac) : baseExecPrice * (1 - slipFrac);
        const feeUsd = roundCents(order.quantityBtc * fillPrice * (feeBps / 10_000));
        const slippageUsd = roundCents(Math.abs(fillPrice - baseExecPrice) * order.quantityBtc);

        let posId: string;
        let fillId: string;
        let r = workingRoot;
        [r, posId] = nextId(r, 'pos');
        [r, fillId] = nextId(r, 'fill');

        return {
            ...r,
            activeEvaluation: {
                ...r.activeEvaluation,
                closedBalanceUsd: roundCents(r.activeEvaluation.closedBalanceUsd - feeUsd),
                openPositions: [
                    ...r.activeEvaluation.openPositions,
                    {
                        id: posId,
                        side: order.side,
                        quantityBtc: order.quantityBtc,
                        initialQuantityBtc: order.quantityBtc,
                        preserveInitialRisk:order.requestedRiskPct!==undefined,
                        leverage:order.leverage,
                        entryPrice: fillPrice,
                        stopPrice: order.stopPrice,
                        targetPrice: order.targetPrice,
                        openedAtMs: triggerTimeMs,
                        entryFeeUsd: feeUsd,
                        remainingEntryFeeUsd: feeUsd,
                        plannedRiskUsd: order.plannedRiskUsd,
                        timeframe: order.timeframe,
                        executionMode: order.executionMode ?? 'LIVE_PAPER',
                        sessionId: order.sessionId,
                        fillAssumption: fillAssumption ?? (targetMode === 'REPLAY' ? 'NEXT_BAR_OPEN' : undefined),
                        amtContext: order.amtContext,
                    },
                ],
                fills: [
                    ...r.activeEvaluation.fills,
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
                        timestampMs: triggerTimeMs,
                        executionMode: order.executionMode ?? 'LIVE_PAPER',
                        sessionId: order.sessionId,
                        fillAssumption: fillAssumption ?? (targetMode === 'REPLAY' ? 'NEXT_BAR_OPEN' : undefined),
                        eventKey: fillKey,
                    },
                ],
                processedEventKeys: recordEventKey(r.activeEvaluation.processedEventKeys, fillKey),
            },
        };
    };

    // Trade-sequence mode (REPLAY with aggTrades): exact chronological evaluation prevents dual-touch ambiguity
    if (params.tradeSequence && params.tradeSequence.length > 0) {
        const sortedSeq = [...params.tradeSequence].sort((a, b) => a.timestampMs - b.timestampMs);
        for (const step of sortedSeq) {
            if (curRoot.activeEvaluation.status !== 'ACTIVE') break;
            const eq = computeMarkEquityUsd(curRoot.activeEvaluation, step.price, targetMode);
            const floor = activeLossFloorUsd(curRoot.activeEvaluation);
            if (curRoot.activeEvaluation.openPositions.some(matchesPosition) && eq <= floor) {
                curRoot = applyBreachLiquidation(curRoot, step.price, step.timestampMs);
                break;
            }
            curRoot = {
                ...curRoot,
                activeEvaluation: maybeFinalizeTargetOrRollover(curRoot.activeEvaluation, step.price, step.timestampMs),
            };
            if (curRoot.activeEvaluation.status !== 'ACTIVE') break;

            // 1. Check exits on existing open positions BEFORE new fills on this trade step
            for (const pos of [...curRoot.activeEvaluation.openPositions]) {
                if (!matchesPosition(pos) || pos.openedAtMs >= step.timestampMs) continue;
                const hitStop =
                    pos.stopPrice !== null && (pos.side === 'LONG' ? step.price <= pos.stopPrice : step.price >= pos.stopPrice);
                if (hitStop && pos.stopPrice !== null) {
                    curRoot = closePositionInternal(curRoot, {
                        positionId: pos.id,
                        closeQtyBtc: pos.quantityBtc,
                        executionPrice: pos.stopPrice,
                        isStopOrLiquidation: true,
                        reason: 'STOP',
                        timestampMs: step.timestampMs,
                        orderId: 'sl-auto',
                        eventKey: `sl-${pos.id}`,
                        fillAssumption: 'TRADE_SEQUENCE',
                    });
                    continue;
                }
                const hitTarget =
                    pos.targetPrice !== null && (pos.side === 'LONG' ? step.price >= pos.targetPrice : step.price <= pos.targetPrice);
                if (hitTarget && pos.targetPrice !== null) {
                    curRoot = closePositionInternal(curRoot, {
                        positionId: pos.id,
                        closeQtyBtc: pos.quantityBtc,
                        executionPrice: pos.targetPrice,
                        isStopOrLiquidation: false,
                        reason: 'TARGET',
                        timestampMs: step.timestampMs,
                        orderId: 'tp-auto',
                        eventKey: `tp-${pos.id}`,
                        fillAssumption: 'TRADE_SEQUENCE',
                    });
                }
            }

            // 2. Trigger matching working orders strictly AFTER creation timestamp
            const nextRemaining: SimulatorOrder[] = [];
            for (const order of curRoot.activeEvaluation.workingOrders) {
                if (!matchesOrder(order) || step.timestampMs <= order.createdAtMs) {
                    nextRemaining.push(order);
                    continue;
                }
                const triggered =
                    order.orderType === 'MARKET'
                        ? true
                        : order.orderType === 'LIMIT'
                          ? order.side === 'LONG'
                              ? step.price <= order.limitOrStopPrice
                              : step.price >= order.limitOrStopPrice
                          : order.side === 'LONG'
                            ? step.price >= order.limitOrStopPrice
                            : step.price <= order.limitOrStopPrice;
                if (!triggered) {
                    nextRemaining.push(order);
                    continue;
                }
                curRoot = triggerWorkingOrder(curRoot, order, step.price, step.timestampMs, 'TRADE_SEQUENCE');
            }
            curRoot = {
                ...curRoot,
                activeEvaluation: {
                    ...curRoot.activeEvaluation,
                    workingOrders: nextRemaining,
                },
            };
        }

        if (curRoot.activeEvaluation.status === 'ACTIVE') {
            const latestEq = computeMarkEquityUsd(curRoot.activeEvaluation, params.price, targetMode);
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
        return curRoot;
    }

    // Bar-range evaluation (LIVE_PAPER or BAR_ONLY REPLAY): conservative Stop-First on dual-touch bars
    const rawLow = Math.min(params.price, params.lowPrice ?? params.price);
    const rawHigh = Math.max(params.price, params.highPrice ?? params.price);

    // 1. Touch breach check FIRST — never apply pre-entry bar high/low excursions to newly opened positions
    if (matchingPosCount > 0) {
        const rangeEligibleExists = curRoot.activeEvaluation.openPositions.some(
            (pos) =>
                matchesPosition(pos) &&
                pos.openedAtMs < params.timestampMs &&
                (params.barOpenTimeMs === undefined || params.barOpenTimeMs >= pos.openedAtMs),
        );
        const touchLow = rangeEligibleExists ? rawLow : params.price;
        const touchHigh = rangeEligibleExists ? rawHigh : params.price;
        const eqAtLow = computeMarkEquityUsd(curRoot.activeEvaluation, touchLow, targetMode);
        const eqAtHigh = computeMarkEquityUsd(curRoot.activeEvaluation, touchHigh, targetMode);
        const activeFloor = activeLossFloorUsd(curRoot.activeEvaluation);
        if (eqAtLow <= activeFloor || eqAtHigh <= activeFloor) {
            const breachPrice = eqAtLow <= eqAtHigh ? touchLow : touchHigh;
            return applyBreachLiquidation(curRoot, breachPrice, params.timestampMs);
        }
    }

    // 2. Check UTC day rollover cleanly
    curRoot = {
        ...curRoot,
        activeEvaluation: maybeFinalizeTargetOrRollover(curRoot.activeEvaluation, params.price, params.timestampMs),
    };
    if (curRoot.activeEvaluation.status !== 'ACTIVE') return curRoot;

    // 3. Trigger working orders matching mode (REPLAY queued orders wait strictly for timestampMs > createdAtMs)
    const remainingOrders: SimulatorOrder[] = [];
    for (const order of curRoot.activeEvaluation.workingOrders) {
        if (!matchesOrder(order)) {
            remainingOrders.push(order);
            continue;
        }
        if ((targetMode === 'REPLAY' || order.queuedUntilNextTick) && params.timestampMs <= order.createdAtMs) {
            remainingOrders.push(order);
            continue;
        }
        const canUseBarRangeForOrder =
            params.barOpenTimeMs === undefined || params.barOpenTimeMs >= order.createdAtMs;
        const effLow = canUseBarRangeForOrder ? rawLow : params.price;
        const effHigh = canUseBarRangeForOrder ? rawHigh : params.price;
        const triggered =
            order.orderType === 'MARKET'
                ? true
                : order.orderType === 'LIMIT'
                  ? order.side === 'LONG'
                      ? effLow <= order.limitOrStopPrice
                      : effHigh >= order.limitOrStopPrice
                  : order.side === 'LONG'
                    ? effHigh >= order.limitOrStopPrice
                    : effLow <= order.limitOrStopPrice;

        if (!triggered) {
            remainingOrders.push(order);
            continue;
        }
        const fillAssumption: SimulatorFillAssumption | undefined =
            targetMode === 'REPLAY'
                ? order.orderType === 'MARKET'
                    ? 'NEXT_BAR_OPEN'
                    : 'STOP_FIRST_CONSERVATIVE'
                : undefined;
        curRoot = triggerWorkingOrder(curRoot, order, params.price, params.timestampMs, fillAssumption);
    }

    curRoot = {
        ...curRoot,
        activeEvaluation: {
            ...curRoot.activeEvaluation,
            workingOrders: remainingOrders,
        },
    };

    // 4. Evaluate Stop-Loss / Take-Profit exits conservatively (only against newly eligible price events)
    for (const pos of [...curRoot.activeEvaluation.openPositions]) {
        if (!matchesPosition(pos) || pos.openedAtMs >= params.timestampMs) continue;
        const canUseBarRangeForPos =
            params.barOpenTimeMs === undefined || params.barOpenTimeMs >= pos.openedAtMs;
        const posLow = canUseBarRangeForPos ? rawLow : params.price;
        const posHigh = canUseBarRangeForPos ? rawHigh : params.price;
        const exitAssumption: SimulatorFillAssumption | undefined =
            targetMode === 'REPLAY' ? 'STOP_FIRST_CONSERVATIVE' : undefined;
        const hitStop =
            pos.stopPrice !== null && (pos.side === 'LONG' ? posLow <= pos.stopPrice : posHigh >= pos.stopPrice);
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
                fillAssumption: exitAssumption,
            });
            continue;
        }
        const hitTarget =
            pos.targetPrice !== null && (pos.side === 'LONG' ? posHigh >= pos.targetPrice : posLow <= pos.targetPrice);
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
                fillAssumption: exitAssumption,
            });
        }
    }

    // 5. Re-check equity breach and drawdown after fills/exits
    if (curRoot.activeEvaluation.status === 'ACTIVE') {
        const latestEq = computeMarkEquityUsd(curRoot.activeEvaluation, params.price, targetMode);
        if (curRoot.activeEvaluation.openPositions.some(matchesPosition) && latestEq <= activeLossFloorUsd(curRoot.activeEvaluation)) {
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

export function updateOpenPositionBrackets(
    root: PropSimulatorRootState,
    params: {
        positionId: string;
        stopPrice?: number | null;
        targetPrice?: number | null;
    },
): PropSimulatorRootState {
    if (root.activeEvaluation.status !== 'ACTIVE') return root;
    const idx = root.activeEvaluation.openPositions.findIndex((p) => p.id === params.positionId);
    if (idx < 0) return root;
    const pos = root.activeEvaluation.openPositions[idx];

    const nextStop =
        params.stopPrice === undefined
            ? pos.stopPrice
            : params.stopPrice === null
              ? null
              : Number.isFinite(params.stopPrice) && params.stopPrice > 0
                ? params.stopPrice
                : pos.stopPrice;

    const nextTarget =
        params.targetPrice === undefined
            ? pos.targetPrice
            : params.targetPrice === null
              ? null
              : Number.isFinite(params.targetPrice) && params.targetPrice > 0
                ? params.targetPrice
                : pos.targetPrice;

    const nextPlannedRiskUsd =
        nextStop !== null && Number.isFinite(nextStop)
            ? pos.preserveInitialRisk ? pos.plannedRiskUsd : roundCents(Math.abs(pos.entryPrice - nextStop) * pos.quantityBtc)
            : pos.plannedRiskUsd;

    if (
        nextStop === pos.stopPrice &&
        nextTarget === pos.targetPrice &&
        nextPlannedRiskUsd === pos.plannedRiskUsd
    ) {
        return root;
    }

    return {
        ...root,
        activeEvaluation: {
            ...root.activeEvaluation,
            openPositions: root.activeEvaluation.openPositions.map((p, i) =>
                i === idx
                    ? {
                          ...p,
                          stopPrice: nextStop,
                          targetPrice: nextTarget,
                          plannedRiskUsd: nextPlannedRiskUsd,
                      }
                    : p,
            ),
        },
    };
}

export function updateWorkingOrderLevels(
    root: PropSimulatorRootState,
    params: {
        orderId: string;
        limitOrStopPrice?: number;
        stopPrice?: number | null;
        targetPrice?: number | null;
    },
): PropSimulatorRootState {
    if (root.activeEvaluation.status !== 'ACTIVE') return root;
    const idx = root.activeEvaluation.workingOrders.findIndex((o) => o.id === params.orderId);
    if (idx < 0) return root;
    const ord = root.activeEvaluation.workingOrders[idx];

    const nextTrigger =
        params.limitOrStopPrice !== undefined &&
        Number.isFinite(params.limitOrStopPrice) &&
        params.limitOrStopPrice > 0
            ? params.limitOrStopPrice
            : ord.limitOrStopPrice;
    const nextStop =
        params.stopPrice === undefined
            ? ord.stopPrice
            : params.stopPrice === null
              ? null
              : Number.isFinite(params.stopPrice) && params.stopPrice > 0
                ? params.stopPrice
                : ord.stopPrice;
    const nextTarget =
        params.targetPrice === undefined
            ? ord.targetPrice
            : params.targetPrice === null
              ? null
              : Number.isFinite(params.targetPrice) && params.targetPrice > 0
                ? params.targetPrice
                : ord.targetPrice;

    const nextPlannedRiskUsd =
        nextStop !== null && Number.isFinite(nextStop)
            ? ord.requestedRiskPct === undefined ? roundCents(Math.abs(nextTrigger - nextStop) * ord.quantityBtc)
                : Math.ceil(100*estimateDraftEconomics(nextTrigger,nextStop,nextTarget,ord.side,ord.orderType,ord.quantityBtc).loss)/100
            : ord.plannedRiskUsd;

    if (
        nextTrigger === ord.limitOrStopPrice &&
        nextStop === ord.stopPrice &&
        nextTarget === ord.targetPrice &&
        nextPlannedRiskUsd === ord.plannedRiskUsd
    ) {
        return root;
    }

    return {
        ...root,
        activeEvaluation: {
            ...root.activeEvaluation,
            workingOrders: root.activeEvaluation.workingOrders.map((o, i) =>
                i === idx
                    ? {
                          ...o,
                          limitOrStopPrice: nextTrigger,
                          stopPrice: nextStop,
                          targetPrice: nextTarget,
                          plannedRiskUsd: nextPlannedRiskUsd,
                      }
                    : o,
            ),
        },
    };
}

export function clearAllSimulatorHistory(nowMs = Date.now()): PropSimulatorRootState {
    return createInitialPropSimulatorRoot(nowMs);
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
