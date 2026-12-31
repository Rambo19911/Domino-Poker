import { failureKind } from "../cup/failureKind.js";
import type { LetterStore } from "../storage/LetterStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/**
 * Every game with a table for several says who sits there, accounts alone, as a match starts: they may write to each other
 * while they still play. It says so again at the end, also of whoever left before it: the 24 hours run from then.
 * No game waits for it, and it never throws.
 */
export type SatTogether = (userIds: readonly string[]) => void;

export interface MeetingsOptions {
  readonly store: Pick<LetterStore, "meet">;
  /** Whether letters are on. While they are not, nothing is written down of who sat with whom. */
  readonly isOn: () => boolean;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

export function meetings({ store, isOn, clock, log }: MeetingsOptions): SatTogether {
  const write = async (userIds: readonly string[]): Promise<void> => {
    try {
      if (isOn()) await store.meet(userIds, clock());
    } catch (error) {
      log(`[letters] who sat together was not written down (${failureKind(error)})`);
    }
  };
  return (userIds) => void write(userIds);
}
