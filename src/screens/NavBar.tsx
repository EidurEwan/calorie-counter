import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { gooPath, mix, part, run, smooth, type Ball } from '../ui/goo';
import { easeOut, reducedMotion } from '../ui/motion';

/** A rounded box as a path, drawn in the same direction as the balls in ui/goo.ts so that overlaps stay filled. */
export function roundedBox(left: number, top: number, right: number, bottom: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, (right - left) / 2, (bottom - top) / 2));
  const corner = (x: number, y: number) => `A${r} ${r} 0 0 0 ${x} ${y}`;
  return `M${left} ${top + r}V${bottom - r}${corner(left + r, bottom)}H${right - r}${corner(right, bottom - r)}`
    + `V${top + r}${corner(right - r, top)}H${left + r}${corner(left, top + r)}Z`;
}

const TODAY_ICON = <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 8 8" strokeWidth="4" /></>;
const CALENDAR_ICON = <><rect x="4" y="5.5" width="16" height="14.5" rx="3" /><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" /></>;

/** The white pill on its way between two tabs: out of the old one, behind the plus button, into the new one. */
function travel(from: Ball, to: Ball, plus: Ball, half: number, t: number): string {
  const side = Math.sign(to.x - from.x);
  const inner = half - from.r; // From the middle of the pill to the middle of its round end.
  const near = from.x + side * inner, far = to.x - side * inner;
  const tail = mix(from.x - side * inner, near, smooth(part(t, 0, 0.35)));
  const old = { x: near, y: from.y, r: from.r * (1 - smooth(part(t, 0.2, 0.55))) };
  const head = { x: mix(near, far, smooth(part(t, 0, 0.75))), y: from.y, r: from.r * (1 - 0.2 * Math.sin(Math.PI * part(t, 0, 0.8))) };
  const front = mix(head.x, to.x + side * inner, easeOut(part(t, 0.62, 1)));
  const box = (a: number, b: number, r: number) => (r > 0 ? roundedBox(Math.min(a, b) - r, from.y - r, Math.max(a, b) + r, from.y + r, r) : '');
  // At rest the pill must not hold on to the button's white rim.
  const rim = Math.min(24, (Math.abs(plus.x - near) - from.r - plus.r) * 0.8);
  return box(tail, near, old.r) + box(head.x, front, head.r) + gooPath([old, head], undefined, 46)
    + gooPath([plus, head], undefined, rim) + gooPath([plus, old], undefined, rim);
}

/** The plus button's face with a drop rising out of its top. `lift` 0 is at rest, 1 is held on by a neck, 2 is gone. */
function bulge(lift: number): string {
  const r = 17 * (1 - part(lift, 1.35, 2));
  // The white line would outlive a tiny drop as a dot.
  return gooPath([{ x: 40, y: 40, r: 35 }, ...(r > 4 ? [{ x: 40, y: 24 - 34 * lift, r }] : [])], undefined, 24);
}

interface Props { current: 'today' | 'calendar'; /** The add sheet is open. */ adding: boolean; onToday(): void; onCalendar(): void; onAdd(): void }

export function NavBar({ current, adding, onToday, onCalendar, onAdd }: Props) {
  const bar = useRef<HTMLElement>(null);
  const pill = useRef<SVGSVGElement>(null);
  const shown = useRef(current);
  const face = useRef<SVGPathElement>(null);
  const lift = useRef(0);
  const stopLift = useRef<() => void>(undefined);
  const clip = useId();

  useLayoutEffect(() => {
    const nav = bar.current, svg = pill.current;
    const old = shown.current;
    shown.current = current;
    // Behind a sheet that is opening, nobody would see it.
    if (!nav || !svg || old === current || adding || reducedMotion()) return;
    const o = nav.getBoundingClientRect();
    const icons = [...nav.querySelectorAll<HTMLElement>('.nav-icon')];
    const button = nav.querySelector('.nav-add')?.getBoundingClientRect();
    if (icons.length !== 2 || !button) return;
    const [today, calendar] = icons.map((icon): Ball => {
      const b = icon.getBoundingClientRect();
      return { x: b.left + b.width / 2 - o.left, y: b.top + b.height / 2 - o.top, r: icon.offsetHeight / 2 };
    }) as [Ball, Ball];
    // A little inside the button's edge, so no hairline shows around it.
    const plus = { x: button.left + button.width / 2 - o.left, y: button.top + button.height / 2 - o.top, r: 39 };
    const [from, to] = current === 'today' ? [calendar, today] : [today, calendar];
    const half = icons[0]!.offsetWidth / 2;
    svg.querySelectorAll('.nav-pill-icon').forEach((g, i) => {
      const at = i ? calendar : today;
      g.setAttribute('transform', `translate(${at.x - 12} ${at.y - 12})`);
    });
    const paths = svg.querySelectorAll('.nav-pill-shape');
    const rest = () => nav.classList.remove('nav-flowing');
    nav.classList.add('nav-flowing');
    const stop = run(420, (t) => {
      const d = travel(from, to, plus, half, t);
      paths.forEach((p) => p.setAttribute('d', d));
    }, rest);
    return () => { stop(); rest(); };
    // Only a change of tab moves the pill.
  }, [current]);

  /** Moves the drop on the plus button on from wherever it is. */
  const raise = (to: number, ms: number) => {
    stopLift.current?.();
    const from = lift.current;
    stopLift.current = run(ms, (t) => {
      lift.current = mix(from, to, easeOut(t));
      face.current?.setAttribute('d', lift.current > 0 ? bulge(lift.current) : '');
    }, () => {
      if (to !== 2) return;
      lift.current = 0;
      face.current?.setAttribute('d', '');
    });
  };
  const settle = () => { if (lift.current > 0 && lift.current <= 1) raise(0, 160); };
  useEffect(() => () => stopLift.current?.(), []);

  return (
    <nav ref={bar} className="nav-bar" aria-label="Main">
      <svg ref={pill} className="nav-pill" aria-hidden="true">
        <clipPath id={clip}><path className="nav-pill-shape" /></clipPath>
        <path className="nav-pill-shape" />
        {/* The icons again in the pill's own colour, shown exactly where it covers them. */}
        <g clipPath={`url(#${clip})`}>
          <g className="icon nav-pill-icon">{TODAY_ICON}</g>
          <g className="icon nav-pill-icon">{CALENDAR_ICON}</g>
        </g>
      </svg>
      <div>
        <Tab icon={TODAY_ICON} current={current === 'today'} onClick={onToday}>Today</Tab>
        <button
          type="button" className={adding ? 'nav-add nav-add-open' : 'nav-add'} aria-label="Add food or exercise" aria-haspopup="dialog"
          onPointerDown={() => raise(1, 140)} onPointerLeave={settle} onPointerCancel={settle}
          onClick={() => { raise(2, 300); onAdd(); }}
        >
          <svg className="nav-add-face" viewBox="0 0 80 80" aria-hidden="true"><path ref={face} /></svg>
          <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" className="icon"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <Tab icon={CALENDAR_ICON} current={current === 'calendar'} onClick={onCalendar}>Calendar</Tab>
      </div>
    </nav>
  );
}

function Tab({ icon, current, onClick, children }: { icon: ReactNode; current: boolean; onClick(): void; children: string }) {
  return (
    <button type="button" className="nav-tab" aria-current={current ? 'page' : undefined} onClick={onClick}>
      <span className="nav-icon"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon">{icon}</svg></span>
      {children}
    </button>
  );
}
