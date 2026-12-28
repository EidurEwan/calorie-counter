/**
 * Metaballs without a blur filter: simple shapes are joined by a smooth union, and the edge of the
 * result is traced as one path for clip-path. It stays sharp at any size, and needs no canvas.
 */

/** Distance in px from a point to the edge of a shape. Negative inside. */
export type Shape = (x: number, y: number) => number;

export const circle = (cx: number, cy: number, r: number): Shape => (x, y) => Math.hypot(x - cx, y - cy) - r;

export const roundRect = (left: number, top: number, w: number, h: number, r: number): Shape => {
  const radius = Math.min(r, w / 2, h / 2);
  return (x, y) => {
    const dx = Math.abs(x - left - w / 2) - w / 2 + radius;
    const dy = Math.abs(y - top - h / 2) - h / 2 + radius;
    return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - radius;
  };
};

/** A line with round ends, `r` px to each side. */
export const capsule = (x1: number, y1: number, x2: number, y2: number, r: number): Shape => {
  const dx = x2 - x1, dy = y2 - y1, length2 = dx * dx + dy * dy || 1;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length2));
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy) - r;
  };
};

/**
 * Marching squares: for each mix of inside corners (top left 1, top right 2, bottom right 4, bottom left 8),
 * the cell sides (top 0, right 1, bottom 2, left 3) the edge enters and leaves by, with the inside on its left.
 */
const TURNS: readonly (readonly (readonly [number, number])[])[] = [
  [], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
  [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], [],
];
/** The two corners, counted clockwise from the top left, at the ends of each side. */
const SIDES = [[0, 1], [1, 2], [3, 2], [0, 3]] as const;

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * The outline of `shapes` in a box of `width` by `height`, as SVG path data. Shapes closer together than
 * about half of `k` grow a neck. `grid` is the sampling distance: smaller for small shapes. Empty when nothing shows.
 */
export function gooPath(shapes: readonly Shape[], k: number, width: number, height: number, grid = 4): string {
  // Three cells of room around the box, so an edge that runs out of it is cut off out of sight.
  const room = 3 * grid;
  const columns = Math.ceil((width + 2 * room) / grid) + 1;
  const rows = Math.ceil((height + 2 * room) / grid) + 1;
  const field = new Float64Array(columns * rows).fill(1);
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < columns - 1; i++) {
      const x = i * grid - room, y = j * grid - room;
      let d = 1e4;
      for (const shape of shapes) {
        const e = shape(x, y);
        const near = Math.max(k - Math.abs(d - e), 0);
        d = Math.min(d, e) - (near * near) / (4 * k);
      }
      field[j * columns + i] = d;
    }
  }

  const next = new Map<number, number>();
  const points = new Map<number, readonly [number, number]>();
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const n = j * columns + i;
      const corners = [n, n + 1, n + columns + 1, n + columns] as const;
      let inside = 0;
      for (let c = 0; c < 4; c++) if (field[corners[c]!]! < 0) inside |= 1 << c;
      // Every side has one key, shared by the two cells beside it.
      const keys = [2 * n, 2 * (n + 1) + 1, 2 * (n + columns), 2 * n + 1] as const;
      const cross = (side: number): number => {
        const key = keys[side]!;
        const a = corners[SIDES[side]![0]], b = corners[SIDES[side]![1]];
        const t = field[a]! / (field[a]! - field[b]!);
        const ax = a % columns, ay = Math.floor(a / columns), bx = b % columns, by = Math.floor(b / columns);
        points.set(key, [(ax + t * (bx - ax)) * grid - room, (ay + t * (by - ay)) * grid - room]);
        return key;
      };
      for (const [enter, leave] of TURNS[inside]!) next.set(cross(enter), cross(leave));
    }
  }

  let path = '';
  for (const start of [...next.keys()]) {
    const loop: (readonly [number, number])[] = [];
    let at = start;
    while (next.has(at)) {
      loop.push(points.get(at)!);
      const to = next.get(at)!;
      next.delete(at);
      at = to;
    }
    if (loop.length < 3) continue;
    // Curves through the midpoints hide the grid.
    const middle = (a: readonly [number, number], b: readonly [number, number]) => `${round((a[0] + b[0]) / 2)} ${round((a[1] + b[1]) / 2)}`;
    path += `M${middle(loop.at(-1)!, loop[0]!)}`;
    loop.forEach((p, i) => { path += `Q${round(p[0])} ${round(p[1])} ${middle(p, loop[(i + 1) % loop.length]!)}`; });
    path += 'Z';
  }
  return path;
}

/** Colours along a line, blending only between the end of one stretch and the start of the next. */
export function melt(direction: 'to right' | 'to bottom', stretches: readonly { color: string; from: number; to: number }[]): string {
  const [only] = stretches;
  if (!only) return 'transparent';
  if (stretches.length === 1) return only.color;
  return `linear-gradient(${direction}, ${stretches.map((s) => `${s.color} ${round(s.from)}px ${round(s.to)}px`).join(', ')})`;
}
