import { createContext } from 'react';

/** What the day being logged to already holds, so an amount can show what it would leave. */
export interface Budget {
  /** Eaten so far, without the entry being edited. */
  before: number;
  /** The target plus the counted part of exercise. */
  room: number;
  past: boolean;
}
export const DayBudget = createContext<Budget | undefined>(undefined);
