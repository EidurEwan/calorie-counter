import { Flow, Goo } from '../ui/Goo';
import { circle, roundRect } from '../ui/metaballs';

/** How far the bar bulges up around the add button. Matches .nav-bar in today.css. */
const BULGE = 32;

interface Props { current: 'today' | 'calendar'; /** The add sheet is open. */ adding: boolean; onToday(): void; onCalendar(): void; onAdd(): void }

export function NavBar({ current, adding, onToday, onCalendar, onAdd }: Props) {
  return (
    <nav className="nav-bar" aria-label="Main">
      <div>
        <Goo fill="var(--text)" shapes={(w, h) => [roundRect(0, BULGE, w, h - BULGE, 36), circle(w / 2, 46, 45)]} />
        <Flow active={current} selector="[aria-current] .nav-icon" fill="#fff" radius={16} />
        <button type="button" className="nav-tab" aria-current={current === 'today' ? 'page' : undefined} onClick={onToday}>
          <span className="nav-icon">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon">
              <circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 8 8" strokeWidth="4" />
            </svg>
          </span>
          Today
        </button>
        <button type="button" className={adding ? 'nav-add nav-add-open' : 'nav-add'} aria-label="Add food or exercise" aria-haspopup="dialog" onClick={onAdd}>
          <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" className="icon"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button type="button" className="nav-tab" aria-current={current === 'calendar' ? 'page' : undefined} onClick={onCalendar}>
          <span className="nav-icon">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon">
              <rect x="4" y="5.5" width="16" height="14.5" rx="3" /><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
            </svg>
          </span>
          Calendar
        </button>
      </div>
    </nav>
  );
}
