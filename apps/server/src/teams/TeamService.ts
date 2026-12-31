import { inviteCodeSchema, TEAM_CONFIG, type FreeName, type MyTeam, type TeamBehindLink, type TeamHistory, type TeamList, type TeamTable } from "@domino-poker/shared";

import type { ChatModerationService } from "../admin/ChatModerationService.js";
import type { AuthStore } from "../auth/AuthStore.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import type { ScriptRunner } from "../storage/script.js";
import {
  isGranted,
  lastSight,
  TeamStore,
  waitAfter,
  type Answer,
  type CallOffRefusal,
  type CoinRequest,
  type Decline,
  type Deposit,
  type Deposited,
  type DepositRefusal,
  type Done,
  type Founded,
  type FoundRefusal,
  type Gift,
  type GiftRefusal,
  type Grant,
  type Granted,
  type GrantRefusal,
  type HandOver,
  type HandOverRefusal,
  type Invested,
  type InvestRefusal,
  type JoinRefusal,
  type KeepRefusal,
  type Leadership,
  type Left,
  type LeaveRefusal,
  type NewTeam,
  type Presence,
  type RatedTeam,
  type Removal,
  type Removed,
  type RemoveRefusal,
  type Requested,
  type RequestRefusal
} from "../storage/TeamStore.js";
import { DAY_MS } from "../time/utcDay.js";
import type { Crests } from "./crestImage.js";
import { looksOf } from "./matesLooks.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { teamName, teamTag, type CheckedName, type NameRefusal } from "./teamName.js";
import type { Happened } from "./TeamNews.js";
import { toMember, toNobodysMember, toPage, toStranger, toTable } from "./teamView.js";

/** What a player wishes for: the name and the tag as they typed them. */
export interface TeamWish extends Pick<NewTeam, "pressId" | "crest"> {
  readonly name: string;
  readonly tag: string;
}

interface Progress {
  /** Never more than `needed`. */
  readonly done: number;
  readonly needed: number;
}

/** How far an account is with what it needs before it can put coins into a bank or a crystal. What is done stays done. */
export interface Trust {
  /** Since it registered. */
  readonly days: Progress;
  /** Played to the end at the server's own tables: a script can report games against bots, but not sit there. */
  readonly games: Progress;
}

/** Nothing was moved: at least one of the two is not done yet. */
export interface NotReady {
  readonly notReady: Trust;
}

/** Switched off are payouts (`teamPayouts`): no coins leave a bank for a purse; or the crystal (`crystal`): it takes none. */
export type SwitchedOff = "switched_off";

export interface TeamServiceOptions {
  readonly db: ScriptRunner;
  readonly crests: Pick<Crests, "prepare">;
  readonly accounts: Pick<AuthStore, "getUserById"> & Pick<FinishedGamesStore, "countServerGames">;
  /** The words the chat masks: no team is called by one, and nobody is told one as a reason. */
  readonly words: Pick<ChatModerationService, "list" | "filter">;
  /** An account has other coins than before: every page of it is told. */
  readonly onBalance: (userId: string, balance: number) => void;
  /** The account has founded a team, which may have earned it something. A press sent again tells it again. */
  readonly onFounded: (userId: string) => void;
  /** Something in a team is not as it was: its members are told, and whoever else it concerns. */
  readonly tell: (what: Happened) => void;
  /** The switch `teamPayouts`. */
  readonly arePayoutsOn: () => boolean;
  /** The switch `crystal`. */
  readonly isCrystalOn: () => boolean;
  readonly onlineSince: Presence["onlineSince"];
  readonly clock: () => number;
}

/** Rows of the books on one page. */
const HISTORY_PAGE = 30;
/** How old the table of the teams may be. */
const TABLE_KEPT_MS = 60_000;

/** What the players of teams do and read. Who may do it, and what becomes of the coins, is `TeamStore`'s. */
export class TeamService {
  private readonly teams: TeamStore;
  private kept: { readonly at: number; readonly teams: Promise<readonly RatedTeam[]> } | undefined;

