import { PLAIN_CREST } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop } from "../cup/wakeLoop.js";
import { lastSight, TeamStore } from "../storage/TeamStore.js";
import { utcDayKey } from "../time/utcDay.js";
import { Crests, drawCrest, type CrestStore } from "./crestImage.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { TeamService, type TeamServiceOptions } from "./TeamService.js";

export interface TeamsModule {
  /** What players do. */
  readonly service: TeamService;
  /** The pictures of their crests. */
  readonly crests: Crests;
  /** Resolves when the team that is being looked at and the crests that are being drawn are done: nothing here asks the database after it. */
  stop(): Promise<void>;
}

export interface MountTeamsOptions extends Omit<TeamServiceOptions, "crests"> {
  readonly pictures: CrestStore;
  /** A test gives its own, to draw nothing. */
  readonly draw?: typeof drawCrest;
  /** The loop that runs the rounds; a test gives its own to run them by hand. */
  readonly startLoop?: typeof startWakeLoop;
  readonly log: (line: string) => void;
}

const ROUND_MS = 60_000;
/** Nobody waits until the result of a game is written: so long after a day it can still come. */
const RESULTS_LATE_MS = 2 * 60_000;

/** Teams, as the server runs them. To be called before anybody can come (`TeamService.start`). */
export async function mountTeams(options: MountTeamsOptions): Promise<TeamsModule> {
  const { db, clock, onlineSince, arePayoutsOn, onBalance, log } = options;
  const start: ServerStart = { at: clock(), lastSightBefore: await lastSight(db) };
  const crests = new Crests({ store: options.pictures, draw: options.draw ?? drawCrest, clock, onFailure: (error) => log(`[teams] a crest could not be drawn: ${failureKind(error)}`) });
  const service = await TeamService.start({ ...options, crests });
  const awaySince = (now: number): number => absentSince(now, start);
  const rounds = new Rounds({
    store: new TeamStore(db, { onlineSince, absentSince: awaySince }),
    isAwayKnown: () => awaySince(clock()) !== -Infinity,
    arePayoutsOn,
    onBalance,
    clock,
    log
  });
  const loop = (options.startLoop ?? startWakeLoop)(() => rounds.round(), ROUND_MS, "teams");
  // It is there before the first team needs it. The server does not wait for it.
  void crests.draw(PLAIN_CREST);
  return {
    service,
    crests,
    stop: async () => {
      rounds.stop();
      await Promise.all([loop.stop(), crests.settled()]);
    }
  };
}

interface RoundsOptions extends Pick<TeamServiceOptions, "arePayoutsOn" | "onBalance"> {
  readonly store: TeamStore;
  /** Not just after a start (`absentSince`): a look at the leaders would change nothing then, and the next is a day later. */
  readonly isAwayKnown: () => boolean;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

/**
 * What is due in the teams without anybody pressing anything. The database alone says what that is, so whatever a server
 * leaves undone is done by the next one, and two may do it at once. Only which leaders were looked at today is remembered
 * here: after a start all of them are looked at again.
 */
class Rounds {
  private isStopped = false;
  /** The last day on which the leaders were looked at, and the teams whose turn is still to come on it. */
  private lookedOn = "";
  private readonly notLookedAt = new Set<string>();

  constructor(private readonly options: RoundsOptions) {}

  stop(): void {
    this.isStopped = true;
  }

  async round(): Promise<void> {
    const { store, clock } = this.options;
    const settled = (): number => clock() - RESULTS_LATE_MS;
    await this.each("closing the books of a day", () => store.withOpenDays(settled()), (teamId) => store.closeDays(teamId, settled()));
    await this.each("closing disbanded teams", () => store.dueToClose(clock()), (teamId) => this.closeDisbanded(teamId));
    await this.each("ending old requests", () => store.withOverdueRequests(clock()), (teamId) => store.expireRequests(teamId, clock()));
    await this.each("forgetting old applications", () => store.overApplications(clock()), (one) => store.forgetApplication(one, clock()));
    await this.each("looking who leads", () => this.teamsToLookAt(), (teamId) => this.lookAt(teamId));
  }

  /** One after another, for the games need the database too. One that fails holds up nothing else, and is due again in the next round. */
  private async each<Due>(what: string, findDue: () => Promise<readonly Due[]>, deed: (one: Due) => Promise<unknown>): Promise<void> {
    if (this.isStopped) return;
    const failed: unknown[] = [];
    const fail = (error: unknown): void => void failed.push(error);
    for (const one of (await findDue().catch(fail)) ?? []) {
      if (this.isStopped) break;
      await deed(one).catch(fail);
    }
    if (failed.length > 0) {
      this.options.log(`[teams] ${what} failed (${failed.length} x, ${failureKind(failed[0])}), and is tried again in the next round`);
    }
  }

  /** Its bank is paid out with it: while payouts are switched off it waits, and is due again in the next round. */
  private async closeDisbanded(teamId: string): Promise<void> {
    const { store, arePayoutsOn, onBalance, clock } = this.options;
    if (!arePayoutsOn()) return;
    (await store.closeDisbanded(teamId, clock())).forEach(({ userId, balance }) => onBalance(userId, balance));
  }

  private async teamsToLookAt(): Promise<readonly string[]> {
    const { store, isAwayKnown, clock } = this.options;
    const today = utcDayKey(clock());
    if (this.lookedOn !== today && isAwayKnown()) {
      (await store.openTeams()).forEach((teamId) => this.notLookedAt.add(teamId));
      this.lookedOn = today;
    }
    return [...this.notLookedAt];
  }

  private async lookAt(teamId: string): Promise<void> {
    await this.options.store.checkLeader(teamId, this.options.clock());
    this.notLookedAt.delete(teamId);
  }
}
