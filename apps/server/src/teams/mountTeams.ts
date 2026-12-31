import { PLAIN_CREST, type social } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop } from "../cup/wakeLoop.js";
import type { SocialHub } from "../social/SocialHub.js";
import { LetterStore } from "../storage/LetterStore.js";
import { TeamChatStore } from "../storage/TeamChatStore.js";
import { lastSight, TeamStore, type Farewell, type Presence } from "../storage/TeamStore.js";
import { VerdictStore } from "../storage/VerdictStore.js";
import { DAY_MS } from "../time/utcDay.js";
import { Crests, drawCrest, type CrestStore } from "./crestImage.js";
import { LeaderMails, type LeaderMailOptions } from "./leaderMail.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { TeamChat } from "./TeamChat.js";
import { TeamHouse } from "./TeamHouse.js";
import { TeamNews, type TeamNewsOptions } from "./TeamNews.js";
import { TeamService, type TeamServiceOptions } from "./TeamService.js";
import type { WornCrests } from "./WornCrests.js";

export interface TeamsModule {
  /** What players do. */
  readonly service: TeamService;
  /** What they say to each other. */
  readonly chat: TeamChat;
  /** The pictures of their crests. */
  readonly crests: Crests;
  /** What the admin sees of them, and can mend. */
  readonly house: TeamHouse;
  /** What waits for an account that has just come (`SocialHubOptions.teamWaits`). */
  waits(userId: string): Promise<social.TeamUnread>;
  /** An account has come, or has gone (`SocialHubOptions.onVisit`). */
  visited(userId: string): void;
  /** An account has just been banned: if it leads a team, another does from now on. Nobody waits for it, and what fails is made good in the next round. */
  banned(userId: string): void;
  /** With this an account leaves its team as it is deleted (`AccountDeletion`), and the teams hear of it. */
  farewellTo(userId: string): Farewell;
  /** Resolves when all that has happened so far is told. */
  settled(): Promise<void>;
  /** Resolves when the team that is being looked at, the news that are being told and the crests that are being drawn are done: nothing here asks the database after it. */
  stop(): Promise<void>;
}

export interface MountTeamsOptions extends Omit<TeamServiceOptions, "crests" | "tell" | "onlineSince">, Pick<TeamNewsOptions, "wire"> {
  readonly pictures: CrestStore;
  /** Who is here, and the way to their pages. */
  readonly hub: Pick<SocialHub, "onlineSince"> & TeamNewsOptions["hub"];
  /** Whoever shows a player asks it for their crest. It is started here, and told of every change. */
  readonly worn: WornCrests;
  /** A test gives its own, to draw nothing. */
  readonly draw?: typeof drawCrest;
  /** The mails to leaders who are away; without a mail service there are none. */
  readonly leaderMail?: LeaderMailOptions | undefined;
  /** The loop that runs the rounds; a test gives its own to run them by hand. */
  readonly startLoop?: typeof startWakeLoop;
  readonly log: (line: string) => void;
}

const ROUND_MS = 60_000;
/** Nobody waits until the result of a game is written: so long after a day it can still come. */
const RESULTS_LATE_MS = 2 * 60_000;
const HOUR_MS = DAY_MS / 24;
/** So long a player can read what the Match Analyst found in a game of theirs. The numbers of the game stay. */
const FINDINGS_KEPT_MS = 30 * DAY_MS;