  /** To be called before anybody can come: whoever comes is written down as seen, and hides when anybody was seen before the server started. */
  static async start(options: TeamServiceOptions): Promise<TeamService> {
    return new TeamService(options, { at: options.clock(), lastSightBefore: await lastSight(options.db) });
  }

  private constructor(private readonly options: TeamServiceOptions, private readonly startedAt: ServerStart) {
    this.teams = new TeamStore(options.db, { onlineSince: options.onlineSince, absentSince: (now) => absentSince(now, startedAt), isCrystalOn: options.isCrystalOn });
  }

  /** All the page of Teams opens with. Whoever opens it as a member has it looked at who leads, too. */
  async mine(userId: string): Promise<MyTeam> {
    const { clock, arePayoutsOn, isCrystalOn } = this.options;
    const now = clock();
    const read = () => this.teams.ownTeam(userId, now);
    const found = await read();
    const team = found === undefined || (await this.isLedWell(found, now)) ? found : await read();
    if (team === undefined) return toNobodysMember(await this.teams.departureOf(userId), await this.teams.applicationsOf(userId, now));
    const trust = await this.trustOf(userId);
    const depositNeeds = trust === "gone" || isTrusted(trust) ? null : trust;
    const looks = await looksOf(this.options.db, team.teamId, now);
    const rank = await this.teams.rankOf(team.teamId, now);
    return toMember(team, userId, { rank, now, absentSince: absentSince(now, this.startedAt), arePayoutsOn: arePayoutsOn(), isCrystalOn: isCrystalOn(), depositNeeds, looks });
  }

  /** The teams one can join. */
  async list(userId: string): Promise<TeamList> {
    const now = this.options.clock();
    const teams = await this.teams.toJoin(TEAM_CONFIG.listedTeams, now);
    const wait = waitAfter(await this.teams.departureOf(userId), now);
    return { teams: teams.map((team) => toStranger(team, wait)), isAnyTeam: teams.length > 0 || (await this.teams.isAnyTeam()), joinAnotherFrom: wait?.until ?? null };
  }

  /** The team a leader's link leads to. `userId`: `undefined` is a guest. */
  async behindLink(code: string, userId: string | undefined): Promise<TeamBehindLink> {
    const now = this.options.clock();
    const team = inviteCodeSchema.safeParse(code).success ? await this.teams.byInvite(code, now) : undefined;
    if (team === undefined) return { team: null };
    return { team: toStranger(team, userId === undefined ? null : waitAfter(await this.teams.departureOf(userId), now)) };
  }

  /** `userId`: `undefined` is a guest. */
  async table(userId: string | undefined): Promise<TeamTable> {
    const now = this.options.clock();
    return toTable(await this.ranked(now), TEAM_CONFIG.listedTeams, userId === undefined ? undefined : await this.teams.ownTeam(userId, now));
  }

  /** Every team in the table. It is made in one go and kept for a minute, for everybody who asks. */
  private ranked(now: number): Promise<readonly RatedTeam[]> {
    if (this.kept !== undefined && now - this.kept.at < TABLE_KEPT_MS) return this.kept.teams;
    const made = { at: now, teams: this.teams.weekTable(Number.POSITIVE_INFINITY, now) };
    this.kept = made;
    made.teams.catch(() => {
      if (this.kept === made) this.kept = undefined;
    });
    return made.teams;
  }

  /** The books of the bank of the team the account is in, the newest page first. `before`: the `next` of the page before. */
  async history(userId: string, before?: number): Promise<TeamHistory | "not_member"> {
    const rows = await this.teams.history(userId, HISTORY_PAGE + 1, before);
    if (rows.length === 0 && !(await this.teams.isMember(userId))) return "not_member";
    return toPage(rows, HISTORY_PAGE);
  }

