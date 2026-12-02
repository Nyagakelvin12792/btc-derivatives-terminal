let sharedAudioCtx: AudioContext | null = null;

/**
 * Plays a short, soft dual-tone confirmation chime via Web Audio API.
 * Intended only after explicit user order submission when unmuted.
 */
export function playOrderConfirmationSound(): void {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!sharedAudioCtx) {
            sharedAudioCtx = new AudioCtx();
        }
        const ctx = sharedAudioCtx;
        if (ctx.state === 'suspended') {
            void ctx.resume();
        }
        const now = ctx.currentTime;
        const notes = [587.33, 880]; // D5 -> A5 subtle bell
        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.055);
            gain.gain.setValueAtTime(0.0001, now + idx * 0.055);
            gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.055 + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.14);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.055);
            osc.stop(now + idx * 0.055 + 0.15);
        });
    } catch {
        // Ignore browser audio policy restrictions or headless environments
    }
}
