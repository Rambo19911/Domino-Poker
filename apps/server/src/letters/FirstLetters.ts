import { LETTERS_CONFIG } from "@domino-poker/shared";

import { utcDayKey } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** Counts the first letters of each player to strangers, and lets through no more than `strangersADay` in a UTC day. A start of the server begins anew. */
export class FirstLetters {
  private day = "";
  private readonly written = new Map<string, number>();

  constructor(private readonly clock: Clock) {}

  /** Whether one more may be written today. If so, it counts. */
  take(writer: string): boolean {
    const today = utcDayKey(this.clock());
    if (this.day !== today) this.written.clear();
    this.day = today;
    const before = this.written.get(writer) ?? 0;
    if (before >= LETTERS_CONFIG.strangersADay) return false;
    this.written.set(writer, before + 1);
    return true;
  }

  /** The one that was taken was not written. */
  giveBack(writer: string): void {
    const before = this.written.get(writer);
    if (before !== undefined) this.written.set(writer, before - 1);
  }
}
