import {
    computeCausalFeatureSeries,
    simulateOrdersWithLedger,
    type InstitutionalBacktestReportV1,
    type OhlcvBacktestBar,
    type SimulatedOrderIntent,
} from './backtest-runner';

export const AMT_GEX_SVAF_PINE_TEMPLATE = `//@version=5
strategy("AMT-GEX-SVAF Unified v1", overlay=true)
atrLen = input.int(14, title="ATR Length")
rrMultiple = input.float(2.0, title="Target R:R")

atrVal = ta.atr(atrLen)
emaFast = ta.ema(close, 12)
emaSlow = ta.ema(close, 34)

// Mode A (+GEX): Mean-revert Value Area & Put/Call IV Walls
modeALong = gex.is_positive and macro.layer0_ok and low <= amt.val and close > amt.val and flow.cvd_slope >= 0
modeAShort = gex.is_positive and macro.layer0_ok and high >= amt.vah and close < amt.vah and flow.cvd_slope <= 0

// Mode B (-GEX): Trade Gamma-Flip & IB breakouts with institutional alignment
modeBLong = (not gex.is_positive) and macro.layer0_ok and ta.crossover(close, amt.vah) and close > emaSlow
modeBShort = (not gex.is_positive) and macro.layer0_ok and ta.crossunder(close, amt.val) and close < emaSlow

longCond = modeALong or modeBLong
shortCond = modeAShort or modeBShort

if longCond
    strategy.entry("L1", strategy.long, stop=close - atrVal * 1.2, limit=close + atrVal * rrMultiple * 1.2)
if shortCond
    strategy.entry("S1", strategy.short, stop=close + atrVal * 1.2, limit=close - atrVal * rrMultiple * 1.2)
`;

export const AMT_GEX_SVAF_PYTHON_TEMPLATE = `# AMT-GEX-SVAF Unified v1 (Python Quantitative Strategy)
# Causal execution: signals on bar[i] execute on bar[i+1].open via PaperAccountLedger

def run_strategy(bars, strategy, amt, gex, macro, flow):
    n = len(bars)
    for i in range(25, n - 1):
        b = bars[i]
        c = closes[i]
        atr = ta["atr"](highs, lows, closes, 14, i)
        poc = amt["poc"][i]
        vah = amt["vah"][i]
        val = amt["val"][i]
        pos_gex = gex["is_positive"][i]
        l0_ok = macro["layer0_ok"][i]
        if not l0_ok:
            continue

        # Mode A: Positive Gamma Mean Reversion inside IV Walls & Value Area
        if pos_gex:
            if b["low"] <= val and c > val and flow["cvd_slope"][i] >= 0:
                strategy.entry("MODE_A_L", "LONG", i, stop=c - atr * 1.25, tp1=max(c + atr, poc), limit=vah)
            elif b["high"] >= vah and c < vah and flow["cvd_slope"][i] <= 0:
                strategy.entry("MODE_A_S", "SHORT", i, stop=c + atr * 1.25, tp1=min(c - atr, poc), limit=val)
        # Mode B: Negative Gamma Breakout above VAH / below VAL
        else:
            if closes[i - 1] <= vah and c > vah and flow["cb_premium_bps"][i] > 0:
                strategy.entry("MODE_B_L", "LONG", i, stop=c - atr * 1.4, tp1=c + atr * 1.5, limit=c + atr * 2.8)
            elif closes[i - 1] >= val and c < val:
                strategy.entry("MODE_B_S", "SHORT", i, stop=c + atr * 1.4, tp1=c - atr * 1.5, limit=c - atr * 2.8)
`;

type TokenType = 'IDENT' | 'NUMBER' | 'STRING' | 'OP' | 'LPAREN' | 'RPAREN' | 'LBRACK' | 'RBRACK' | 'COMMA' | 'QUESTION' | 'COLON' | 'DOT' | 'EOF';

interface Token {
    type: TokenType;
    value: string;
}

