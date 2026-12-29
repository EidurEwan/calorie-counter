import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/** Matches --time-value in styles/motion.css. */
const VALUE_MS = 500;

export function reducedMotion(): boolean {
  return typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let heldUntil = 0;
/** Entrances that begin in the next `ms` wait until then, because the splash still covers them. */
export function holdMotion(ms: number): void { heldUntil = performance.now() + ms; }
/** When a movement asked for at `now` may begin. */
export const startAt = (now: number): number => Math.max(now, heldUntil);

/** Position in a staggered group, for the .rise and .pop classes. Later items share the last step, so long lists never lag. */
export function step(index: number): CSSProperties {
  return { '--i': Math.min(index, 7) } as CSSProperties;
}

/** Starts fast and settles gently, like the CSS curve used for bars and the ring. */
export function easeOut(t: number): number {
  return 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
}

/**
 * Counts from the last value to the new one. The first value shows at once unless `from` is given.
 * Always ends on exactly `value`; without motion it simply returns it.
 */
export function useCount(value: number, from?: number): number {
  const [shown, setShown] = useState(() => (from === undefined || reducedMotion() ? value : from));
  const current = useRef(shown);
  useLayoutEffect(() => {
    const start = current.current;
    const show = (n: number) => { current.current = n; setShown(n); };
    if (start === value) return;
    if (reducedMotion() || document.visibilityState === 'hidden') { show(value); return; }
    const began = startAt(performance.now());
    let frame = requestAnimationFrame(function tick(now) {
      const t = (now - began) / VALUE_MS;
      if (t >= 1) { show(value); return; }
      show(start + (value - start) * easeOut(t));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

/** False for the first paint, then true, so a bar given its real width on "true" grows into place. */
export function useEntered(): boolean {
  const [entered, setEntered] = useState(reducedMotion);
  useEffect(() => {
    // Two frames: the first paints the starting state.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setEntered(true)); });
    return () => cancelAnimationFrame(frame);
  }, []);
  return entered;
}

/** Swells past full size and settles, for something new. */
export function popOut(t: number): number {
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + 2.4 * u ** 3 + 1.4 * u ** 2;
}

/**
 * Moves from what was last shown to `target` whenever `key` changes. `mix` gets the old state, the new one and
 * the time from 0 to 1. The first state shows at once unless `from` is given. Without motion it returns the target.
 */
export function useTween<T>(target: T, key: string, mix: (from: T, to: T, t: number) => T, ms: number, from?: T): T {
  const [moving, setMoving] = useState<{ state: T } | undefined>(() => (from === undefined || reducedMotion() ? undefined : { state: from }));
  const shown = useRef(moving ? moving.state : target);
  const settled = useRef(moving ? undefined : key);
  useLayoutEffect(() => {
    if (settled.current === key) { shown.current = target; return; }
    const start = shown.current;
    const finish = () => { shown.current = target; settled.current = key; setMoving(undefined); };
    if (reducedMotion() || document.visibilityState === 'hidden') { finish(); return; }
    const show = (state: T) => { shown.current = state; setMoving({ state }); };
    show(mix(start, target, 0));
    const began = startAt(performance.now());
    let frame = requestAnimationFrame(function tick(now) {
      const t = (now - began) / ms;
      if (t >= 1) { finish(); return; }
      show(mix(start, target, Math.max(0, t)));
      frame = requestAnimationFrame(tick);
    });
    return () => { cancelAnimationFrame(frame); settled.current = undefined; };
  }, [key]);
  return moving ? moving.state : target;
}
