import { league, type PublicKey } from "@domino-poker/shared";

import type { ListLooks } from "../store/LoadoutService.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LeagueStore } from "./LeagueStore.js";
import { groupTable, myLeague, playerCard } from "./leagueView.js";
import type { RatingRecorder } from "./RatingRecorder.js";

export interface LeaguePagesDeps {
  readonly store: Pick<LeagueStore, "careerOf" | "runOn" | "groupOf" | "playerOf" | "sawWeek">;
  readonly ratings: Pick<RatingRecorder, "after">;
  readonly listLooks: ListLooks;
  /** Whether the league is switched on now. */
  readonly isOn: () => boolean;
  readonly clock: Clock;
}

/** What the pages read of the league. Reading gives nobody a place in the week: that comes with the first game. */
export class LeaguePages {
  constructor(private readonly deps: LeaguePagesDeps) {}

  async mine(userId: string): Promise<league.MyLeague> {
    const { store, isOn, clock } = this.deps;
    const now = clock();
    const career = await store.careerOf(userId, now);
    if (career === "counting") return { status: "counting" };
    const run = await store.runOn(userId, league.dayOf(now));
    const group = await store.groupOf(userId, now);
    return myLeague({ now, isOn: isOn(), career, run, group, userId });
  }

  async group(userId: string): Promise<league.LeagueGroupTable> {
    const { store, listLooks, clock } = this.deps;
    const now = clock();
    const group = await store.groupOf(userId, now);
    const looks = await listLooks((group?.members ?? []).map((member) => member.userId));
    return groupTable(userId, now, group, looks);
  }

  /** `undefined`: nobody has this key. `userId`: who asks, if it is an account. */
  async player(userId: string | undefined, key: PublicKey): Promise<league.LeaguePlayerCard | undefined> {
    const player = await this.deps.store.playerOf(key, userId);
    return player && playerCard(player, this.deps.clock());
  }

  async rating(userId: string, matchId: string): Promise<league.GameRating> {
    return { rating: (await this.deps.ratings.after(userId, matchId)) ?? null };
  }

  /** A page of the account has shown what was new up to this week. One that is not closed is not taken: its end would never be shown. */
  async saw(userId: string, week: string): Promise<void> {
    await this.deps.store.sawWeek(userId, week);
  }
}