function tokenizeExpr(input: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < input.length) {
        const ch = input[i];
        if (ch === ' ' || ch === '\t') {
            i++;
            continue;
        }
        if (ch === '"' || ch === "'") {
            const quote = ch;
            i++;
            let str = '';
            while (i < input.length && input[i] !== quote) {
                str += input[i++];
            }
            i++;
            tokens.push({ type: 'STRING', value: str });
            continue;
        }
        if (/[0-9]/.test(ch)) {
            let num = '';
            while (i < input.length && /[0-9.]/.test(input[i])) num += input[i++];
            tokens.push({ type: 'NUMBER', value: num });
            continue;
        }
        if (/[A-Za-z_]/.test(ch)) {
            let id = '';
            while (i < input.length && /[A-Za-z0-9_.]/.test(input[i])) id += input[i++];
            tokens.push({ type: 'IDENT', value: id });
            continue;
        }
        const two = input.slice(i, i + 2);
        if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
            tokens.push({ type: 'OP', value: two });
            i += 2;
            continue;
        }
        if ('+-*/><='.includes(ch)) {
            tokens.push({ type: 'OP', value: ch });
            i++;
            continue;
        }
        if (ch === '(') { tokens.push({ type: 'LPAREN', value: ch }); i++; continue; }
        if (ch === ')') { tokens.push({ type: 'RPAREN', value: ch }); i++; continue; }
        if (ch === '[') { tokens.push({ type: 'LBRACK', value: ch }); i++; continue; }
        if (ch === ']') { tokens.push({ type: 'RBRACK', value: ch }); i++; continue; }
        if (ch === ',') { tokens.push({ type: 'COMMA', value: ch }); i++; continue; }
        if (ch === '?') { tokens.push({ type: 'QUESTION', value: ch }); i++; continue; }
        if (ch === ':') { tokens.push({ type: 'COLON', value: ch }); i++; continue; }
        i++;
    }
    tokens.push({ type: 'EOF', value: '' });
    return tokens;
}

type AstNode =
    | { kind: 'num'; value: number }
    | { kind: 'str'; value: string }
    | { kind: 'bool'; value: boolean }
    | { kind: 'var'; name: string }
    | { kind: 'subscript'; base: AstNode; offset: AstNode }
    | { kind: 'unary'; op: string; arg: AstNode }
    | { kind: 'binary'; op: string; left: AstNode; right: AstNode }
    | { kind: 'ternary'; cond: AstNode; whenTrue: AstNode; whenFalse: AstNode }
    | { kind: 'call'; name: string; args: AstNode[]; kwargs: Record<string, AstNode> };

function parseExpression(expr: string): AstNode {
    const tokens = tokenizeExpr(expr);
    let pos = 0;
    const peek = () => tokens[pos] ?? { type: 'EOF', value: '' };
    const next = () => tokens[pos++] ?? { type: 'EOF', value: '' };

    function parseTernary(): AstNode {
        const cond = parseOr();
        if (peek().type === 'QUESTION') {
            next();
            const whenTrue = parseTernary();
            if (peek().type === 'COLON') next();
            const whenFalse = parseTernary();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return cond;
    }

    function parseOr(): AstNode {
        let left = parseAnd();
        while (peek().type === 'IDENT' && peek().value === 'or') {
            next();
            left = { kind: 'binary', op: 'or', left, right: parseAnd() };
        }
        return left;
    }

    function parseAnd(): AstNode {
        let left = parseComparison();
        while (peek().type === 'IDENT' && peek().value === 'and') {
            next();
            left = { kind: 'binary', op: 'and', left, right: parseComparison() };
        }
        return left;
    }

    function parseComparison(): AstNode {
        let left = parseAddSub();
        while (peek().type === 'OP' && ['>', '<', '>=', '<=', '==', '!='].includes(peek().value)) {
            const op = next().value;
            left = { kind: 'binary', op, left, right: parseAddSub() };
        }
        return left;
    }

    function parseAddSub(): AstNode {
        let left = parseMulDiv();
        while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
            const op = next().value;
            left = { kind: 'binary', op, left, right: parseMulDiv() };
        }
        return left;
    }

    function parseMulDiv(): AstNode {
        let left = parseUnary();
        while (peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
            const op = next().value;
            left = { kind: 'binary', op, left, right: parseUnary() };
        }
        return left;
    }

    function parseUnary(): AstNode {
        if (peek().type === 'OP' && (peek().value === '-' || peek().value === '+')) {
            const op = next().value;
            return { kind: 'unary', op, arg: parseUnary() };
        }
        if (peek().type === 'IDENT' && peek().value === 'not') {
            next();
            return { kind: 'unary', op: 'not', arg: parseUnary() };
        }
        return parsePrimary();
    }

    function parsePrimary(): AstNode {
        const tok = peek();
        if (tok.type === 'NUMBER') {
            next();
            return { kind: 'num', value: Number(tok.value) };
        }
        if (tok.type === 'STRING') {
            next();
            return { kind: 'str', value: tok.value };
        }
        if (tok.type === 'LPAREN') {
            next();
            const inner = parseTernary();
            if (peek().type === 'RPAREN') next();
            return maybeSubscript(inner);
        }
        if (tok.type === 'IDENT') {
            next();
            if (tok.value === 'true') return { kind: 'bool', value: true };
            if (tok.value === 'false') return { kind: 'bool', value: false };
            if (tok.value === 'strategy.long') return { kind: 'str', value: 'LONG' };
            if (tok.value === 'strategy.short') return { kind: 'str', value: 'SHORT' };

            if (peek().type === 'LPAREN') {
                next();
                const args: AstNode[] = [];
                const kwargs: Record<string, AstNode> = {};
                while (peek().type !== 'RPAREN' && peek().type !== 'EOF') {
                    if (
                        peek().type === 'IDENT' &&
                        tokens[pos + 1]?.type === 'OP' &&
                        tokens[pos + 1].value === '='
                    ) {
                        const kwName = next().value;
                        next(); // '='
                        kwargs[kwName] = parseTernary();
                    } else {
                        args.push(parseTernary());
                    }
                    if (peek().type === 'COMMA') next();
                    else break;
                }
                if (peek().type === 'RPAREN') next();
                return maybeSubscript({ kind: 'call', name: tok.value, args, kwargs });
            }
            return maybeSubscript({ kind: 'var', name: tok.value });
        }
        next();
        return { kind: 'num', value: 0 };
    }

    function maybeSubscript(base: AstNode): AstNode {
        if (peek().type === 'LBRACK') {
            next();
            const offset = parseTernary();
            if (peek().type === 'RBRACK') next();
            return { kind: 'subscript', base, offset };
        }
        return base;
    }

    return parseTernary();
}

