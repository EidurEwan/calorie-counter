import { describe, expect, it } from 'vitest';
import { easeOut, step } from './motion';

describe('motion', () => {
  it('eases from 0 to 1 without overshooting', () => {
    expect([easeOut(-1), easeOut(0), easeOut(1), easeOut(2)]).toEqual([0, 0, 1, 1]);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
  });
  it('caps the stagger so long lists never lag', () => {
    expect(step(2)).toEqual({ '--i': 2 });
    expect(step(40)).toEqual({ '--i': 7 });
  });
});