/** Teams, as the server runs them. To be called before anybody can come (`TeamService.start`). */
export async function mountTeams(options: MountTeamsOptions): Promise<TeamsModule> {
  const { db, clock, hub, words, worn, wire, arePayoutsOn, isCrystalOn, log } = options;
  // A page at a table hears it on the line of the games; one in the lobby has the social line alone.
  const onBalance = (userId: string, balance: number): void => {
    options.onBalance(userId, balance);
    hub.toUser(userId, { type: "SOCIAL_COINS", balance });
  };
  const onlineSince = (userId: string): number | undefined => hub.onlineSince(userId);
  const start: ServerStart = { at: clock(), lastSightBefore: await lastSight(db) };
  const crests = new Crests({ store: options.pictures, draw: options.draw ?? drawCrest, clock, onFailure: (error) => log(`[teams] a crest could not be drawn: ${failureKind(error)}`) });
  const awaySince = (now: number): number => absentSince(now, start);
  const presence: Presence = { onlineSince, absentSince: awaySince, isCrystalOn };
  const [store, lines] = [new TeamStore(db, presence), new TeamChatStore(db)];
  await worn.start();
  const news = new TeamNews({ teams: store, chat: lines, hub, worn, wire, clock, log });
  const tell = news.tell.bind(news);
  const service = await TeamService.start({ ...options, crests, onlineSince, tell, onBalance });
  const rounds = new Rounds({
    store,
    chat: lines,
    verdicts: new VerdictStore(db),
    letters: new LetterStore(db),
    service,
    mails: options.leaderMail && new LeaderMails({ ...options.leaderMail, store, clock, log }),
    tell,
    worn,
    isAwayKnown: () => awaySince(clock()) !== -Infinity,
    arePayoutsOn,
    isCrystalOn,
    onBalance,
    clock,
    log
  });
  const loop = (options.startLoop ?? startWakeLoop)(() => rounds.round(), ROUND_MS, "teams");
  // It is there before the first team needs it. The server does not wait for it.
  void crests.draw(PLAIN_CREST);
  return {
    service,
    chat: new TeamChat({ store: lines, words, news, clock }),
    crests,
    house: new TeamHouse({ db, store, crests, words, tell, clock }),
    waits: (userId) => news.comes(userId),
    visited: (userId) => {
      if (hub.isOnline(userId)) news.later("looking who leads the team of somebody who came", () => service.cameOnline(userId));
      else news.goes(userId);
    },
    banned: (userId) => news.later("looking who leads the team of somebody who was banned", () => service.wasBanned(userId)),
    farewellTo: (userId) => ({ ...presence, now: clock(), changed: (teamId) => tell({ teamId, moved: [userId] }) }),
    settled: () => news.settled(),
    stop: async () => {
      rounds.stop();
      await Promise.all([loop.stop(), crests.settled(), news.stop(), worn.stop()]);
    }
  };
}

interface RoundsOptions extends Pick<TeamServiceOptions, "arePayoutsOn" | "isCrystalOn" | "onBalance" | "tell"> {
  readonly store: TeamStore;
  readonly chat: TeamChatStore;
  readonly verdicts: Pick<VerdictStore, "forgetFindings">;
  readonly letters: Pick<LetterStore, "clearMeetings" | "clearLetters" | "clearReports">;
  readonly service: Pick<TeamService, "checkLeader">;
  readonly worn: Pick<WornCrests, "missed" | "look">;
  readonly mails: LeaderMails | undefined;
  /** Not just after a start (`absentSince`): a look at the leaders would change nothing then, and the next is a day later. */
  readonly isAwayKnown: () => boolean;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

/**
 * What is due in the teams without anybody pressing anything. The database alone says what that is, so whatever a server
 * leaves undone is done by the next one, and two may do it at once. Only what was done of the things that are done once a
 * day or once an hour is remembered here: after a start they are done again.
 */
class Rounds {
  private isStopped = false;
  /** The running week has its teams. Only a start can find one without: each Monday they are written down as its first books are closed. */
  private hasWeek = false;
  private readonly leaders: Once;
  private readonly oldLines: Once;
  private readonly oldFindings: Once;
  private readonly oldLetters: Once;
  private readonly oldReports: Once;
  private readonly oldMeetings: Once;

  constructor(private readonly options: RoundsOptions) {
    const { store, chat, verdicts, letters, service, clock } = options;
    const all = async () => ["all"];
    this.leaders = new Once(DAY_MS, () => store.openTeams(), (teamId) => service.checkLeader(teamId));
    this.oldLines = new Once(DAY_MS, () => chat.withOldLines(clock()), (teamId) => chat.forgetOldLines(teamId, clock()));
    this.oldFindings = new Once(DAY_MS, all, () => verdicts.forgetFindings(clock() - FINDINGS_KEPT_MS));
    this.oldLetters = new Once(DAY_MS, all, () => letters.clearLetters(clock()));
    this.oldReports = new Once(DAY_MS, all, () => letters.clearReports(clock()));
    this.oldMeetings = new Once(HOUR_MS, all, () => letters.clearMeetings(clock()));
  }