function asNumber(v: unknown): number {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return 0;
}

function asBool(v: unknown): boolean {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && Number.isFinite(v);
    if (typeof v === 'string') return v.length > 0;
    return false;
}

/**
 * Safe zero-eval Pine Script v5 backtesting engine integrated with Beatcoin GEX/AMT/Macro/Flow data.
 */
export function runPineStrategyBacktest(params: {
    script: string;
    bars: readonly OhlcvBacktestBar[];
    startingCapitalUsdt?: number;
    riskPerTradeFraction?: number;
}): InstitutionalBacktestReportV1 {
    const bars = params.bars;
    const n = bars.length;
    const features = computeCausalFeatureSeries(bars);

    let strategyTitle = 'Custom Pine Strategy';
    const rawLines = params.script.replace(/\r\n/g, '\n').split('\n');

    interface ParsedStmt {
        indent: number;
        text: string;
    }
    const statements: ParsedStmt[] = [];
    for (const raw of rawLines) {
        const commentIdx = raw.indexOf('//');
        const cleaned = (commentIdx >= 0 ? raw.slice(0, commentIdx) : raw).trimEnd();
        if (!cleaned.trim()) continue;
        const indent = cleaned.length - cleaned.trimStart().length;
        statements.push({ indent, text: cleaned.trim() });
    }

    // Store per-variable history across bars so series[n] works on user variables
    const userSeries = new Map<string, Array<number | boolean | string>>();
    const taMemo = new Map<string, number[]>();

    const getBuiltin = (name: string, barIdx: number): number | boolean | string => {
        if (barIdx < 0 || barIdx >= n) return 0;
        const b = bars[barIdx];
        switch (name) {
            case 'open': return b.open;
            case 'high': return b.high;
            case 'low': return b.low;
            case 'close': return b.close;
            case 'volume': return b.volume;
            case 'hl2': return (b.high + b.low) / 2;
            case 'hlc3': return (b.high + b.low + b.close) / 3;
            case 'bar_index': return barIdx;
            case 'gex.net': return features.gexNet[barIdx];
            case 'gex.call_wall': return features.callWall[barIdx];
            case 'gex.put_wall': return features.putWall[barIdx];
            case 'gex.gamma_flip': return features.gammaFlip[barIdx];
            case 'gex.iv_call_wall': return features.ivCallWall[barIdx];
            case 'gex.iv_put_wall': return features.ivPutWall[barIdx];
            case 'gex.is_positive': return features.isPositiveGex[barIdx];
            case 'amt.poc': return features.vpPoc[barIdx];
            case 'amt.vah': return features.vpVah[barIdx];
            case 'amt.val': return features.vpVal[barIdx];
            case 'amt.tpo_poc': return features.vpPoc[barIdx];
            case 'amt.ib_high': return features.ibHigh[barIdx];
            case 'amt.ib_low': return features.ibLow[barIdx];
            case 'amt.avwap': return features.avwapSession[barIdx];
            case 'amt.avwap_upper1': return features.avwapStd1Up[barIdx];
            case 'amt.avwap_lower1': return features.avwapStd1Down[barIdx];
            case 'macro.svaf_score': return features.svafScore[barIdx];
            case 'macro.layer0_ok': return features.layer0Ok[barIdx];
            case 'flow.cvd_slope':
                return features.cvdSlope[barIdx] === 'RISING' ? 1 : features.cvdSlope[barIdx] === 'FALLING' ? -1 : 0;
            case 'flow.cb_premium_bps': return features.coinbasePremiumBps[barIdx];
            default: {
                const s = userSeries.get(name);
                return s ? (s[barIdx] ?? 0) : 0;
            }
        }
    };

    const evalSeriesNode = (node: AstNode, barIdx: number): number | boolean | string => {
        switch (node.kind) {
            case 'num': return node.value;
            case 'str': return node.value;
            case 'bool': return node.value;
            case 'var': return getBuiltin(node.name, barIdx);
            case 'subscript': {
                const off = Math.max(0, Math.floor(asNumber(evalSeriesNode(node.offset, barIdx))));
                return evalSeriesNode(node.base, barIdx - off);
            }
            case 'unary': {
                const v = evalSeriesNode(node.arg, barIdx);
                if (node.op === '-') return -asNumber(v);
                if (node.op === '+') return asNumber(v);
                if (node.op === 'not') return !asBool(v);
                return v;
            }
            case 'binary': {
                if (node.op === 'and') return asBool(evalSeriesNode(node.left, barIdx)) && asBool(evalSeriesNode(node.right, barIdx));
                if (node.op === 'or') return asBool(evalSeriesNode(node.left, barIdx)) || asBool(evalSeriesNode(node.right, barIdx));
                const l = asNumber(evalSeriesNode(node.left, barIdx));
                const r = asNumber(evalSeriesNode(node.right, barIdx));
                switch (node.op) {
                    case '+': return l + r;
                    case '-': return l - r;
                    case '*': return l * r;
                    case '/': return r === 0 ? 0 : l / r;
                    case '>': return l > r;
                    case '<': return l < r;
                    case '>=': return l >= r;
                    case '<=': return l <= r;
                    case '==': return Math.abs(l - r) < 1e-9;
                    case '!=': return Math.abs(l - r) >= 1e-9;
                }
                return 0;
            }
            case 'ternary':
                return asBool(evalSeriesNode(node.cond, barIdx))
                    ? evalSeriesNode(node.whenTrue, barIdx)
                    : evalSeriesNode(node.whenFalse, barIdx);
            case 'call': {
                const name = node.name;
                if (name.startsWith('input.')) {
                    const def = node.args[0] ?? node.kwargs.defval;
                    return def ? evalSeriesNode(def, barIdx) : 0;
                }
                if (name === 'math.abs') return Math.abs(asNumber(evalSeriesNode(node.args[0], barIdx)));
                if (name === 'math.max') return Math.max(asNumber(evalSeriesNode(node.args[0], barIdx)), asNumber(evalSeriesNode(node.args[1], barIdx)));
                if (name === 'math.min') return Math.min(asNumber(evalSeriesNode(node.args[0], barIdx)), asNumber(evalSeriesNode(node.args[1], barIdx)));
                if (name === 'ta.atr') {
                    const len = Math.max(1, Math.round(asNumber(node.args[0] ? evalSeriesNode(node.args[0], barIdx) : 14)));
                    if (len === 14) return features.atr14[barIdx] ?? 100;
                    const key = `atr:${len}`;
                    let arr = taMemo.get(key);
                    if (!arr) {
                        arr = new Array(n).fill(100);
                        let w = 0;
                        for (let k = 0; k < n; k++) {
                            const tr = k === 0 ? bars[k].high - bars[k].low : Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close));
                            w = k === 0 ? tr : k < len ? (w * k + tr) / (k + 1) : (w * (len - 1) + tr) / len;
                            arr[k] = w;
                        }
                        taMemo.set(key, arr);
                    }
                    return arr[barIdx] ?? 100;
                }
                if (name === 'ta.vwap') return features.avwapSession[barIdx] ?? bars[barIdx].close;
                if (name === 'ta.sma') {
                    const srcNode = node.args[0];
                    const len = Math.max(1, Math.round(asNumber(evalSeriesNode(node.args[1], barIdx))));
                    let sum = 0;
                    let cnt = 0;
                    for (let k = Math.max(0, barIdx - len + 1); k <= barIdx; k++) {
                        sum += asNumber(evalSeriesNode(srcNode, k));
                        cnt++;
                    }
                    return cnt > 0 ? sum / cnt : 0;
                }
                if (name === 'ta.ema') {
                    const srcNode = node.args[0];
                    const len = Math.max(1, Math.round(asNumber(evalSeriesNode(node.args[1], barIdx))));
                    const alpha = 2 / (len + 1);
                    const key = `ema:${JSON.stringify(srcNode)}:${len}`;
                    let arr = taMemo.get(key);
                    if (!arr) {
                        arr = new Array(n).fill(0);
                        for (let k = 0; k < n; k++) {
                            const v = asNumber(evalSeriesNode(srcNode, k));
                            arr[k] = k === 0 ? v : alpha * v + (1 - alpha) * arr[k - 1];
                        }
                        taMemo.set(key, arr);
                    }
                    return arr[barIdx] ?? 0;
                }
                if (name === 'ta.rsi') {
                    const srcNode = node.args[0];
                    const len = Math.max(2, Math.round(asNumber(evalSeriesNode(node.args[1], barIdx))));
                    const key = `rsi:${JSON.stringify(srcNode)}:${len}`;
                    let arr = taMemo.get(key);
                    if (!arr) {
                        arr = new Array(n).fill(50);
                        let avgGain = 0;
                        let avgLoss = 0;
                        for (let k = 1; k < n; k++) {
                            const chg = asNumber(evalSeriesNode(srcNode, k)) - asNumber(evalSeriesNode(srcNode, k - 1));
                            const gain = Math.max(0, chg);
                            const loss = Math.max(0, -chg);
                            if (k <= len) {
                                avgGain += gain / len;
                                avgLoss += loss / len;
                            } else {
                                avgGain = (avgGain * (len - 1) + gain) / len;
                                avgLoss = (avgLoss * (len - 1) + loss) / len;
                            }
                            const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
                            arr[k] = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
                        }
                        taMemo.set(key, arr);
                    }
                    return arr[barIdx] ?? 50;
                }
                if (name === 'ta.highest') {
                    const srcNode = node.args[0];
                    const len = Math.max(1, Math.round(asNumber(evalSeriesNode(node.args[1], barIdx))));
                    let best = Number.NEGATIVE_INFINITY;
                    for (let k = Math.max(0, barIdx - len + 1); k <= barIdx; k++) {
                        best = Math.max(best, asNumber(evalSeriesNode(srcNode, k)));
                    }
                    return Number.isFinite(best) ? best : 0;
                }
                if (name === 'ta.lowest') {
                    const srcNode = node.args[0];
                    const len = Math.max(1, Math.round(asNumber(evalSeriesNode(node.args[1], barIdx))));
                    let best = Number.POSITIVE_INFINITY;
                    for (let k = Math.max(0, barIdx - len + 1); k <= barIdx; k++) {
                        best = Math.min(best, asNumber(evalSeriesNode(srcNode, k)));
                    }
                    return Number.isFinite(best) ? best : 0;
                }
                if (name === 'ta.crossover') {
                    if (barIdx < 1) return false;
                    const aNow = asNumber(evalSeriesNode(node.args[0], barIdx));
                    const bNow = asNumber(evalSeriesNode(node.args[1], barIdx));
                    const aPrev = asNumber(evalSeriesNode(node.args[0], barIdx - 1));
                    const bPrev = asNumber(evalSeriesNode(node.args[1], barIdx - 1));
                    return aPrev <= bPrev && aNow > bNow;
                }
                if (name === 'ta.crossunder') {
                    if (barIdx < 1) return false;
                    const aNow = asNumber(evalSeriesNode(node.args[0], barIdx));
                    const bNow = asNumber(evalSeriesNode(node.args[1], barIdx));
                    const aPrev = asNumber(evalSeriesNode(node.args[0], barIdx - 1));
                    const bPrev = asNumber(evalSeriesNode(node.args[1], barIdx - 1));
                    return aPrev >= bPrev && aNow < bNow;
                }
                return 0;
            }
        }
    };

    const intents: SimulatedOrderIntent[] = [];
    const compiledActions: Array<{
        condExpr: AstNode | null;
        actionCall: AstNode;
    }> = [];

    // Pass 1: Extract strategy metadata, evaluate assignments sequentially per bar, collect actions
    const assignments: Array<{ varName: string; ast: AstNode }> = [];
    for (let sIdx = 0; sIdx < statements.length; sIdx++) {
        const st = statements[sIdx];
        if (st.text.startsWith('strategy(')) {
            const ast = parseExpression(st.text);
            if (ast.kind === 'call' && ast.args[0]?.kind === 'str') {
                strategyTitle = ast.args[0].value;
            } else if (ast.kind === 'call' && ast.kwargs.title?.kind === 'str') {
                strategyTitle = ast.kwargs.title.value;
            }
            continue;
        }
        if (st.text.startsWith('indicator(')) continue;

        if (st.text.startsWith('if ')) {
            const condAst = parseExpression(st.text.slice(3).trim());
            let j = sIdx + 1;
            while (j < statements.length && statements[j].indent > st.indent) {
                const sub = statements[j];
                if (sub.text.startsWith('strategy.')) {
                    compiledActions.push({ condExpr: condAst, actionCall: parseExpression(sub.text) });
                }
                j++;
            }
            sIdx = j - 1;
            continue;
        }

        if (st.text.startsWith('strategy.entry') || st.text.startsWith('strategy.exit') || st.text.startsWith('strategy.close')) {
            compiledActions.push({ condExpr: null, actionCall: parseExpression(st.text) });
            continue;
        }

        const eqMatch = /^(?:var\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.+)$/.exec(st.text);
        if (eqMatch && !st.text.includes('==')) {
            const varName = eqMatch[1];
            const ast = parseExpression(eqMatch[2].trim());
            assignments.push({ varName, ast });
            if (!userSeries.has(varName)) userSeries.set(varName, new Array(n).fill(0));
        }
    }

    // Evaluate bar-by-bar so series[1] references work deterministically without lookahead
    for (let i = 0; i < n; i++) {
        for (const a of assignments) {
            const val = evalSeriesNode(a.ast, i);
            userSeries.get(a.varName)![i] = val;
        }
        if (i < 15 || i === n - 1) continue;

        for (const act of compiledActions) {
            if (act.actionCall.kind !== 'call') continue;
            const call = act.actionCall;
            const whenArg = call.kwargs.when ? asBool(evalSeriesNode(call.kwargs.when, i)) : true;
            const ifPass = act.condExpr ? asBool(evalSeriesNode(act.condExpr, i)) : true;
            if (!ifPass || !whenArg) continue;

            if (call.name === 'strategy.entry') {
                const dirVal = String(evalSeriesNode(call.kwargs.direction ?? call.args[1] ?? { kind: 'str', value: 'LONG' }, i)).toUpperCase();
                const side: 'LONG' | 'SHORT' = dirVal.includes('SHORT') ? 'SHORT' : 'LONG';
                const stopPrice = call.kwargs.stop ? asNumber(evalSeriesNode(call.kwargs.stop, i)) : null;
                const targetPrice = call.kwargs.limit ? asNumber(evalSeriesNode(call.kwargs.limit, i)) : null;
                intents.push({
                    kind: 'ENTRY',
                    barIndex: i,
                    side,
                    stopPrice,
                    targetPrice,
                    strategyId: strategyTitle,
                    regimeTag: 'PINE_SCRIPT',
                });
            } else if (call.name === 'strategy.close') {
                intents.push({ kind: 'CLOSE', barIndex: i, comment: 'Pine strategy.close' });
            } else if (call.name === 'strategy.exit') {
                const stopPrice = call.kwargs.stop ? asNumber(evalSeriesNode(call.kwargs.stop, i)) : null;
                const targetPrice = call.kwargs.limit ? asNumber(evalSeriesNode(call.kwargs.limit, i)) : null;
                if (stopPrice !== null || targetPrice !== null) {
                    // Attach updated SL/TP on last entry emitted for same bar
                    const last = intents.at(-1);
                    if (last && last.barIndex === i && last.kind === 'ENTRY') {
                        if (stopPrice !== null) last.stopPrice = stopPrice;
                        if (targetPrice !== null) last.targetPrice = targetPrice;
                    }
                }
            }
        }
    }

    return simulateOrdersWithLedger({
        strategyName: strategyTitle,
        language: 'PINE',
        bars,
        intents,
        startingCapitalUsdt: params.startingCapitalUsdt,
        riskPerTradeFraction: params.riskPerTradeFraction,
    });
}
