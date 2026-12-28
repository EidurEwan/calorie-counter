import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/** Matches --time-value in styles/motion.css. */
const VALUE_MS = 500;

export function reducedMotion(): boolean {
  return typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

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
    const began = performance.now();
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