  stop(): void {
    this.isStopped = true;
  }

  async round(): Promise<void> {
    const { store, service, worn, mails, isAwayKnown, clock, tell } = this.options;
    const settled = (): number => clock() - RESULTS_LATE_MS;
    await this.each("closing the books of a day", () => store.withOpenDays(settled()), async (teamId) => {
      const { isNew, income } = await store.closeDays(teamId, settled());
      if (isNew || income > 0) tell({ teamId, isPaid: income > 0 });
    });
    await this.each("giving the week its teams", async () => (this.hasWeek ? [] : [settled()]), async (at) => {
      await store.keepTeamsOfNow(at);
      this.hasWeek = true;
    });
    await this.each("closing disbanded teams", () => store.dueToClose(clock()), (teamId) => this.closeDisbanded(teamId));
    await this.each("ending old requests", () => store.withOverdueRequests(clock()), async (teamId) => {
      const ended = await store.expireRequests(teamId, clock());
      if (ended.length > 0) tell({ teamId, ended });
    });
    await this.each("ending old applications", () => store.overApplications(clock()), async (one) => {
      await store.endApplication(one, clock());
      tell({ teamId: one.teamId, outside: [one.userId] });
    });
    await this.each("replacing leaders who are banned or gone", () => store.withoutLeader(clock()), (teamId) => service.checkLeader(teamId));
    const now = clock();
    await this.each("looking who leads", async () => (isAwayKnown() ? this.leaders.due(now) : []), (teamId) => this.leaders.do(teamId));
    await this.each("forgetting old lines", () => this.oldLines.due(now), (teamId) => this.oldLines.do(teamId));
    // What the Analyst found and what is old in the letters are not of the teams, but this is the loop that has what is due now and then. No switch stops a clean-up.
    await this.each("forgetting old findings of the Analyst", () => this.oldFindings.due(now), (all) => this.oldFindings.do(all));
    await this.each("forgetting old letters", () => this.oldLetters.due(now), (all) => this.oldLetters.do(all));
    await this.each("forgetting old reports", () => this.oldReports.due(now), (all) => this.oldReports.do(all));
    await this.each("forgetting who met long ago", () => this.oldMeetings.due(now), (all) => this.oldMeetings.do(all));
    await this.each("looking again what crest is worn", async () => worn.missed(), (teamId) => worn.look(teamId));
    // Last, for they wait for another service: all else of this round is done by then.
    if (mails !== undefined && isAwayKnown()) await this.each("looking which leaders are to be written to", () => mails.due(), (teamId) => mails.write(teamId));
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

  /**
   * Its bank is paid out with it: while payouts are switched off it waits, and is due again in the next round. So it does while
   * the crystal is: what that owes for the last days has to be in the bank before it is shared.
   */
  private async closeDisbanded(teamId: string): Promise<void> {
    const { store, arePayoutsOn, isCrystalOn, onBalance, clock, tell } = this.options;
    if (!arePayoutsOn() || !isCrystalOn()) return;
    const members = await store.hearers(teamId, clock());
    const paid = await store.closeDisbanded(teamId, clock());
    tell({ teamId, moved: members.map(({ userId }) => userId) });
    paid.forEach(({ userId, balance }) => onBalance(userId, balance));
  }
}

/** What is done once in every `period`, a day or an hour of UTC, for each of the teams, or whatever else, that `findAll` finds then. Those whose turn has not come yet, or for which it failed, stay due. */
class Once {
  private foundIn = -1;
  private readonly left = new Set<string>();

  constructor(private readonly period: number, private readonly findAll: () => Promise<readonly string[]>, private readonly deed: (one: string) => Promise<unknown>) {}

  async due(now: number): Promise<readonly string[]> {
    const current = Math.floor(now / this.period);
    if (this.foundIn !== current) {
      (await this.findAll()).forEach((one) => this.left.add(one));
      this.foundIn = current;
    }
    return [...this.left];
  }

  async do(one: string): Promise<void> {
    await this.deed(one);
    this.left.delete(one);
  }
}
