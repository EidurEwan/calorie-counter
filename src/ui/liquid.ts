import { useLayoutEffect, useState } from 'react';
import { circle, gooPath, type Shape } from './metaballs';
import { easeOut, reducedMotion } from './motion';

/** The part of 0 to 1 that lies between `from` and `to`, itself as 0 to 1. For moves that overlap. */
export const part = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);

const still = () => reducedMotion() || document.visibilityState === 'hidden';

/** Calls `draw` with 0 to 1 over `ms`, always ending on exactly 1. Returns a function that stops it. */
function run(ms: number, delay: number, draw: (t: number) => void, done?: () => void): () => void {
  let began: number | undefined;
  draw(0);
  let frame = requestAnimationFrame(function tick(now) {
    began ??= now + delay;
    const t = Math.min(1, Math.max(0, (now - began) / ms));
    draw(t);
    if (t < 1) frame = requestAnimationFrame(tick);
    else done?.();
  });
  return () => cancelAnimationFrame(frame);
}

export interface Run { /** Runs again whenever this changes. */ key: string | number; ms: number; delay?: number }

/** 0 to 1 when the component appears and whenever the key changes. Always 1 without motion. `first` until the key changes. */
export function useRun({ key, ms, delay = 0 }: Run): { t: number; first: boolean } {
  const [state, setState] = useState(() => ({ key, t: still() ? 1 : 0, first: true }));
  useLayoutEffect(() => {
    const first = state.first && state.key === key;
    const show = (t: number) => setState({ key, t, first });
    if (still()) { show(1); return; }
    return run(ms, delay, show);
  }, [key]);
  return state;
}

export interface Box { x: number; y: number; w: number; h: number }
const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** `b` scaled around its middle. */
export const scaled = (b: Box, sx: number, sy = sx): Box => ({ x: b.x + (b.w * (1 - sx)) / 2, y: b.y + (b.h * (1 - sy)) / 2, w: b.w * sx, h: b.h * sy });

/** Room around a moving shape, for the skin that stretches. */
const ROOM = 14;

/** Draws `shapes` on `el` over time, as a sharp outline. `area` is where they can be, in the coordinates of its parent. */
export function pour(el: HTMLElement, area: Box, k: number, ms: number, shapes: (t: number) => Shape[], done: () => void): () => void {
  el.style.left = `${area.x}px`;
  el.style.top = `${area.y}px`;
  el.style.width = `${area.w}px`;
  el.style.height = `${area.h}px`;
  return run(ms, 0, (t) => { el.style.clipPath = `path("${gooPath(shapes(t), k, area.w, area.h, 3) || 'M0 0'}")`; }, done);
}

export function around(boxes: Box[], room = ROOM): Box {
  const x = Math.min(...boxes.map((b) => b.x)) - room, y = Math.min(...boxes.map((b) => b.y)) - room;
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) + room - x, h: Math.max(...boxes.map((b) => b.y + b.h)) + room - y };
}

/** A drop leaves `from`, stretches, snaps off and is swallowed by `to`. */
export function dropShapes(from: { x: number; y: number }, to: { x: number; y: number }, r: number, t: number): Shape[] {
  const go = smooth(part(t, 0.08, 0.85));
  const balls: [number, number, number][] = [
    [from.x, from.y, r * 1.2 * (1 - easeOut(part(t, 0.15, 0.6)))],
    [mix(from.x, to.x, go), mix(from.y, to.y, go), r * easeOut(part(t, 0, 0.2)) * (1 - part(t, 0.85, 1))],
    // What it leaves behind on the way, so the skin stretches before it tears.
    [mix(from.x, to.x, go * 0.55), mix(from.y, to.y, go * 0.55), r * 0.55 * (1 - part(t, 0.2, 0.55)) * part(t, 0, 0.15)],
    [to.x, to.y, r * 1.25 * easeOut(part(t, 0.5, 0.8)) * (1 - part(t, 0.88, 1))],
  ];
  return balls.filter((b) => b[2] > 0.5).map((b) => circle(...b));
}

/**
 * Sends a drop across the screen, in viewport coordinates. It takes no taps and removes itself.
 * Inside a dialog, `host` must be that dialog, or the drop would be behind it.
 */
export function splash(from: { x: number; y: number }, to: { x: number; y: number }, color: string, { r = 20, ms = 460, host = document.body as HTMLElement } = {}): () => void {
  if (still()) return () => undefined;
  const el = document.createElement('span');
  el.className = 'splash';
  el.setAttribute('aria-hidden', 'true');
  el.style.background = color;
  const area = around([from, to].map((p) => ({ x: p.x - r * 1.3, y: p.y - r * 1.3, w: r * 2.6, h: r * 2.6 })));
  const inside = (p: { x: number; y: number }) => ({ x: p.x - area.x, y: p.y - area.y });
  const a = inside(from), b = inside(to);
  host.append(el);
  const stop = pour(el, area, 30, ms, (t) => dropShapes(a, b, r, t), () => el.remove());
  return () => { stop(); el.remove(); };
}

const TAP_MS = 700;
let tap: { x: number; y: number; at: number } | undefined;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, at: performance.now() }; }, { capture: true, passive: true });
  // A key press has no place on the screen, so nothing should flow from an old tap.
  window.addEventListener('keydown', () => { tap = undefined; }, { capture: true, passive: true });
}
/** Where the screen was tapped just now, in viewport coordinates. */
export const lastTap = () => (tap && performance.now() - tap.at < TAP_MS ? tap : undefined);

/** One filled pill turning into another: it gathers, stretches across on a neck, snaps and spreads. */
export function flowShapes(a: Box, b: Box, radius: number, rounded: (x: number, y: number, w: number, h: number, r: number) => Shape, t: number): Shape[] {
  const from = middle(a), to = middle(b);
  const go = smooth(part(t, 0.1, 0.75));
  const r = Math.min(a.h, b.h) * 0.36;
  const old = 1 - easeOut(part(t, 0, 0.6)), fresh = easeOut(part(t, 0.42, 1));
  const shapes: Shape[] = [];
  const add = (box: Box) => { if (box.w > 1 && box.h > 1) shapes.push(rounded(box.x, box.y, box.w, box.h, radius)); };
  if (old > 0.02) add(scaled(a, old, mix(old, 1, 0.35)));
  if (fresh > 0.02) add(scaled(b, fresh, mix(fresh, 1, 0.35 * fresh)));
  if (t < 0.97) shapes.push(circle(mix(from.x, to.x, go), mix(from.y, to.y, go), r));
  return shapes;
}
