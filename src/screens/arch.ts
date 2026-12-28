import type { LogEntry } from '../types';
import { capsule, circle, type Shape } from '../ui/metaballs';
import { easeOut, popOut } from '../ui/motion';

/** The arch is drawn on a stage of this size, and scaled to fit the screen. */
export const STAGE = { w: 350, h: 190 };
const CX = 175, CY = 162, RADIUS = 134;
export const ARCH_LENGTH = Math.PI * RADIUS;
/** The track and the filled part, to each side of the middle. */
export const TRACK = 12;
const GAP = 1;
const MAX_BALLS = 9;

export interface Ball { id: string; /** Distance along the arch from its left end. */ at: number; r: number; /** On its way out. */ leaving?: boolean }
export interface Arch { /** How far the arch is filled. */ end: number; balls: Ball[] }

export function onArch(at: number): [x: number, y: number] {
  const angle = at / RADIUS;
  return [CX - RADIUS * Math.cos(angle), CY - RADIUS * Math.sin(angle)];
}

/**
 * One ball per food, sized by its calories, in the middle of its own share of the arch and in logged order.
 * The largest stay when there are too many. Balls that would overlap are moved along, and all shrink when they
 * can't fit side by side.
 */
export function layoutArch(entries: LogEntry[], room: number): Arch {
  const foods = entries.filter((e) => e.kind !== 'exercise' && e.kcal > 0);
  const eaten = foods.reduce((sum, e) => sum + e.kcal, 0);
  const whole = Math.max(room, eaten);
  if (eaten === 0) return { end: 0, balls: [] };
  let before = 0;
  const all = foods.map(({ id, kcal }) => {
    const at = ((before + kcal / 2) / whole) * ARCH_LENGTH;
    before += kcal;
    return { id, kcal, at, r: Math.max(14, Math.min(34, 11 + 0.7 * Math.sqrt(kcal))) };
  });
  const largest = new Set([...all].sort((a, b) => b.kcal - a.kcal).slice(0, MAX_BALLS));
  const balls = all.filter((b) => largest.has(b)).map(({ id, at, r }): Ball => ({ id, at, r }));

  // Between the middles of the first and last, which may sit on the ends of the arch.
  const needed = balls.reduce((sum, b) => sum + 2 * b.r, 0) - balls[0]!.r - balls.at(-1)!.r;
  const fit = Math.min(1, (ARCH_LENGTH - GAP * (balls.length - 1)) / Math.max(1, needed));
  for (const b of balls) b.r *= fit;
  balls.forEach((b, i) => {
    const last = balls[i - 1];
    if (last) b.at = Math.max(b.at, last.at + last.r + b.r + GAP);
  });
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i]!, after = balls[i + 1];
    b.at = Math.max(0, Math.min(b.at, after ? after.at - after.r - b.r - GAP : ARCH_LENGTH));
  }
  return { end: (eaten / whole) * ARCH_LENGTH, balls };
}

/** New balls swell out of the chain as it reaches them, the others slide along, and removed ones are swallowed. */
export function mixArch(from: Arch, to: Arch, t: number): Arch {
  const p = easeOut(t);
  const old = new Map(from.balls.map((b) => [b.id, b]));
  const kept = new Set(to.balls.map((b) => b.id));
  const opening = from.end === 0 && from.balls.length === 0;
  return {
    end: from.end + (to.end - from.end) * p,
    balls: [
      ...to.balls.map((b): Ball => {
        const was = old.get(b.id);
        if (was) return { id: b.id, at: was.at + (b.at - was.at) * p, r: was.r + (b.r - was.r) * p };
        const wait = opening ? 0.45 * (b.at / ARCH_LENGTH) : 0;
        return { ...b, r: b.r * popOut((t - wait) / (1 - 0.45 * Number(opening))) };
      }),
      ...from.balls.filter((b) => !kept.has(b.id)).map((b): Ball => ({ ...b, r: b.r * (1 - p), leaving: true })),
    ],
  };
}

/** The filled part of the arch: a band of even width with round ends. */
const band = (length: number, r: number): Shape => {
  const [endX, endY] = onArch(length);
  return (x, y) => {
    const angle = Math.atan2(CY - y, CX - x);
    if (angle >= 0 && angle * RADIUS <= length) return Math.abs(Math.hypot(x - CX, y - CY) - RADIUS) - r;
    return Math.min(Math.hypot(x - (CX - RADIUS), y - CY), Math.hypot(x - endX, y - endY)) - r;
  };
};

export function archShapes({ end, balls }: Arch): Shape[] {
  const round = balls.filter((b) => b.r > 1).map((b) => circle(...onArch(b.at), b.r));
  // Slightly wider than the track, so none of it peeks out alongside.
  return end > 0.5 ? [band(end, TRACK + 0.6), ...round] : round;
}

export interface Bead { id: string; y: number; r: number }

/** The thread that runs behind the stickers of the day's list. */
export function threadShapes(beads: Bead[], x: number): Shape[] {
  const first = beads[0], last = beads.at(-1);
  if (!first || !last) return [];
  return [...beads.filter((b) => b.r > 1).map((b) => circle(x, b.y, b.r)), ...(beads.length > 1 ? [capsule(x, first.y, x, last.y, 3)] : [])];
}

export function mixThread(from: Bead[], to: Bead[], t: number): Bead[] {
  const p = easeOut(t);
  const old = new Map(from.map((b) => [b.id, b]));
  return to.map((b) => {
    const was = old.get(b.id);
    return was ? { id: b.id, y: was.y + (b.y - was.y) * p, r: was.r + (b.r - was.r) * p } : { ...b, r: b.r * popOut(t) };
  });
}
