import { useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Weight } from '../types';
import { addDays } from '../lib/calc';
import { daysBetween, trendOn } from '../lib/weight';
import { formatAmount } from '../ui';
import { Flow, useSize } from '../ui/Goo';

const H = 210;
/** Room for the ball at the end, the dates, and the figures at the right. */
const PAD = { top: 14, right: 40, bottom: 28, left: 8 };
const RANGES = [{ key: 'month', label: '1 month', days: 30 }, { key: 'quarter', label: '3 months', days: 91 }, { key: 'all', label: 'All', days: Infinity }];

/** A longer break between weigh-ins than this many days says nothing about the weight in between. */
const BREAK = 28;

/** Never split over two lines. */
export const shortDay = (date: string, year = false) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) }).replace(/ /g, '\u00a0');

/** Round steps that give three to six lines. */
function scale(low: number, high: number) {
  const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => (high - low) / s <= 5) ?? 100;
  const from = Math.floor(low / step) * step, to = Math.max(from + 2 * step, Math.ceil(high / step) * step);
  return { from, to, lines: Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step) };
}

interface Spot { x: number; y: number }

/** The points of a line, close enough together that nothing fits between them. */
const along = (line: Spot[]) => line.flatMap((b, i) => {
  const a = line[i - 1] ?? b, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5));
  return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n }));
});

/** Where the goal's label covers the fewest dots and the least of the trend: near its line first, at the left first. */
function labelSpot(line: number, wide: number, right: number, taken: Spot[]): Spot {
  let best: Spot | undefined, fewest = Infinity;
  for (const away of [0, 6, 12, 18, 24, 32]) {
    for (const y of line > H / 2 ? [line - 7 - away, line + 17 + away] : [line + 17 + away, line - 7 - away]) {
      if (y < 12 || y > H - PAD.bottom - 4) continue;
      for (const share of [0, 0.25, 0.5, 0.75, 1]) {
        const x = PAD.left + share * (right - PAD.left - wide);
        // Letters reach about 10 above the baseline and 3 below. The rest is the size of a dot, and air.
        const hits = taken.filter((p) => p.x > x - 7 && p.x < x + wide + 7 && p.y > y - 17 && p.y < y + 10).length;
        if (hits < fewest) { best = { x, y }; fewest = hits; }
      }
    }
  }
  return best ?? { x: PAD.left, y: line - 7 };
}

