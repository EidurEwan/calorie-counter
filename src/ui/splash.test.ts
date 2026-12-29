import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openRing } from './splash';

describe('splash', () => {
  it('draws the same C as the app icon', () => {
    const d = (file: string) => /<clipPath[^>]*><path d="([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1];
    expect(d('index.html')).toBeTruthy();
    expect(d('index.html')).toBe(d('public/icon.svg'));
  });
  it('is open to the right, and half a ring at the end', () => {
    const ring = openRing(200, 100, 10, Math.PI / 2);
    expect(ring(100, 200)).toBe(-10);
    expect(ring(200, 100)).toBeCloseTo(-10);
    expect(ring(300, 200)).toBeGreaterThan(0);
  });
});
