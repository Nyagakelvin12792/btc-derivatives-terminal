import type { VolumeProfileBarInput as Bar } from './volume-profile';

export const sessions = {
    'New York': ['America/New_York', 570, 960],
    London: ['Europe/London', 480, 990],
    Tokyo: ['Asia/Tokyo', 540, 900],
    UTC: ['UTC', 0, 1440],
} as const;

// BTC trades every day. These are local clock windows, including weekends.
export function auctionWindow(bars: readonly Bar[], name: keyof typeof sessions, seconds: number) {
    if (!bars.length || seconds <= 0 || 900 % seconds) return null;
    const [timeZone, start, end] = sessions[name];
    const clock = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    });
    const parts = (t: number) => clock.format(t * 1000).split(', ');
    const last = bars[bars.length - 1];
    const [day] = parts(last.time);
    const window: { bar: Bar; offset: number }[] = [];
    for (let i = bars.length - 1; i >= 0; i--) {
        const bar = bars[i];
        const [date, time] = parts(bar.time);
        if (date !== day) break;
        const [h, m] = time.split(':').map(Number);
        const minutes = h * 60 + m;
        if (minutes >= end) continue;
        if (minutes < start) break;
        window.push({ bar, offset: (minutes - start) * 60 });
    }
    window.reverse();
    if (!window.length || window.some(({ offset }, i) => offset !== i * seconds)) return null;
    function range(duration: number) {
        const rows = window.slice(0, duration / seconds);
        if (rows.length * seconds < duration || rows.at(-1)!.bar.time + seconds > last.time) return null;
        return { high: Math.max(...rows.map((x) => x.bar.high)), low: Math.min(...rows.map((x) => x.bar.low)) };
    }
    const opening = range(900),
        balance = range(3600);
    const price = window.at(-1)!.bar.close;
    const state = !balance
        ? 'Building balance'
        : price > balance.high
          ? 'Above balance'
          : price < balance.low
            ? 'Below balance'
            : 'Inside balance';
    return { start: window[0].bar.time, end: window.at(-1)!.bar.time, opening, balance, state };
}
