/**
 * Vibration and sound for animation moments. Vibration only exists on Android (`navigator.vibrate`;
 * iOS Safari has none, so nothing happens there). Sounds are short synthesized tones (Web Audio),
 * off by default; the AudioContext is only created once a sound plays.
 */
import type { Moment } from '../../core/anim/moments';
import type { SeatId } from '../../core/game/types';

export function vibrate(pattern: readonly number[]): boolean {
  const nav = navigator as Navigator & { vibrate?: (pattern: number[]) => boolean };
  if (typeof nav.vibrate !== 'function') return false;
  try {
    return nav.vibrate([...pattern]);
  } catch {
    return false;
  }
}

export type SoundKind =
  'damage' | 'heal' | 'hit' | 'defeat' | 'revive' | 'turn' | 'token' | 'victory' | 'heartbeat';

/** [frequency Hz, start s, length s, wave, gain] */
type Note = [number, number, number, OscillatorType, number];

const SOUNDS: Record<SoundKind, Note[]> = {
  damage: [[140, 0, 0.09, 'square', 0.08]],
  heal: [
    [660, 0, 0.1, 'sine', 0.08],
    [880, 0.08, 0.14, 'sine', 0.07],
  ],
  hit: [
    [90, 0, 0.14, 'sawtooth', 0.1],
    [220, 0.02, 0.08, 'square', 0.05],
  ],
  defeat: [
    [330, 0, 0.25, 'sawtooth', 0.07],
    [220, 0.22, 0.3, 'sawtooth', 0.07],
    [110, 0.5, 0.6, 'sawtooth', 0.07],
  ],
  revive: [
    [220, 0, 0.15, 'triangle', 0.07],
    [440, 0.12, 0.25, 'triangle', 0.07],
  ],
  turn: [
    [523, 0, 0.1, 'triangle', 0.07],
    [784, 0.09, 0.16, 'triangle', 0.07],
  ],
  token: [[988, 0, 0.12, 'triangle', 0.05]],
  victory: [
    [523, 0, 0.15, 'triangle', 0.08],
    [659, 0.14, 0.15, 'triangle', 0.08],
    [784, 0.28, 0.15, 'triangle', 0.08],
    [1047, 0.42, 0.5, 'triangle', 0.08],
  ],
  heartbeat: [
    [60, 0, 0.1, 'sine', 0.12],
    [55, 0.16, 0.12, 'sine', 0.09],
  ],
};

/** The sound for a moment on this device, or null (other seats' small changes stay quiet). */
export function soundFor(moment: Moment, ownSeat: SeatId | null): SoundKind | null {
  const mine = (seat: SeatId) => ownSeat === null || seat === ownSeat;
  switch (moment.kind) {
    case 'life':
      return mine(moment.seat) ? (moment.delta < 0 ? 'damage' : 'heal') : null;
    case 'commander':
      return mine(moment.seat) ? 'hit' : null;
    case 'defeat':
      return 'defeat';
    case 'revive':
      return 'revive';
    case 'turn':
      return !moment.back && mine(moment.to) ? 'turn' : null;
    case 'token':
      return 'token';
    case 'victory':
      return 'victory';
  }
}

type AudioCtor = typeof AudioContext;
let context: AudioContext | null = null;

/** Plays a sound; false when Web Audio is not available. */
export function playSound(kind: SoundKind): boolean {
  const w = window as Window & { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (Ctor === undefined) return false;
  try {
    context ??= new Ctor();
    const ctx = context;
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    for (const [freq, start, length, wave, gain] of SOUNDS[kind]) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      amp.gain.setValueAtTime(0, t0 + start);
      amp.gain.linearRampToValueAtTime(gain, t0 + start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + start + length);
      osc.connect(amp).connect(ctx.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + length + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}
