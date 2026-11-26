// Pyodide Web Worker for custom Python strategy backtesting (UX21)
// Loads Pyodide lazily from jsDelivr CDN on first execution request (zero server/install cost).

let pyodideInstance = null;
let pyodideReadyPromise = null;

async function ensurePyodide() {
    if (pyodideInstance) return pyodideInstance;
    if (!pyodideReadyPromise) {
        pyodideReadyPromise = (async () => {
            importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.5/full/pyodide.js');
            // eslint-disable-next-line no-undef
            const py = await loadPyodide({
                indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/',
            });
            pyodideInstance = py;
            return py;
        })();
    }
    return pyodideReadyPromise;
}

const PYTHON_PREAMBLE = `
import math

class _StrategyRuntime:
    def __init__(self):
        self.orders = []
        self.logs = []
    def log(self, msg):
        self.logs.append(str(msg))
    def entry(self, id, side, i, stop=None, limit=None, tp1=None, comment=""):
        norm_side = "LONG" if str(side).upper() in ("LONG", "BUY", "1") else "SHORT"
        self.orders.append({
            "kind": "ENTRY",
            "id": str(id),
            "side": norm_side,
            "barIndex": int(i),
            "stopPrice": None if stop is None else float(stop),
            "targetPrice": None if limit is None else float(limit),
            "tp1Price": None if tp1 is None else float(tp1),
            "comment": str(comment),
        })
    def exit(self, id, i, from_entry="", stop=None, limit=None, comment=""):
        self.orders.append({
            "kind": "EXIT",
            "id": str(id),
            "fromEntry": str(from_entry),
            "barIndex": int(i),
            "stopPrice": None if stop is None else float(stop),
            "targetPrice": None if limit is None else float(limit),
            "comment": str(comment),
        })
    def close(self, id, i, comment=""):
        self.orders.append({
            "kind": "CLOSE",
            "id": str(id),
            "barIndex": int(i),
            "comment": str(comment),
        })

def _sma(vals, length, i):
    if i + 1 < length or length <= 0:
        return None
    s = 0.0
    for k in range(i - length + 1, i + 1):
        s += vals[k]
    return s / length

def _atr(highs, lows, closes, length, i):
    if i < 1 or length <= 0:
        return max(50.0, highs[i] - lows[i]) if i >= 0 else 100.0
    start = max(1, i - length + 1)
    tr_sum = 0.0
    cnt = 0
    for k in range(start, i + 1):
        tr = max(highs[k] - lows[k], abs(highs[k] - closes[k - 1]), abs(lows[k] - closes[k - 1]))
        tr_sum += tr
        cnt += 1
    return tr_sum / max(1, cnt)
`;

self.onmessage = async (event) => {
    const { requestId, script, bars, features } = event.data ?? {};
    try {
        const py = await ensurePyodide();
        py.globals.set('_JS_BARS', bars ?? []);
        py.globals.set('_JS_FEATURES', features ?? {});
        py.globals.set('_JS_USER_CODE', String(script ?? ''));

        const driverCode = `
${PYTHON_PREAMBLE}
import json
bars = _JS_BARS.to_py()
features = _JS_FEATURES.to_py()
opens = [float(b["open"]) for b in bars]
highs = [float(b["high"]) for b in bars]
lows = [float(b["low"]) for b in bars]
closes = [float(b["close"]) for b in bars]
volumes = [float(b.get("volume", 0.0)) for b in bars]
strategy = _StrategyRuntime()
ta = {"sma": _sma, "atr": _atr}
amt = features.get("amt", {})
gex = features.get("gex", {})
macro = features.get("macro", {})
flow = features.get("flow", {})

user_ns = {
    "bars": bars,
    "opens": opens,
    "highs": highs,
    "lows": lows,
    "closes": closes,
    "volumes": volumes,
    "strategy": strategy,
    "ta": ta,
    "amt": amt,
    "gex": gex,
    "macro": macro,
    "flow": flow,
    "math": math,
}
exec(_JS_USER_CODE, user_ns, user_ns)
if "run_strategy" in user_ns and callable(user_ns["run_strategy"]):
    user_ns["run_strategy"](bars, strategy, amt, gex, macro, flow)

json.dumps({"orders": strategy.orders, "logs": strategy.logs[:200]})
`;
        const serialized = await py.runPythonAsync(driverCode);
        const parsed = JSON.parse(String(serialized));
        self.postMessage({
            requestId,
            ok: true,
            orders: parsed.orders ?? [],
            logs: parsed.logs ?? [],
        });
    } catch (err) {
        self.postMessage({
            requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            orders: [],
            logs: [],
        });
    }
};
