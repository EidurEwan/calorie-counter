import type { LogEntry } from '../types';
import { capsule, circle, type Shape } from '../ui/metaballs';
import { mix, part, smooth } from '../ui/liquid';
import { easeOut, popOut } from '../ui/motion';

/** The arch is drawn on a stage of this size, and scaled to fit the screen. */
export const STAGE = { w: 350, h: 190 };
const CX = 175, CY = 162, RADIUS = 134;
export const ARCH_LENGTH = Math.PI * RADIUS;
/** The track and the filled part, to each side of the middle. */
export const TRACK = 12;
const GAP = 1;
const MAX_BALLS = 9;

export interface Ball { id: string; /** Distance along the arch from its left end. */ at: number; r: number; /** On its way out. */ leaving?: boolean; /** How far it hangs inwards from the arch. */ hang?: number }
export interface Arch { /** How far the arch is filled. */ end: number; balls: Ball[] }

export function onArch(at: number, hang = 0): [x: number, y: number] {
  const angle = at / RADIUS, radius = RADIUS - hang;
  return [CX - radius * Math.cos(angle), CY - radius * Math.sin(angle)];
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

/**
 * A new food leaves the end of the chain as a drop, runs ahead along the track, and the chain catches up and merges
 * with it. A removed one sags out of the arch, pinches off and is gone. On opening, balls swell as the chain reaches them.
 */
export function mixArch(from: Arch, to: Arch, t: number): Arch {
  const p = easeOut(t);
  const old = new Map(from.balls.map((b) => [b.id, b]));
  const kept = new Set(to.balls.map((b) => b.id));
  const opening = from.end === 0 && from.balls.length === 0;
  const added = !opening && to.balls.some((b) => !old.has(b.id));
  const lead = easeOut(part(t, 0, 0.62)), lag = smooth(part(t, 0.22, 1));
  return {
    end: from.end + (to.end - from.end) * (added ? lag : p),
    balls: [
      ...to.balls.map((b): Ball => {
        const was = old.get(b.id);
        if (was) return { id: b.id, at: was.at + (b.at - was.at) * p, r: was.r + (b.r - was.r) * p };
        if (!opening) {
          const start = Math.min(from.end, ARCH_LENGTH);
          return { ...b, at: start + (b.at - start) * lead, r: b.r * (0.6 * easeOut(part(t, 0, 0.3)) + 0.4 * popOut(part(t, 0.4, 1))) };
        }
        const wait = 0.45 * (b.at / ARCH_LENGTH);
        return { ...b, r: b.r * popOut((t - wait) / 0.55) };
      }),
      ...from.balls.filter((b) => !kept.has(b.id)).map((b): Ball => ({ ...b, r: b.r * (1 - smooth(t)), hang: (b.hang ?? 0) + 52 * smooth(t), leaving: true })),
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
  const round = balls.filter((b) => b.r > 1).map((b) => circle(...onArch(b.at, b.hang), b.r));
  // Slightly wider than the track, so none of it peeks out alongside.
  return end > 0.5 ? [band(end, TRACK + 0.6), ...round] : round;
}

/** The radius of a bead at rest. */
export const BEAD = 22;
export interface Bead { id: string; y: number; r: number; color: string }
/** The day's list at one moment. */
export interface ListState { beads: Bead[]; height: number; /** Its greatest height during the move. */ room: number; /** How far the page is from where it will be. */ page: number }

/** The thread that runs behind the stickers of the day's list. */
export function threadShapes(beads: Bead[], x: number): Shape[] {
  const first = beads[0], last = beads.at(-1);
  if (!first || !last) return [];
  // The thread reaches as far as an outer bead has grown, so it does not snap back when one is gone.
  const end = (b: Bead, next: Bead | undefined) => (next ? mix(next.y, b.y, Math.min(1, b.r / BEAD)) : b.y);
  return [...beads.filter((b) => b.r > 1).map((b) => circle(x, b.y, b.r)), ...(beads.length > 1 ? [capsule(x, end(first, beads[1]), x, end(last, beads.at(-2)), 3)] : [])];
}

/** How long the list moves, and how long it waits first so that a removed row has started to leave. */
export const LIST_MS = 390;
const GAP_MS = 90;

/** The rows, the thread and what comes below are all placed from this, so they can't come apart. */
export function mixList(from: ListState, to: ListState, t: number): ListState {
  const kept = new Set(to.beads.map((b) => b.id));
  const gone = from.beads.filter((b) => !kept.has(b.id));
  const p = easeOut(gone.length > 0 ? part(t, GAP_MS / LIST_MS, 1) : part(t, 0, 1 - GAP_MS / LIST_MS));
  const old = new Map(from.beads.map((b) => [b.id, b]));
  const beads = to.beads.map((b): Bead => {
    const was = old.get(b.id);
    return was ? { ...b, y: mix(was.y, b.y, p), r: mix(was.r, b.r, p) } : { ...b, r: b.r * popOut(t) };
  });
  return {
    // A removed one shrinks into the thread. In order, because the thread runs from the first to the last.
    beads: [...beads, ...gone.map((b) => ({ ...b, r: b.r * (1 - p) }))].sort((a, b) => a.y - b.y),
    // Nothing else moves on arrival, when there was no list yet.
    ...(from.height > 0 ? { height: mix(from.height, to.height, p), room: Math.max(from.height, to.height), page: mix(from.page, to.page, p) } : { height: to.height, room: to.height, page: 0 }),
  };
}

/** Each bead's stretch of colour. Neighbours that touch share the space by their size, so a small one only tints its own bit. */
export function threadColors(beads: Bead[]): { color: string; from: number; to: number }[] {
  const edges = beads.slice(1).map((b, i) => {
    const a = beads[i]!;
    return a.y + (b.y - a.y) * (a.r / Math.max(1, a.r + b.r));
  });
  return beads.map(({ y, r, color }, i) => {
    const inner = Math.max(0, r - 4), top = edges[i - 1] ?? -Infinity, end = edges[i] ?? Infinity;
    // Room to blend, also where they are pressed together.
    const blend = Math.min(4, (end - top) / 2);
    // One that has almost gone, or only just begun, takes the colour of the bead it touches.
    const [near] = [beads[i - 1], beads[i + 1]].filter((b) => b !== undefined).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y));
    const own = Math.min(1, (2 * r) / BEAD);
    return { color: near && own < 1 ? `color-mix(in srgb, ${color} ${Math.round(100 * own)}%, ${near.color})` : color, from: Math.max(y - inner, top + blend), to: Math.min(y + inner, end - blend) };
  });
}
