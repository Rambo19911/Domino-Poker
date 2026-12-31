import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LeagueDay, LeagueStore } from "./LeagueStore.js";

export interface WeekCloserDeps {
  readonly store: Pick<LeagueStore, "closeWeek" | "payPrizes" | "markOff">;
  /** The server's own bot plays the day of a group, in the place of a club bot that has not. */
  readonly standIn: (day: Pick<LeagueDay, "groupId" | "day">) => Promise<void>;
  /** Whether the league is switched on now. */
  readonly isOn: () => boolean;
  /** A prize waits for the account as a parcel: its pages are told. */
  readonly prizeCame: (userId: string) => void;
  readonly clock: Clock;
}

const ROUND_MS = 60_000;

/**
 * Closes the weeks of the league that are over, and lays their prizes ready.
 *
 * What is to be done stands in the database alone: a week that is not closed, a prize that is not paid. So a server that
 * stops anywhere on the way has forgotten nothing, and any number of servers may do this at once.
 *
 * It also writes down the weeks in which the league was off, for nobody falls for them.
 */
export class WeekCloser {
  /** Since when the league is off, or was, as far as that is not written down yet. */
  private offSince: number | undefined;
  /** Whether a prize may be unpaid. To look for one means to read all entries there are, so it is not done in every round. */
  private mayOwe = true;
  private isStopped = false;
  private loop: WakeLoop | undefined;

  constructor(private readonly deps: WeekCloserDeps) {}

  start(): void {
    this.loop = startWakeLoop(() => this.round(), ROUND_MS, "league");
  }

  /** A day has begun, perhaps a week: whoever comes into the new one does not wait for the next round. */
  dayBegan(): void {
    this.mayOwe = true;
    this.loop?.kick();
  }

  /** The switch of the league was turned. */
  switched(): void {
    this.noticeOff();
    this.loop?.kick();
  }

  /** Ends when nothing is read or written any more. What is left waits for the next start. */
  async stop(): Promise<void> {
    this.isStopped = true;
    await this.loop?.stop();
  }

  /** All that is due now. Rejects when the database is away: the next round begins where this one has ended. */
  async round(): Promise<void> {
    this.noticeOff();
    const since = this.offSince;
    await this.writeOff(since);
    await this.closeAll();
    // Once more, for the week that the closing has opened.
    await this.writeOff(since);
    if (this.offSince === since) this.offSince = undefined;
    await this.payAll();
  }

  private noticeOff(): void {
    if (!this.deps.isOn()) this.offSince ??= this.deps.clock();
  }

  private async writeOff(since: number | undefined): Promise<void> {
    if (since !== undefined) await this.deps.store.markOff(since, this.deps.clock());
  }

  private async closeAll(): Promise<void> {
    const { store, standIn, clock } = this.deps;
    while (!this.isStopped) {
      const closing = await store.closeWeek(clock());
      if (closing.status === "nothing") return;
      if (closing.status === "closed") this.mayOwe = true;
      else for (const day of closing.days) await standIn(day);
    }
  }

  private async payAll(): Promise<void> {
    if (!this.mayOwe) return;
    const { store, prizeCame, clock } = this.deps;
    // Before the first look: a day that begins meanwhile asks for another one.
    this.mayOwe = false;
    try {
      while (!this.isStopped) {
        const paid = await store.payPrizes(clock());
        if (paid.length === 0) return;
        paid.forEach(prizeCame);
      }
    } catch (error) {
      this.mayOwe = true;
      throw error;
    }
  }
}
