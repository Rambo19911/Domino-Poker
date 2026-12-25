import type { TableSound } from "./effectFiles";
import { LATE_MS } from "./soundEffects";
import type { ScoreSound } from "./tableSounds";

export type QueuedSound = TableSound | ScoreSound | "bidClick";

/**
 * How long after the start of the sound before it a sound is heard, in milliseconds;
 * one that is not here never waits. A knock of a tile has died away after 280 ms (only
 * crystal rings on for 480) and a trick's sound after 600 to 780, so each is heard out,
 * and all three have started within the 1.5 s that a finished trick is held on the table.
 * The points of a tile belong to its knock, and sound into it.
 */
const GAP_MS: Partial<Record<QueuedSound, number>> = { fivesScore1: 120, fivesScore2: 120, fivesScore3: 120, trickComplete: 350, roundWin: 700, matchWin: 700 };

/** Plays the sounds of a table's steps one after another, where one step brings several. */
export class SoundQueue {
  private readonly waiting = new Set<ReturnType<typeof setTimeout>>();
  /** When the latest sound was heard, or will be. */
  private latest = -Infinity;

  add(sounds: readonly QueuedSound[], play: (sound: QueuedSound) => void): void {
    for (const sound of sounds) {
      // The round before is over, and so are its sounds.
      if (sound === "deal") this.drop();
      const now = performance.now();
      const gap = GAP_MS[sound];
      const at = gap === undefined ? now : Math.max(now, this.latest + gap);
      this.latest = Math.max(this.latest, at);
      if (at === now) play(sound);
      else this.playAt(at, now, () => play(sound));
    }
  }

  /** What still waits is never heard. */
  drop(): void {
    this.waiting.forEach(clearTimeout);
    this.waiting.clear();
    this.latest = -Infinity;
  }

  private playAt(at: number, now: number, play: () => void): void {
    const timer = setTimeout(() => {
      this.waiting.delete(timer);
      // A page that slept wakes with its timers still to run: their moment is gone.
      if (performance.now() - at <= LATE_MS) play();
    }, at - now);
    this.waiting.add(timer);
  }
}
