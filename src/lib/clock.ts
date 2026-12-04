// Injectable clock (prompt 16; 02-STANDARDS.md §S7 determinism). Feature
// code takes a Clock instead of calling Date.now() directly so tests can
// freeze time without fake timers or sleeps.
export interface Clock {
  now(): Date;
  nowMs(): number;
}

export const systemClock: Clock = {
  now: () => new Date(),
  nowMs: () => Date.now(),
};

export function fixedClock(date: Date): Clock {
  return {
    now: () => date,
    nowMs: () => date.getTime(),
  };
}
