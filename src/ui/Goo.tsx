import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { circle, gooPath, melt, roundRect, type Shape } from './metaballs';
import { around, flowShapes, mix, part, pour, scaled, smooth, useRun, type Box, type Run } from './liquid';
import { easeOut, popOut, reducedMotion } from './motion';

export interface Size { w: number; h: number }

/** The size of an element, before the first paint and whenever it changes. Transforms don't count. */
export function useSize(ref: RefObject<HTMLElement | null>): Size | undefined {
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth, h = el.offsetHeight;
      setSize((old) => (old?.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface GooProps {
  /** `t` goes from 0 to 1 on each run, and is 1 at rest. `first` while the run is the one on arrival. */
  shapes(w: number, h: number, t: number, first: boolean): Shape[];
  /** Moves on arrival, and again whenever its key changes. */
  run?: Run;
  fill: string | ((w: number, h: number) => string);
  /** How readily shapes merge, in px. */
  k?: number;
  grid?: number;
  /** Whatever the shapes depend on besides the size. */
  deps?: readonly unknown[];
  className?: string; style?: CSSProperties;
}

/** Merged shapes that fill their positioned parent, behind its content. Decorative. */
const AT_REST: Run = { key: '', ms: 0 };

export function Goo({ run, ...rest }: GooProps) {
  // Shapes that never move need no clock.
  return run ? <MovingGoo run={run} {...rest} /> : <Shapes {...rest} t={1} first={false} />;
}

function MovingGoo({ run = AT_REST, ...rest }: GooProps) {
  const { t, first } = useRun(run);
  return <Shapes {...rest} t={t} first={first} />;
}

function Shapes({ shapes, fill, t, first, k = 26, grid = 4, deps = [], className = '', style }: Omit<GooProps, 'run'> & { t: number; first: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const size = useSize(ref);
  const path = useMemo(
    () => (size && size.w > 0 && size.h > 0 ? gooPath(shapes(size.w, size.h, t, first), k, size.w, size.h, grid) : ''),
    [size, k, grid, t, first, ...deps],
  );
  return (
    <span
      ref={ref} className={`goo ${className}`} aria-hidden="true"
      style={{
        ...style,
        ...(path && size ? { background: typeof fill === 'function' ? fill(size.w, size.h) : fill, clipPath: `path("${path}")` } : { visibility: 'hidden' }),
      }}
    />
  );
}

/** Blobs along the bottom of a header: place across it (0 to 1), radius, and how far they stop short of the bottom. */
type Drip = readonly [at: number, r: number, short: number];
const WAVES = {
  a: [[0.24, 74, 0], [0.785, 52, 10]],
  b: [[0.76, 78, 0], [0.22, 52, 11]],
} as const satisfies Record<string, readonly Drip[]>;

/** The colour of a header fades towards white. The tint that is left at the end shows the wavy edge. */
const fade = (color: string) => [[100, 26], [89, 42], [68, 60], [50, 78], [42, 94]].map(([much, at]) => `color-mix(in srgb, ${color} ${much}%, #fff) ${at}%`).join();

/**
 * What fills a header `h` px high. With `whiteTop` it is also white at the very top, by the phone's clock, and strongest by the
 * title. Without, the top is one even colour that goes on behind the clock. Also in ui/splash.ts.
 */
export const headerFill = (color: string, h: number, whiteTop: boolean) =>
  (whiteTop ? `${veil(1)}, radial-gradient(175% ${h * 1.04}px at 8% ${h * -0.04}px, ${fade(color)})` : `linear-gradient(${fade(color)})`);

export const veil = (much: number) => {
  const top = 'env(safe-area-inset-top, 0px)', white = (alpha: number) => `rgb(255 255 255 / ${alpha * much})`;
  return `linear-gradient(${white(1)} calc(${top} * 0.5), ${white(0.75)} calc(${top} * 0.75 + 12px), ${white(0.25)} calc(${top} + 28px), ${white(0)} calc(${top} + 56px))`;
};

/** The coloured block at the top of a screen, with an edge that hangs like liquid. */
export function Wave({ color, shape = 'a', whiteTop = false }: { color: string; shape?: keyof typeof WAVES; whiteTop?: boolean }) {
  // The phone's own bar takes the colour at the top of the screen.
  useLayoutEffect(() => {
    const bar = document.querySelector('meta[name="theme-color"]'), before = bar?.getAttribute('content');
    bar?.setAttribute('content', whiteTop ? '#ffffff' : getComputedStyle(document.documentElement).getPropertyValue(color.slice(4, -1)).trim());
    return () => { if (before) bar?.setAttribute('content', before); };
  }, [color, whiteTop]);
  return (
    <Goo
      className="wave" k={44} deps={[shape]}
      fill={(_, h) => headerFill(color, h, whiteTop)}
      run={{ key: 'in', ms: 620, covered: true }}
      shapes={(w, h, t) => [
        roundRect(-80, -200, w + 160, h + 166, 8),
        // They run down out of the block, one after the other, and swing back a little.
        ...WAVES[shape].map(([at, r, short], i) => circle(w * at, h - short - r - 64 * (1 - popOut(part(t, 0.16 * i, 0.84 + 0.16 * i))), r)),
      ]}
    />
  );
}

const GAP = 10;

/** Blocks side by side that melt into one another. `cols` are the relative widths, one per child and colour. */
export function Fused({ cols, fills, as: Tag = 'div', className = '', children }: {
  cols: readonly number[]; fills: readonly string[]; as?: 'div' | 'dl'; className?: string; children: ReactNode;
}) {
  const spans = (w: number) => {
    const unit = (w - GAP * (cols.length - 1)) / cols.reduce((sum, c) => sum + c, 0);
    let from = 0;
    return cols.map((c) => { const span = { from, to: from + c * unit }; from = span.to + GAP; return span; });
  };
  return (
    <div className={`fused ${className}`}>
      <Goo
        k={3 * GAP} deps={[cols.join()]} run={{ key: 'in', ms: 480 }}
        // Each starts as a drop of its own, swells, and melts into its neighbour.
        shapes={(w, h, t) => spans(w).map(({ from, to }, i) => {
          const q = easeOut(part(t, 0.1 * i, 0.7 + 0.1 * i));
          const b = scaled({ x: from, y: 0, w: to - from, h }, 0.35 + 0.65 * q, 0.45 + 0.55 * q);
          return roundRect(b.x, b.y, b.w, b.h, 58);
        })}
        fill={(w) => melt('to right', spans(w).map(({ from, to }, i) => ({ color: fills[i]!, from: from + 1, to: to - 1 })))}
      />
      <Tag className="fused-cells" style={{ gridTemplateColumns: cols.map((c) => `minmax(0, ${c}fr)`).join(' ') }}>{children}</Tag>
    </div>
  );
}

/** A thin track with a droplet at the end of what is filled, 0 to 1. */
export function Droplet({ share, color }: { share: number; color: string }) {
  const at = Math.max(0, Math.min(1, share));
  return (
    <span className="droplet" aria-hidden="true">
      {at > 0 && (
        <Goo className="goo-data" fill={color} k={12} grid={2} deps={[at]} run={{ key: 'in', ms: 620, delay: 90 }} shapes={(w, h, t) => {
          const end = 10 + at * easeOut(t) * (w - 20);
          // The drop runs ahead of the thread it pulls along, and is caught up with.
          const thread = Math.max(8, mix(8, end, smooth(t)));
          return [(x, y) => Math.hypot(Math.max(8 - x, x - thread, 0), y - h / 2) - 5, circle(end, h / 2, 9.5)];
        }} />
      )}
    </span>
  );
}

/**
 * Lets the fill of the chosen item flow to the next one. Goes inside the items' positioned parent, which gets
 * data-flowing meanwhile, so the styles can hold back the fill the item has at rest.
 */
export function Flow({ active, selector, fill, radius, ms = 440 }: { active: string; selector: string; fill: string; radius: number; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<Element>(undefined);
  useLayoutEffect(() => {
    const el = ref.current, parent = el?.parentElement;
    if (!el || !parent) return;
    const before = last.current, now = parent.querySelector(selector) ?? undefined;
    last.current = now;
    if (!before?.isConnected || !now || before === now || reducedMotion() || document.visibilityState === 'hidden') return;
    const home = parent.getBoundingClientRect();
    const box = (e: Element): Box => {
      const b = e.getBoundingClientRect();
      return { x: b.left - home.left, y: b.top - home.top, w: b.width, h: b.height };
    };
    const a = box(before), b = box(now), area = around([a, b]);
    const inside = (c: Box) => ({ ...c, x: c.x - area.x, y: c.y - area.y });
    const settle = () => { el.style.display = 'none'; delete parent.dataset.flowing; };
    parent.dataset.flowing = '';
    el.style.display = 'block';
    const stop = pour(el, area, 26, ms, (t) => flowShapes(inside(a), inside(b), radius, roundRect, t), settle);
    return () => { stop(); settle(); };
  }, [active]);
  return <span ref={ref} className="flow" aria-hidden="true" style={{ display: 'none', background: fill }} />;
}