  /** Whether a team could be founded with this name and this tag, as they are typed. What is `null` is not asked. */
  async free(name: string | null, tag: string | null): Promise<FreeName> {
    const blocked = this.options.words.list();
    const [asName, asTag] = [name === null ? undefined : teamName(name, blocked), tag === null ? undefined : teamTag(tag, blocked)];
    const taken = await this.teams.taken(keyOf(asName), keyOf(asTag));
    return {
      ...(asName && { name: asName.ok ? (taken.name ? "name_taken" : "free") : `name_${asName.error}` }),
      ...(asTag && { tag: asTag.ok ? (taken.tag ? "tag_taken" : "free") : `tag_${asTag.error}` })
    };
  }

  /** A member has come. Just after a start nothing is looked at: it can not be told yet who is away, and once it can, all teams are looked at. */
  async cameOnline(userId: string): Promise<void> {
    const now = this.options.clock();
    if (absentSince(now, this.startedAt) === -Infinity) return;
    const team = await this.teams.leadership(userId, now);
    if (team !== undefined) await this.isLedWell(team, now);
  }

  /**
   * An account was banned. Also a team it does not lead is looked at once it is held: at this moment it may be handed to it.
   * The team is told in any case: what its crystal opens is not the account's any more, at any table of any server.
   */
  async wasBanned(userId: string): Promise<void> {
    const team = await this.teams.leadership(userId, this.options.clock());
    if (team === undefined) return;
    this.options.tell({ teamId: team.teamId });
    await this.checkLeader(team.teamId);
  }

  /** False: somebody else leads the team from now on, or it is gone. Nothing is written or locked where nothing changes. */
  private async isLedWell(team: Leadership, now: number): Promise<boolean> {
    if (this.teams.isLedWell(team, now)) return true;
    await this.checkLeader(team.teamId);
    return false;
  }

  /** The others in the account's team. */
  matesOf(userId: string): Promise<readonly string[]> {
    return this.teams.mates(userId);
  }

  async sawEnding(userId: string, at: number): Promise<void> {
    await this.teams.sawEnding(userId, at);
    this.options.tell({ outside: [userId] });
  }

  async sawIncome(userId: string, teamId: string, day: string): Promise<void> {
    await this.teams.sawIncome(userId, teamId, day);
    this.options.tell({ outside: [userId] });
  }

  async sawLevel(userId: string, teamId: string, level: number): Promise<void> {
    await this.teams.sawLevel(userId, teamId, level);
    this.options.tell({ outside: [userId] });
  }

  async found(founderId: string, wish: TeamWish): Promise<Founded | FoundRefusal | `${"name" | "tag"}_${NameRefusal}`> {
    const { words, clock, onBalance, onFounded, crests } = this.options;
    const name = teamName(wish.name, words.list());
    if (!name.ok) return `name_${name.error}`;
    const tag = teamTag(wish.tag, words.list());
    if (!tag.ok) return `tag_${tag.error}`;
    const asked = await this.teams.askedBy(founderId);
    const answer = await this.teams.found({ founderId, pressId: wish.pressId, name, tag, crest: wish.crest }, clock());
    if (typeof answer === "string") return answer;
    if (answer.isNew) this.tellOfMember(answer.teamId, founderId, asked);
    // Also after a press that is only repeated: the answer to the first may have been lost before anybody was told.
    onBalance(founderId, answer.balance);
    onFounded(founderId);
    // The team stands and is paid for, with or without a picture. Not after a repeated press: it could name any other crest.
    if (answer.isNew) await crests.prepare(wish.crest);
    return answer;
  }

  async leave(userId: string, teamId: string): Promise<Left | LeaveRefusal> {
    const answer = await this.teams.leave(userId, teamId, this.options.clock());
    if (answer !== "not_member") this.options.tell({ teamId, moved: [userId] });
    return answer;
  }

  checkLeader(teamId: string): Promise<Done | "gone"> {
    return this.telling({ teamId }, this.teams.checkLeader(teamId, this.options.clock()));
  }

