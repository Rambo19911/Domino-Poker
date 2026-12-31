import { hintsPerRound, league } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import type { LightningOwners } from "../store/lightning.js";
import type { EyeOwners } from "../teams/eyeTeams.js";
import type { TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { TableAction } from "./actions.js";
import type { Joining, LeagueDay, LeagueRun, LeagueStore, RunStart } from "./LeagueStore.js";
import type { LeagueTableOutcome, PersonsTurn } from "./LeagueTable.js";
import { LeagueTables, waitAfter, type LeagueStanding, type LeagueTablesDeps } from "./LeagueTables.js";

const DAY_MS = 86_400_000;

/** `switched_off`: the league is, and the account has not begun the game of today. */
type Unopened = Exclude<Joining, { readonly status: "in" }> | { readonly status: "switched_off" };
/** `counting`: the week before is not closed yet. Nothing has begun, and the page asks again. `gone`: the account is deleted. */
export type LeagueOpening = LeagueStanding | Unopened;

/** What an account may do in its turn. How many hints it has, the server knows. */
export type LeagueAction = TableAction | { readonly type: "hint" };
export type LeagueCommand = PersonsTurn & LeagueAction;

/** Who has what helps in a game, asked as every other kind of table asks it. */
export interface LeagueHelp {
  readonly lightningOwners: LightningOwners;
  readonly eyeOwners: EyeOwners;
  /** What the account has bought: the levels of the Sage are among it. */
  readonly listOwnedItems: (userId: string) => Promise<readonly string[]>;
}

export interface LeagueServiceDeps extends LeagueHelp, Pick<LeagueTablesDeps, "clock" | "createScheduler" | "pace" | "tell"> {
  readonly store: Pick<LeagueStore, "join" | "openDay" | "openRun" | "runOn" | "saveRun" | "expireRuns" | "groupOf">;
  /** Whether the league is switched on now: while it is off no game begins, and one that has begun goes on. */
  readonly isOn: () => boolean;
  /** A day of a group is there, perhaps a new one: its bots may be waited for. */
  readonly dayOpened: () => void;
  /** The day before is over, and no game of it can change any more. */
  readonly dayBegan: () => void;
  readonly log?: (line: string) => void;
}

/**
 * The day's game of each account: begun once, gone on with until 00:00 UTC, and then over.
 *
 * What an account is told is meant for all its devices. An `over` names its day: that of yesterday may come when the game
 * of today is open already.
 */
export class LeagueService {
  private readonly tables: LeagueTables;
  /** The openings under way: who asks meanwhile gets the same answer. */
  private readonly openings = new Map<string, Promise<LeagueOpening | undefined>>();
  private readonly timer: TurnTimerScheduler;
  private readonly log: (line: string) => void;
  /** The end of the day the tables are of. */
  private midnight = 0;
  /** The runs that midnight has ended and nobody has been told of. */
  private readonly ended: RunStart[] = [];
  private telling: Promise<void> = Promise.resolve();
  private failures = 0;
  private isStopped = false;

  constructor(private readonly deps: LeagueServiceDeps) {
    const { clock, createScheduler, pace, tell, store } = deps;
    this.log = deps.log ?? ((line) => console.error(line));
    this.timer = createScheduler();
    this.tables = new LeagueTables({
      clock,
      createScheduler,
      pace,
      tell,
      log: this.log,
      saveRun: (save) => store.saveRun(save),
      reopen: async (userId) => {
        // After midnight the run is over: the timer tells it, and nobody has asked for the game of today.
        if (clock() < this.midnight) await this.enter(userId);
      }
    });
  }

  /** Ends what an earlier process left, and from now on every day at its midnight, whether anybody opens a game or not. */
  start(): void {
    this.beginDay();
  }

  /** The game of today: a new one, or the one that has begun. Rejects when the database is away. */
  async open(userId: string): Promise<LeagueOpening> {
    let opening: LeagueOpening | undefined;
    // An opening that midnight has overtaken is begun again.
    while (opening === undefined) {
      if (this.isStopped) throw stopped();
      if (this.deps.clock() >= this.midnight) this.beginDay();
      opening = this.tables.standing(userId) ?? (await this.enter(userId));
    }
    return opening;
  }

  /**
   * `closed`: the table is being opened again, or there is none. What the account is told next, or `open`, says whether it counted.
   * Rejects when it can not be read how many hints the account has.
   */
  async command(userId: string, command: LeagueCommand): Promise<LeagueTableOutcome> {
    if (command.type !== "hint") return this.tables.command(userId, command);
    // Asked each time: a level bought in the middle of a game gives its hint at once.
    const perRound = hintsPerRound(await this.deps.listOwnedItems(userId));
    return this.tables.command(userId, { ...command, perRound });
  }

  /** Whether the account has a game here that is not over. */
  isPlaying(userId: string): boolean {
    return this.tables.has(userId);
  }

  /** The account has no device here any more. Its game waits as it is saved. */
  leave(userId: string): void {
    this.tables.close(userId);
  }

  /** Ends when nothing is read or written any more. */
  async stop(): Promise<void> {
    this.isStopped = true;
    this.timer.cancel();
    await this.tables.stop();
    await Promise.allSettled([this.telling, ...this.openings.values()]);
  }

  /** Two at once would read the run twice, and the later table could be made of what the first has already gone on from. */
  private enter(userId: string): Promise<LeagueOpening | undefined> {
    const underWay = this.openings.get(userId);
    if (underWay !== undefined) return underWay;
    const opening = this.read(userId).finally(() => this.openings.delete(userId));
    this.openings.set(userId, opening);
    return opening;
  }

  /** Nothing when the day was over before the run was read. */
  private async read(userId: string): Promise<LeagueOpening | undefined> {
    const { clock, store, tell, lightningOwners, eyeOwners } = this.deps;
    const now = clock();
    const day = league.dayOf(now);
    const place = await this.placeOf(userId, now);
    if (place.status !== "in") return place;
    const { groupId } = place;
    const game = await store.openDay(groupId, day);
    this.deps.dayOpened();
    const [lightning, eye] = await Promise.all([lightningOwners([userId]), eyeOwners([userId])]);
    const run = await store.openRun({ userId, day, groupId, lightning: lightning.has(userId), eye: eye.has(userId), startedAt: now });
    if (this.isStopped) throw stopped();
    if (league.dayOf(clock()) !== day) return undefined;
    const wasOpen = this.tables.has(userId);
    const standing = this.seat(run, game);
    if (wasOpen) tell(userId, standing);
    return standing;
  }

  /** With whom the account plays today. While the league is off nobody is given a place, and only who has begun today's game has one. */
  private async placeOf(userId: string, now: number): Promise<{ readonly status: "in"; readonly groupId: string } | Unopened> {
    const { store, isOn } = this.deps;
    if (isOn()) return store.join(userId, now);
    const run = await store.runOn(userId, league.dayOf(now));
    return run === undefined ? { status: "switched_off" } : { status: "in", groupId: run.groupId };
  }

  private seat(run: LeagueRun, game: LeagueDay): LeagueStanding {
    if (run.state === "playing") return this.tables.open(run, game);
    this.tables.close(run.userId);
    return over(run.day, run.state === "finished" ? run.points : undefined);
  }

  private beginDay(): void {
    const now = this.deps.clock();
    this.midnight = now - (now % DAY_MS) + DAY_MS;
    this.timer.schedule(this.midnight, () => this.beginDay());
    this.ended.push(...this.tables.closeBefore(league.dayOf(now)));
    this.telling = this.telling.then(() => this.endRuns());
  }

  /** The last move may have been saved in the moment of midnight, so what a run has brought is read once it can not change any more. */
  private async endRuns(): Promise<void> {
    const { clock, store, tell } = this.deps;
    const runs = [...this.ended];
    try {
      await store.expireRuns(clock());
      this.deps.dayBegan();
      for (const { userId, day, startedAt } of runs) {
        const group = await store.groupOf(userId, startedAt);
        if (this.isStopped) return;
        this.ended.shift();
        const me = group?.members.find((member) => member.userId === userId);
        if (me !== undefined) tell(userId, over(day, me.days.get(day)));
      }
      this.failures = 0;
    } catch (error) {
      if (this.isStopped) return;
      this.failures += 1;
      if (this.failures === 1) this.log(`[league] the games of the day before are not ended yet (${failureKind(error)})`);
      this.timer.schedule(Math.min(clock() + waitAfter(this.failures), this.midnight), () => this.beginDay());
    }
  }
}

const over = (day: string, points: number | undefined): LeagueStanding => ({ status: "over", day, ...(points === undefined ? {} : { points }) });
const stopped = (): Error => new Error("The league has stopped.");