/** The weigh-ins as dots, and the trend through them as a line. The list under it has the same figures as text. */
export function WeightChart({ weights, goalKg }: { weights: Weight[]; goalKg?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const width = useSize(box)?.w ?? 0;
  const first = weights[0]!.date, last = weights.at(-1)!.date;
  const span = daysBetween(first, last);
  // Only ranges that show something else than the next smaller one.
  const ranges = RANGES.filter((_, i) => i === 0 || span > RANGES[i - 1]!.days);
  const [key, setKey] = useState('quarter');
  const range = ranges.find((r) => r.key === key) ?? ranges.at(-1)!;
  const [picked, setPicked] = useState<string>();

  const from = range.days < span ? addDays(last, -range.days) : first;
  const chart = useMemo(() => {
    const days = Math.max(1, daysBetween(from, last));
    const shown = weights.filter((w) => w.date >= from);
    // The trend stops at a long break and starts again after it.
    const starts = weights.filter((w, i) => i === 0 || daysBetween(weights[i - 1]!.date, w.date) > BREAK).map((w) => w.date);
    const runs = starts.flatMap((start, i) => {
      const end = weights.filter((w) => starts[i + 1] === undefined || w.date < starts[i + 1]!).at(-1)!.date;
      if (end < from) return [];
      const begin = start < from ? from : start, length = daysBetween(begin, end), steps = Math.max(1, Math.ceil((90 * length) / days));
      const dates = length === 0 ? [begin] : Array.from({ length: Math.min(steps, length) + 1 }, (_, k) => addDays(begin, Math.round((k * length) / Math.min(steps, length))));
      return [dates.map((date) => ({ date, kg: trendOn(weights, date) }))];
    });
    const all = [...shown, ...runs.flat()].map((w) => w.kg);
    let low = Math.min(...all), high = Math.max(...all);
    // The goal is on the chart once it is close enough not to flatten the rest.
    const showGoal = goalKg !== undefined && goalKg > low - 6 && goalKg < high + 6;
    if (showGoal) { low = Math.min(low, goalKg); high = Math.max(high, goalKg); }
    return { days, shown, runs, showGoal, goalAbove: goalKg !== undefined && goalKg > high, ...scale(low, high) };
  }, [weights, from, last, goalKg]);

  const x = (date: string) => (weights.length === 1 ? 0.5 : daysBetween(from, date) / chart.days) * (width - PAD.left - PAD.right - 8) + PAD.left;
  const y = (kg: number) => PAD.top + ((chart.to - kg) / (chart.to - chart.from)) * (H - PAD.top - PAD.bottom);
  const point = picked === undefined ? undefined : chart.shown.find((w) => w.date === picked);
  const years = first.slice(0, 4) !== last.slice(0, 4);

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setPicked(chart.shown.reduce((a, b) => (Math.abs(x(b.date) - at) < Math.abs(x(a.date) - at) ? b : a)).date);
  };

  const now = trendOn(weights, last);
  const onTrend = useId();
  const single = weights.length === 1;
  const marked = point ?? weights.at(-1)!;
  const lines = chart.runs.map((run) => run.map((t) => ({ x: x(t.date), y: y(t.kg) })));
  const breaks = lines.slice(1).map((line, i) => [lines[i]!.at(-1)!, line[0]!]);
  const path = (line: Spot[]) => `M${line.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`;
  const goalText = goalKg === undefined ? '' : `Goal ${formatAmount(goalKg)}`;
  // Too far off to be plotted: the label waits at the edge it lies beyond, with an arrow.
  const goalY = chart.showGoal ? y(goalKg!) : chart.goalAbove ? PAD.top : H - PAD.bottom;
  const goalAt = goalText && labelSpot(
    goalY, goalText.length * 7 + (chart.showGoal ? 0 : 16), width - PAD.right,
    [...chart.shown.map((w) => ({ x: x(w.date), y: y(w.kg) })), ...[...lines, ...breaks].flatMap(along)],
  );
  return (
    <div className="weight-chart">
      {ranges.length > 1 && (
        <div className="unit-switch" role="group" aria-label="Period shown">
          <Flow active={range.key} selector="[aria-pressed='true']" fill="var(--main)" radius={22} />
          {ranges.map((r) => <button key={r.key} type="button" aria-pressed={r === range} onClick={() => { setKey(r.key); setPicked(undefined); }}>{r.label}</button>)}
        </div>
      )}
      <p className="chart-reading" aria-live="polite">
        {point
          ? <><strong>{shortDay(point.date, years)}</strong><span><i className="dot-day" />{formatAmount(point.kg)} kg</span>{!single && <span><i className="dot-trend" />{formatAmount(trendOn(weights, point.date))} kg</span>}</>
          : <><span><i className="dot-day" />Weigh-in</span>{!single && <span><i className="dot-trend" />Trend</span>}</>}
      </p>
      <div ref={box} className="chart-plot" style={{ height: H }}>
        {width > 0 && (
          <svg
            key={range.key} className="fade"
            width={width} height={H} role="img" onPointerDown={pick} onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) pick(e); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPicked(undefined); }}
            aria-label={single ? `Weight on ${shortDay(last, true)}: ${formatAmount(marked.kg)} kg.`
              : `Weight from ${shortDay(from, true)} to ${shortDay(last, true)}. The trend went from ${formatAmount(chart.runs[0]![0]!.kg)} to ${formatAmount(now)} kg.`}
          >
            {chart.lines.map((kg) => (
              <g key={kg}>
                <line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={y(kg)} y2={y(kg)} />
                <text className="chart-text" x={width} y={y(kg)} dy="0.35em" textAnchor="end">{formatAmount(kg)}</text>
              </g>
            ))}
            {point && <line className="chart-cross" x1={x(point.date)} x2={x(point.date)} y1={PAD.top} y2={H - PAD.bottom} />}
            {chart.shown.map((w) => <circle key={w.date} className="chart-day" cx={x(w.date)} cy={y(w.kg)} r={chart.shown.length > 60 ? 3 : 4.5} />)}
            {chart.showGoal && <line className="chart-goal" x1={PAD.left} x2={width - PAD.right} y1={goalY} y2={goalY} />}
            {breaks.map((line) => <path key={line[0]!.x} className="chart-break" d={path(line)} />)}
            {lines.map((line) => line.length > 1 && <path key={line[0]!.x} className="chart-trend" d={path(line)} />)}
            {/* The goal again in white, only where it runs along the trend, which would hide it. */}
            {chart.showGoal && <>
              <mask id={onTrend} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={H}>
                {lines.map((line) => <path key={line[0]!.x} className="chart-trend chart-trend-mask" d={path(line)} />)}
              </mask>
              <line className="chart-goal chart-goal-over" x1={PAD.left} x2={width - PAD.right} y1={goalY} y2={goalY} mask={`url(#${onTrend})`} />
            </>}
            {goalAt && (
              <g transform={`translate(${goalAt.x.toFixed(1)} ${goalAt.y.toFixed(1)})`}>
                {!chart.showGoal && <path className="chart-goal-arrow" d={chart.goalAbove ? 'M5 0v-9M1.5 -5.5 5 -9l3.5 3.5' : 'M5 -9v9M1.5 -3.5 5 0l3.5 -3.5'} />}
                <text className="chart-text chart-goal-text" x={chart.showGoal ? 0 : 14}>{goalText}</text>
              </g>
            )}
            {!single && <circle className="chart-ball" cx={x(marked.date)} cy={y(trendOn(weights, marked.date))} r="8" />}
            {/* The weigh-in the ball belongs to, above it. */}
            <circle className="chart-day chart-day-marked" cx={x(marked.date)} cy={y(marked.kg)} r={single ? 6 : 4} />
            {single
              ? <text className="chart-text" x={x(last)} y={H - 6} textAnchor="middle">{shortDay(last, years)}</text>
              : <>
                <text className="chart-text" x={PAD.left} y={H - 6}>{shortDay(from, years)}</text>
                <text className="chart-text" x={x(last)} y={H - 6} textAnchor="end">{shortDay(last, years)}</text>
              </>}
          </svg>
        )}
      </div>
    </div>
  );
}
