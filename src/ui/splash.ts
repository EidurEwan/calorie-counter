import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { headerFill, veil } from './Goo';
import { mix, part, smooth } from './liquid';
import { circle, gooPath, roundRect, type Shape } from './metaballs';
import { easeOut, holdMotion, reducedMotion } from './motion';

/*
 * The splash itself is in index.html, so it shows before any of the app has loaded. Here it leaves: the dark field
 * drains up into the top block of the first screen, and the C of the logo turns a quarter and becomes the arch.
 */

/** Long enough to see the logo, however fast the app loads. */
const SHOW_MS = 650;
/** Text in the fallback font is better than a longer wait. */
const FONT_MS = 1200;
const LEAVE_MS = 820;
/** From here on the first screen starts to move. Before, the splash is in the way. */
const UNCOVERED = 0.56;
/** By now the top block shows through too, so the filling of the arch is seen. */
const CLEAR = 0.92;
const DARK = [74, 44, 168], MAIN = [201, 182, 255];

/** The C in public/icon.svg, on its canvas of 512: ring, half its width, balls at its ends, and half of its opening. */
const LOGO = { x: 268, y: 256, R: 122, w: 52, end: 62, k: 30, open: (46 * Math.PI) / 180 };
/** The arch on its stage of 350. See TRACK_PATH in screens/Dial.tsx. */
const ARCH = { x: 175, y: 162, R: 134, w: 12, stage: 350 };

const splash = () => document.getElementById('splash');

let covered = false;
let onClear: (() => void)[] = [];
function setClear() {
  covered = false;
  for (const tell of onClear) tell();
}
const subscribe = (tell: () => void) => {
  onClear = [...onClear, tell];
  return () => { onClear = onClear.filter((other) => other !== tell); };
};
/** False while the leaving splash still hides the top block. */
export const useSplashClear = (): boolean => useSyncExternalStore(subscribe, () => !covered);

/** Resolves once the splash has been seen and the letters are there. At once when there is no splash. */
export async function splashShown(): Promise<void> {
  if (!splash()) return;
  const painted = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? performance.now();
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const fonts = Promise.all([400, 500, 600].map((weight) => document.fonts.load(`${weight} 1em Poppins`))).catch(() => undefined);
  await Promise.all([wait(painted + SHOW_MS - performance.now()), Promise.race([fonts, wait(FONT_MS)])]);
}

/** A ring open to the right by `open` to each side, with round ends, around the middle of a box. */
export const openRing = (c: number, R: number, w: number, open: number): Shape => {
  const ex = c + R * Math.cos(open), ey = R * Math.sin(open);
  return (x, y) => (Math.abs(Math.atan2(y - c, x - c)) >= open
    ? Math.abs(Math.hypot(x - c, y - c) - R)
    : Math.min(Math.hypot(x - ex, y - c + ey), Math.hypot(x - ex, y - c - ey))) - w;
};