  handOver(handOver: HandOver): Promise<Done | HandOverRefusal> {
    return this.telling({ teamId: handOver.teamId }, this.teams.handOver(handOver, this.options.clock()));
  }

  disband(leaderId: string, teamId: string): Promise<Done | "not_leader"> {
    return this.telling({ teamId }, this.teams.disband(leaderId, teamId, this.options.clock()));
  }

  callOff(leaderId: string, teamId: string): Promise<Done | CallOffRefusal> {
    return this.telling({ teamId }, this.teams.callOff(leaderId, teamId, this.options.clock()));
  }

  /** Who had disbanded the team is out of it with that, and hears so. */
  keep(userId: string, teamId: string): Promise<Done | KeepRefusal> {
    return this.telling({ teamId }, this.teams.keep(userId, teamId, this.options.clock()));
  }

  apply(userId: string, teamId: string): Promise<Done | JoinRefusal> {
    return this.telling({ teamId, applicant: userId, outside: [userId] }, this.teams.apply(userId, teamId, this.options.clock()));
  }

  cancelApplication(userId: string, teamId: string): Promise<Done | "gone"> {
    return this.telling({ teamId, outside: [userId] }, this.teams.cancelApplication(userId, teamId));
  }

  async letIn(answer: Answer): Promise<Done | JoinRefusal | "not_leader"> {
    const { teamId, applicantId } = answer;
    const asked = await this.teams.askedBy(applicantId);
    const done = await this.teams.letIn(answer, this.options.clock());
    if (typeof done === "object" && done.isNew) this.tellOfMember(teamId, applicantId, asked);
    return done;
  }

  refuse(answer: Answer): Promise<Done | "gone" | "not_leader"> {
    return this.telling({ teamId: answer.teamId, outside: [answer.applicantId] }, this.teams.refuse(answer, this.options.clock()));
  }

  /** `reason`: as the leader typed it, at most `reasonLength`; nothing but spaces is none. Who is removed is paid a share, so the switch holds it too. */
  async remove({ reason, ...removal }: Removal): Promise<Pick<Removed, "share"> | RemoveRefusal | SwitchedOff> {
    const { arePayoutsOn, clock, onBalance } = this.options;
    if (!arePayoutsOn()) return "switched_off";
    const answer = await this.teams.remove({ ...removal, reason: this.masked(reason) || null }, clock());
    if (typeof answer === "string") return answer;
    this.options.tell({ teamId: removal.teamId, moved: [removal.memberId] });
    if (answer.share > 0) onBalance(removal.memberId, answer.balance);
    return { share: answer.share };
  }

  async trustOf(userId: string): Promise<Trust | "gone"> {
    const { accounts, clock } = this.options;
    const account = await accounts.getUserById(userId);
    if (account === undefined) return "gone";
    const { trustDays, trustGames } = TEAM_CONFIG;
    return { days: progress(Math.floor((clock() - account.createdAt) / DAY_MS), trustDays), games: progress(await accounts.countServerGames(userId), trustGames) };
  }

  /** Puts coins of a member into the bank of their team, as many as they like, once the account is trusted. */
  deposit(deposit: Deposit): Promise<Deposited | DepositRefusal | NotReady> {
    return this.taking(deposit, (now) => this.teams.deposit(deposit, now));
  }

  /** The same into its crystal, which gives nothing back and takes no more than it lacks. */
  async invest(coins: Deposit): Promise<Invested | InvestRefusal | NotReady | SwitchedOff> {
    if (!this.options.isCrystalOn()) return "switched_off";
    return this.taking(coins, (now) => this.teams.invest(coins, now));
  }

  /** Takes coins of a member for their team, whatever becomes of them there, once the account is trusted. */
  private async taking<Taken extends Deposited | DepositRefusal | InvestRefusal>({ userId, teamId }: Deposit, take: (now: number) => Promise<Taken>): Promise<Taken | "gone" | NotReady> {
    const trust = await this.trustOf(userId);
    if (trust === "gone") return "gone";
    if (!isTrusted(trust)) return { notReady: trust };
    const answer = await take(this.options.clock());
    if (typeof answer === "string") return answer;
    // Also after a repeated press, as with `found`.
    this.options.onBalance(userId, answer.balance);
    if (answer.isNew) this.options.tell({ teamId });
    return answer;
  }

