import { reducedMotion } from './motion';

/**
 * Metaballs drawn as real outlines instead of the usual blur filter: edges stay crisp, and Safari
 * on the phone only has to fill one small path per frame.
 */
export interface Ball { x: number; y: number; r: number }
export interface Point { x: number; y: number }

const n = (v: number) => Math.round(v * 100) / 100;
const at = (b: Ball, angle: number): Point => ({ x: b.x + b.r * Math.cos(angle), y: b.y + b.r * Math.sin(angle) });
const from = (p: Point, angle: number, length: number): Point => ({ x: p.x + length * Math.cos(angle), y: p.y + length * Math.sin(angle) });
const xy = (p: Point) => `${n(p.x)} ${n(p.y)}`;
const clamp = (v: number) => Math.min(1, Math.max(-1, v));

function circle({ x, y, r }: Ball): string {
  return r > 0 ? `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z` : '';
}

/**
 * The stretched skin between two balls, or '' once they are too far apart to hold on.
 * `reach` is the largest gap between their edges that still joins. The skin thins towards it, then snaps.
 */
export function neck(a: Ball, b: Ball, reach = Math.min(a.r, b.r) * 1.6): string {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const gap = d - a.r - b.r;
  if (a.r <= 0 || b.r <= 0 || gap >= reach || d <= Math.abs(a.r - b.r)) return '';
  const overlap = gap < 0;
  const u1 = overlap ? Math.acos(clamp((a.r ** 2 + d ** 2 - b.r ** 2) / (2 * a.r * d))) : 0;
  const u2 = overlap ? Math.acos(clamp((b.r ** 2 + d ** 2 - a.r ** 2) / (2 * b.r * d))) : 0;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const spread = Math.acos(clamp((a.r - b.r) / d));
  const v = overlap || reach <= 0 ? 0.5 : 0.13 + 0.37 * (1 - gap / reach) ** 0.8;
  const a1 = u1 + (spread - u1) * v;
  const a2 = Math.PI - u2 - (Math.PI - u2 - spread) * v;
  const [p1, p2, p3, p4] = [at(a, angle + a1), at(a, angle - a1), at(b, angle + a2), at(b, angle - a2)];
  // How far the sides bend inwards, kept short of the point where they would cross in the middle.
  const sides = a.r * Math.sin(a1) + b.r * Math.sin(a2);
  const inwards = a.r * Math.cos(a1) - b.r * Math.cos(a2);
  const uncrossed = inwards > 0 ? sides / inwards : Infinity;
  const pull = Math.min(v * 2.4, Math.hypot(p1.x - p3.x, p1.y - p3.y) / (a.r + b.r), uncrossed) * Math.min(1, (d * 2) / (a.r + b.r));
  const quarter = Math.PI / 2;
  const h1 = from(p1, angle + a1 - quarter, a.r * pull), h2 = from(p2, angle - a1 + quarter, a.r * pull);
  const h3 = from(p3, angle + a2 + quarter, b.r * pull), h4 = from(p4, angle - a2 - quarter, b.r * pull);
  // Same direction as circle(), or overlapping parts would cancel out into holes.
  return `M${xy(p1)}C${xy(h1)} ${xy(h3)} ${xy(p3)}L${xy(p4)}C${xy(h4)} ${xy(h2)} ${xy(p2)}Z`;
}

/** One path for a group of balls. By default each joins the next; `links` names other pairs. */
export function gooPath(balls: Ball[], links?: [number, number][], reach?: number): string {
  const pairs = links ?? balls.slice(1).map((_, i): [number, number] => [i, i + 1]);
  return balls.map(circle).join('') + pairs.map(([i, j]) => neck(balls[i]!, balls[j]!, reach)).join('');
}

/**
 * Calls `draw` with 0 to 1 over `ms`, always ending on exactly 1. Returns a function that stops it.
 * Without motion, or while the app is hidden, it only draws the end.
 */
export function run(ms: number, draw: (t: number) => void, done?: () => void): () => void {
  if (reducedMotion() || document.visibilityState === 'hidden') { draw(1); done?.(); return () => undefined; }
  let began: number | undefined;
  let frame = requestAnimationFrame(function tick(now) {
    began ??= now;
    const t = Math.min(1, (now - began) / ms);
    draw(t);
    if (t < 1) frame = requestAnimationFrame(tick);
    else done?.();
  });
  draw(0);
  return () => cancelAnimationFrame(frame);
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The part of 0 to 1 that lies between `start` and `end`, itself as 0 to 1. For overlapping moves. */
export const part = (t: number, start: number, end: number) => Math.min(1, Math.max(0, (t - start) / (end - start)));
export const smooth = (t: number) => t * t * (3 - 2 * t);

let tap: Point | undefined;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
  // A keyboard press has no place on the screen, so nothing should flow from an old tap.
  window.addEventListener('keydown', () => { tap = undefined; }, { capture: true, passive: true });
}
/** Where the screen was last tapped, in viewport coordinates. */
export const lastTap = () => tap;

/** The middle of an element in viewport coordinates, as a ball. */
export function ballOf(el: Element, r?: number): Ball {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: r ?? Math.min(b.width, b.height) / 2 };
}

interface Flow { from: Ball; to: Ball; color: string; ms?: number; host?: HTMLElement; className?: string; done?(): void }

/**
 * A drop leaves `from`, stretches, snaps off and is swallowed by `to`. Drawn on a layer of its own that takes
 * no taps and removes itself. Both ends are only drawn while the drop is near them, so they should sit on
 * something of the same colour. Pass a dialog as `host` to draw above it.
 */
export function flow({ from: a, to: b, color, ms = 420, host = document.body, className = '', done }: Flow): () => void {
  if (reducedMotion() || document.visibilityState === 'hidden') { done?.(); return () => undefined; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `goo-layer ${className}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.style.fill = color;
  svg.append(path);
  host.append(svg);
  // A host that is itself moving shifts a fixed layer, so measure where it really is.
  const o = svg.getBoundingClientRect();
  const drop = Math.min(a.r, b.r) * 0.8;
  // Capped, or a long trip would drag a hair-thin thread across the whole screen.
  const reach = Math.min(110, Math.hypot(b.x - a.x, b.y - a.y) * 0.45);
  const stop = run(ms, (t) => {
    const go = smooth(t);
    const source = { x: a.x - o.left, y: a.y - o.top, r: a.r * (1 - part(t, 0.1, 0.55)) };
    const target = { x: b.x - o.left, y: b.y - o.top, r: b.r * part(t, 0.4, 0.8) * (1 - part(t, 0.85, 1)) };
    const moving = { x: mix(a.x, b.x, go) - o.left, y: mix(a.y, b.y, go) - o.top, r: drop * (1 - part(t, 0.8, 1)) };
    path.setAttribute('d', gooPath([source, moving, target], undefined, reach));
  }, () => { svg.remove(); done?.(); });
  return () => { stop(); svg.remove(); };
}