/** Puts the first screen in place behind the splash with `show`, then lets the splash flow into it. */
export function leaveSplash(show: () => void): void {
  const el = splash();
  if (!el || el.dataset.leaving !== undefined) { show(); return; }
  if (reducedMotion() || document.visibilityState === 'hidden') { show(); el.remove(); return; }
  el.dataset.leaving = '';
  covered = true;
  holdMotion(UNCOVERED * LEAVE_MS);
  flushSync(show);

  // The same for what is animated in CSS on this screen. Taken back once all of it has run.
  const page = document.querySelector('main'), whiteTop = !!page?.classList.contains('today');
  page?.style.setProperty('--hold', `${UNCOVERED * LEAVE_MS}ms`);
  setTimeout(() => page?.style.removeProperty('--hold'), LEAVE_MS + 900);

  const field = el.querySelector<HTMLElement>('.splash-field')!, svg = el.querySelector('svg')!;
  const from = svg.getBoundingClientRect(), s = from.width / 512;
  const x0 = from.left + LOGO.x * s, y0 = from.top + LOGO.y * s;
  const W = el.clientWidth, H = el.clientHeight;
  // Room around the ring at its largest, in its own coordinates.
  const c = Math.ceil(Math.max((LOGO.R + LOGO.end) * s, ARCH.R * 1.1 + 20)) + 12;
  el.classList.add('splash-leaving');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const ey = LOGO.R * Math.sin(LOGO.open), ex = LOGO.R * Math.cos(LOGO.open);
  svg.innerHTML = `<defs>
      <linearGradient id="splash-m" gradientUnits="userSpaceOnUse" x1="0" y1="-74" x2="0" y2="74"><stop stop-color="#ffb1c8"/><stop offset=".25" stop-color="#ffe07a"/><stop offset=".75" stop-color="#ffe07a"/><stop offset="1" stop-color="#a5e8db"/></linearGradient>
      <clipPath id="splash-c"><path/></clipPath>
    </defs>
    <g><g clip-path="url(#splash-c)">
      <g><path fill="url(#splash-m)" d="M-400-400h800v800h-800z"/><circle cx="${ex}" cy="${-ey}" r="66" fill="#ffb1c8"/><circle cx="${ex}" cy="${ey}" r="66" fill="#a5e8db"/></g>
      <path fill="#ded5f4" d="M0 0h${2 * c}v${2 * c}H0z"/>
    </g></g>`;
  const outline = svg.querySelector('clipPath path')!;
  const [turned, , colors] = svg.querySelectorAll('g');
  const white = svg.querySelector<SVGPathElement>('path[fill="#ded5f4"]')!;

  const draw = (t: number) => {
    // Measured every time: the block grows when the day's figures come in.
    const block = document.querySelector('.wave')?.getBoundingClientRect();
    const stage = document.querySelector('.dial-stage')?.getBoundingClientRect();

    const up = smooth(part(t, 0, 0.66));
    const narrow = block && block.left > 1 ? up : 0;
    const left = mix(-80, block?.left ?? 0, narrow), right = mix(W + 80, block?.right ?? W, narrow);
    const bottom = mix(H + 120, block?.bottom ?? -140, up);
    const across = (at: number) => (block ? block.left + block.width * at : W * at);
    // As in Wave (Goo.tsx). On the way up they hang lower, but always stay part of the field.
    const hang = (late: number) => 58 * Math.sin(Math.PI * part(t, late, 0.72 + late));
    field.style.clipPath = `path("${gooPath([
      roundRect(left, -200, right - left, bottom - 34 + 200, 8),
      circle(across(0.24), bottom - 74 + hang(0), 74),
      circle(across(0.785), bottom - 62 + hang(0.08), 52),
    ], 44, W, H, 8) || 'M0 0'}")`;
    const tint = smooth(part(t, 0.25, 0.66));
    const color = `rgb(${DARK.map((from, i) => Math.round(mix(from, MAIN[i]!, tint))).join()})`;
    // The flat colour thins out over the fill that the block has.
    field.style.background = `${whiteTop ? `${veil(tint)}, ` : ''}linear-gradient(rgb(from ${color} r g b / ${1 - tint}) 0 0), ${headerFill(color, bottom, whiteTop)}`;

    const p = smooth(part(t, 0.04, 0.7));
    const z = stage ? stage.width / ARCH.stage : 0;
    // Without an arch to become, it is drawn in where it is.
    const size = stage ? 1 : 1 - easeOut(part(t, 0, 0.5));
    const x = stage ? mix(x0, stage.left + ARCH.x * z, p) : x0, y = stage ? mix(y0, stage.top + ARCH.y * z, p) : mix(y0, y0 - 120, p);
    const R = stage ? mix(LOGO.R * s, ARCH.R * z, p) : LOGO.R * s, w = stage ? mix(LOGO.w * s, ARCH.w * z, p) : LOGO.w * s;
    const end = stage ? mix(LOGO.end * s, ARCH.w * z, p) : LOGO.end * s;
    const open = stage ? mix(LOGO.open, Math.PI / 2, p) : LOGO.open;
    const ends = [-1, 1].map((side) => circle(c + R * Math.cos(open), c + side * R * Math.sin(open), end));
    outline.setAttribute('d', gooPath([openRing(c, R, w, open), ...(p < 1 && end > w ? ends : [])], mix(LOGO.k * s, 1, p), 2 * c, 2 * c, 4));
    turned!.setAttribute('transform', `translate(${x} ${y}) rotate(${stage ? 90 * p : 0}) scale(${size}) translate(${-c} ${-c})`);
    colors!.setAttribute('transform', `translate(${c} ${c}) scale(${R / LOGO.R})`);
    white.style.opacity = `${stage ? smooth(part(t, 0.3, 0.68)) : 0}`;

    // It now lies exactly on the block and the arch, so only the words seem to appear.
    el.style.opacity = `${1 - part(t, 0.74, 1)}`;
  };

  let began: number | undefined;
  draw(0);
  requestAnimationFrame(function tick(now) {
    began ??= now;
    const t = (now - began) / LEAVE_MS;
    // Scrolled or gone to another screen meanwhile: out of the way.
    if (t >= 1 || !page?.isConnected || window.scrollY > 4) { el.remove(); setClear(); return; }
    draw(t);
    if (covered && t >= CLEAR) setClear();
    requestAnimationFrame(tick);
  });
}