  /** Asks the leader for coins. `reason`: as the member typed it, at least one character and at most `reasonLength`. */
  async request({ reason, ...wish }: CoinRequest): Promise<Requested | RequestRefusal | "invalid_reason"> {
    const characters = [...reason.trim()].length;
    if (characters === 0 || characters > TEAM_CONFIG.reasonLength) return "invalid_reason";
    return this.telling({ teamId: wish.teamId }, this.teams.request({ ...wish, reason: this.masked(reason) }, this.options.clock()));
  }

  cancelRequest(userId: string, teamId: string, requestId: string): Promise<Done | "gone"> {
    return this.telling({ teamId, ended: [requestId] }, this.teams.cancelRequest(userId, teamId, requestId, this.options.clock()));
  }

  /** `answer`: as the reason of `remove`. */
  decline({ answer, ...refusal }: Decline): Promise<Done | "gone" | "not_leader"> {
    const ended = [refusal.requestId];
    return this.telling({ teamId: refusal.teamId, ended }, this.teams.decline({ ...refusal, answer: this.masked(answer) || null }, this.options.clock()));
  }

  /** Pays requests, one or all that wait. */
  grant(approval: Grant): Promise<Done | GrantRefusal | SwitchedOff> {
    const ended = approval.items.map(({ requestId }) => requestId);
    return this.payOut({ teamId: approval.teamId, ended }, () => this.teams.grant(approval, this.options.clock()));
  }

  /** Gives coins to a member who has not asked, or to each member the same. */
  give(gift: Gift): Promise<Done | GiftRefusal | SwitchedOff> {
    return this.payOut({ teamId: gift.teamId }, () => this.teams.give(gift, this.options.clock()));
  }

  /** What the members have now is told to their own pages, and not to the leader. */
  private async payOut<Refusal extends GrantRefusal | GiftRefusal>(what: Happened, deed: () => Promise<Granted | Refusal>): Promise<Done | Refusal | SwitchedOff> {
    const { arePayoutsOn, onBalance } = this.options;
    if (!arePayoutsOn()) return "switched_off";
    const answer = await deed();
    if (!isGranted(answer)) return answer;
    const isNew = answer.paid.length > 0;
    if (isNew) this.options.tell(what);
    answer.paid.forEach(({ userId, balance }) => onBalance(userId, balance));
    return { isNew };
  }

  /** The answer of a deed. If something was done now, `what` is told. */
  private async telling<Answer extends Done | string>(what: Happened, deed: Promise<Answer>): Promise<Answer> {
    const answer = await deed;
    if (typeof answer !== "string" && answer.isNew) this.options.tell(what);
    return answer;
  }

  /** Somebody is in a team now. `asked`: the teams they had asked before: none of them has them to answer any more. */
  private tellOfMember(teamId: string, userId: string, asked: readonly string[]): void {
    this.options.tell({ teamId, moved: [userId] });
    asked.filter((other) => other !== teamId).forEach((other) => this.options.tell({ teamId: other }));
  }

  /** What a player typed, as others read it. */
  private masked(text: string | null): string {
    return this.options.words.filter(text?.trim() ?? "");
  }

  async sawRefusal(userId: string, teamId: string): Promise<void> {
    await this.teams.sawRefusal(userId, teamId);
    this.options.tell({ outside: [userId] });
  }
}

const progress = (done: number, needed: number): Progress => ({ done: Math.min(done, needed), needed });
const isDone = ({ done, needed }: Progress): boolean => done >= needed;
const isTrusted = ({ days, games }: Trust): boolean => isDone(days) && isDone(games);

const keyOf = (checked: CheckedName | undefined): string | null => (checked?.ok === true ? checked.key : null);
