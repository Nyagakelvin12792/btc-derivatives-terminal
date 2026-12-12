// No user data, API tokens, order records or raw option chains in the public archive.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
let recorded = 0;
for (const scope of ['ALL', '0D', '7D', '14D', '30D']) {
    try {
        const res = await fetch('https://beatcoin-terminal.vercel.app/api/deribit?strict=1&dte=' + scope, {
            signal: AbortSignal.timeout(18000),
        });
        if (!res.ok) throw Error('HTTP ' + res.status);
        const { dataMode, lab } = await res.json();
        if (
            dataMode !== 'LIVE' ||
            !Number.isSafeInteger(lab.asOf) ||
            Math.abs(Date.now() - lab.asOf) > 90000 ||
            !lab.terms.length ||
            !(lab.spot > 0)
        )
            throw Error('Unavailable');
        const stamp = new Date(lab.asOf).toISOString();
        const dir = 'archive/' + scope;
        mkdirSync(dir, { recursive: true });
        const file = dir + '/' + stamp.slice(0, 7) + '.jsonl';
        const last = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').trim().split('\n').at(-1)) : null;
        if (last && Math.floor(last.at / 3600000) >= Math.floor(lab.asOf / 3600000)) {
            recorded++;
            continue;
        }
        const { expiry, atm, move, forward } = lab.terms[0];
        const row = {
            at: lab.asOf,
            spot: lab.spot,
            put: lab.put.ranking,
            call: lab.call.ranking,
            expiry,
            atm,
            move,
            forward,
            interest: [],
        };
        appendFileSync(file, JSON.stringify(row) + '\n');
        recorded++;
        console.log(scope, stamp);
    } catch (e) {
        console.error(scope, e.message);
    }
}
if (!recorded) process.exitCode = 1;
