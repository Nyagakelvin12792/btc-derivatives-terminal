import type { RankSample } from './wall-motion';
import { trainResearch } from './wall-research';
import type { BinanceMarketBar, MarketVenue } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { observeRanks, advance, emptyBook, freeze, train, type Book, type Fit, type Wall } from './wall-validation';
import { minute } from './wall-confluence';

const day = 86400000;
type Ledger = Book & { fit?: Fit; trained?: number };
type Tick = {
    rawRanks?:RankSample;
    at: number;
    end: number;
    chainAt: number;
    rows: Wall[];
    bars: readonly BinanceMarketBar[];
    trades: readonly ClassifiedTradeV1[];
    venue: MarketVenue;
};

async function open() {
    return new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('beatcoin-walls-v1', 1);
        req.onupgradeneeded = () => {
            req.result.createObjectStore('books');
            req.result.createObjectStore('minutes');
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(Error('Storage blocked'));
        req.onsuccess = () => resolve(req.result);
    });
}

// Serial read-modify-write keeps the forecasts, outcomes and minute source
// together, including when two tabs collect the same scope.
export async function journal(key: string, tick?: Tick) {
    if (
        tick &&
        tick.rows.some(
            (r) =>
                !r.signals ||
                r.expiry <= tick.at ||
                r.expiry > tick.chainAt + day ||
                [r.pair.call.level, r.pair.put.level].some((l) => l && l.contracts !== String(r.expiry)),
        )
    )
        throw Error('Expected 0DTE walls');
    const db = await open();
    try {
        return await new Promise<Ledger>((resolve, reject) => {
            const tx = db.transaction(['books', 'minutes'], tick ? 'readwrite' : 'readonly');
            const books = tx.objectStore('books'),
                minutes = tx.objectStore('minutes');
            let book: Ledger;
            const req = books.get(key);
            req.onsuccess = () => {
                book = req.result ?? emptyBook();
                if (!tick || tick.at < book.last || tick.end < book.last) return;
                const { at, end, chainAt, rows, bars, trades, venue } = tick;
                const today = Math.floor(at / day);
                if (book.trained !== today) {
                    book.fit = train(book.events, at);
                    book.research = trainResearch(book.events, at);
                    book.trained = today;
                }
                observeRanks(book,rows,tick.rawRanks);
                const forecasts = freeze(rows, at, chainAt, book.fit ?? null, book.research);
                advance(book, bars, end, forecasts, at, trades, venue, rows);
                books.put(book, key);
                if (rows.length) {
                    minutes.put({ at, chainAt, rows, rawRanks:tick.rawRanks, bar: bars.find((b) => b.closeTime === end - 1) }, [key, end]);
                    minutes.delete(IDBKeyRange.bound([key, 0], [key, end - 1440 * minute]));
                }
            };
            tx.oncomplete = () => resolve(book);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}
