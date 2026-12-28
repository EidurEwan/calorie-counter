import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { circle, gooPath, melt, roundRect, type Shape } from './metaballs';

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
  shapes(w: number, h: number): Shape[];
  fill: string | ((w: number, h: number) => string);
  /** How readily shapes merge, in px. */
  k?: number;
  grid?: number;
  /** Whatever the shapes depend on besides the size. */
  deps?: readonly unknown[];
  className?: string; style?: CSSProperties;
}

/** Merged shapes that fill their positioned parent, behind its content. Decorative. */
export function Goo({ shapes, fill, k = 26, grid = 4, deps = [], className = '', style }: GooProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const size = useSize(ref);
  const path = useMemo(
    () => (size && size.w > 0 && size.h > 0 ? gooPath(shapes(size.w, size.h), k, size.w, size.h, grid) : ''),
    [size, k, grid, ...deps],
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

/** The coloured block at the top of a screen, with an edge that hangs like liquid. */
export function Wave({ color, shape = 'a' }: { color: string; shape?: keyof typeof WAVES }) {
  return (
    <Goo
      className="wave" fill={color} k={44} deps={[shape]}
      shapes={(w, h) => [roundRect(-80, -200, w + 160, h + 166, 8), ...WAVES[shape].map(([at, r, short]) => circle(w * at, h - short - r, r))]}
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
        k={3 * GAP} deps={[cols.join()]}
        shapes={(w, h) => spans(w).map(({ from, to }) => roundRect(from, 0, to - from, h, 58))}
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
        <Goo className="goo-data" fill={color} k={12} grid={2} deps={[at]} shapes={(w, h) => {
          const end = 10 + at * (w - 20);
          return [(x, y) => Math.hypot(Math.max(8 - x, x - end, 0), y - h / 2) - 5, circle(end, h / 2, 9.5)];
        }} />
      )}
    </span>
  );
}
