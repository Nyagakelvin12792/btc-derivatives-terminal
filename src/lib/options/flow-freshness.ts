export function validFlow(asOf: string, now: number, filtered: boolean) {
    const time = Date.parse(asOf);
    const epoch = (t: number) => Math.floor((t - 8 * 3600000) / 86400000);
    return (
        Number.isFinite(time) && time <= now + 15000 && now - time <= 90000 && (!filtered || epoch(time) === epoch(now))
    );
}
