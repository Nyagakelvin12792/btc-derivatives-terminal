import { appendObservation, observe, type Lab, type Observation } from './options-lab';
import { compact, explain } from './wall-history';

type RecordSet = { rows: Observation[]; last: Lab; hours: Observation[] };
let db: Promise<IDBDatabase> | undefined;
function open() {
    return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('btc-wall-observations-v2', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('history');
        req.onerror = () => {
            db = undefined;
            reject(req.error);
        };
        req.onsuccess = () => resolve(req.result);
    }));
}
// One transaction per scope. A second tab reads the first tab's committed state.
export async function capture(key: string, lab: Lab) {
    const database = await open();
    return new Promise<RecordSet>((resolve, reject) => {
        const tx = database.transaction('history', 'readwrite');
        const store = tx.objectStore('history');
        const req = store.get(key);
        let result: RecordSet;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        req.onsuccess = () => {
            const saved = req.result as RecordSet | undefined;
            let prior = saved?.rows ?? [];
            if (!saved)
                try {
                    const legacy = JSON.parse(localStorage.getItem(key) ?? '[]');
                    if (
                        Array.isArray(legacy) &&
                        legacy.every((x) => x && Number.isFinite(x.at) && Array.isArray(x.interest))
                    )
                        prior = legacy;
                } catch {
                    /* Local storage blocked */
                }
            const next: Observation = observe(lab, lab.terms[0].expiry);
            const rows = appendObservation(prior, next);
            if (rows === prior && saved) {
                result = saved;
                return;
            }
            if (saved && rows !== prior)
                next.evidence = { put: explain(saved.last, lab, 'put'), call: explain(saved.last, lab, 'call') };
            const hours = saved?.hours ?? [];
            if (Math.floor((hours.at(-1)?.at ?? 0) / 3600000) < Math.floor(next.at / 3600000))
                hours.push(compact(next));
            result = { rows, last: lab, hours: hours.slice(-8784) };
            store.put(result, key);
        };
    });
}
