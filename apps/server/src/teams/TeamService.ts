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
  type JoinRefusal,
  type KeepRefusal,
  type Left,
  type LeaveRefusal,
  type NewTeam,
  type Presence,
  type Removal,
  type Removed,
  type RemoveRefusal,
  type Requested,
  type RequestRefusal
} from "../storage/TeamStore.js";
import { DAY_MS } from "../time/utcDay.js";
import type { Crests } from "./crestImage.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { teamName, teamTag, type CheckedName, type NameRefusal } from "./teamName.js";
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

/** Payouts are switched off (`teamPayouts`): no coins leave a bank for a purse. */
export type SwitchedOff = "switched_off";

export interface TeamServiceOptions {
  readonly db: ScriptRunner;
  readonly crests: Pick<Crests, "prepare">;
  readonly accounts: Pick<AuthStore, "getUserById"> & Pick<FinishedGamesStore, "countServerGames">;
  /** The words the chat masks: no team is called by one, and nobody is told one as a reason. */
  readonly words: Pick<ChatModerationService, "list" | "filter">;
  /** An account has other coins than before: every page of it is told. */
  readonly onBalance: (userId: string, balance: number) => void;
  /** The switch `teamPayouts`. */
  readonly arePayoutsOn: () => boolean;
  readonly onlineSince: Presence["onlineSince"];
  readonly clock: () => number;
}

/** Rows of the books on one page. */
const HISTORY_PAGE = 30;

/** What the players of teams do and read. Who may do it, and what becomes of the coins, is `TeamStore`'s. */
export class TeamService {
  private readonly teams: TeamStore;

  /** To be called before anybody can come: whoever comes is written down as seen, and hides when anybody was seen before the server started. */
  static async start(options: TeamServiceOptions): Promise<TeamService> {
    return new TeamService(options, { at: options.clock(), lastSightBefore: await lastSight(options.db) });
  }

  private constructor(private readonly options: TeamServiceOptions, private readonly startedAt: ServerStart) {
    this.teams = new TeamStore(options.db, { onlineSince: options.onlineSince, absentSince: (now) => absentSince(now, startedAt) });
  }

  /** All the page of Teams opens with. Whoever opens it as a member has it looked at who leads, too. */
  async mine(userId: string): Promise<MyTeam> {
    const { clock, arePayoutsOn } = this.options;
    const now = clock();
    const team = await this.teams.ownTeam(userId, now);
    if (team === undefined) return toNobodysMember(await this.teams.departureOf(userId), await this.teams.applicationsOf(userId, now));
    const trust = await this.trustOf(userId);
    const depositNeeds = trust === "gone" || isTrusted(trust) ? null : trust;
    return toMember(team, userId, { now, absentSince: absentSince(now, this.startedAt), arePayoutsOn: arePayoutsOn(), depositNeeds });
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

  async table(): Promise<TeamTable> {
    return toTable(await this.teams.ranked(TEAM_CONFIG.listedTeams, this.options.clock()));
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

  sawEnding(userId: string, at: number): Promise<void> {
    return this.teams.sawEnding(userId, at);
  }

  async found(founderId: string, wish: TeamWish): Promise<Founded | FoundRefusal | `${"name" | "tag"}_${NameRefusal}`> {
    const { words, clock, onBalance, crests } = this.options;
    const name = teamName(wish.name, words.list());
    if (!name.ok) return `name_${name.error}`;
    const tag = teamTag(wish.tag, words.list());
    if (!tag.ok) return `tag_${tag.error}`;
    const answer = await this.teams.found({ founderId, pressId: wish.pressId, name, tag, crest: wish.crest }, clock());
    if (typeof answer === "string") return answer;
    // Also after a press that is only repeated: the answer to the first may have been lost before anybody was told.
    onBalance(founderId, answer.balance);
    // The team stands and is paid for, with or without a picture. Not after a repeated press: it could name any other crest.
    if (answer.isNew) await crests.prepare(wish.crest);
    return answer;
  }

  leave(userId: string, teamId: string): Promise<Left | LeaveRefusal> {
    return this.teams.leave(userId, teamId, this.options.clock());
  }

  checkLeader(teamId: string): Promise<Done | "gone"> {
    return this.teams.checkLeader(teamId, this.options.clock());
  }

  handOver(handOver: HandOver): Promise<Done | HandOverRefusal> {
    return this.teams.handOver(handOver, this.options.clock());
  }

  disband(leaderId: string, teamId: string): Promise<Done | "not_leader"> {
    return this.teams.disband(leaderId, teamId, this.options.clock());
  }

  callOff(leaderId: string, teamId: string): Promise<Done | CallOffRefusal> {
    return this.teams.callOff(leaderId, teamId, this.options.clock());
  }

  keep(userId: string, teamId: string): Promise<Done | KeepRefusal> {
    return this.teams.keep(userId, teamId, this.options.clock());
  }

  apply(userId: string, teamId: string): Promise<Done | JoinRefusal> {
    return this.teams.apply(userId, teamId, this.options.clock());
  }

  cancelApplication(userId: string, teamId: string): Promise<Done | "gone"> {
    return this.teams.cancelApplication(userId, teamId);
  }

  letIn(answer: Answer): Promise<Done | JoinRefusal | "not_leader"> {
    return this.teams.letIn(answer, this.options.clock());
  }

  refuse(answer: Answer): Promise<Done | "gone" | "not_leader"> {
    return this.teams.refuse(answer, this.options.clock());
  }

  /** `reason`: as the leader typed it, at most `reasonLength`; nothing but spaces is none. Who is removed is paid a share, so the switch holds it too. */
  async remove({ reason, ...removal }: Removal): Promise<Pick<Removed, "share"> | RemoveRefusal | SwitchedOff> {
    const { arePayoutsOn, clock, onBalance } = this.options;
    if (!arePayoutsOn()) return "switched_off";
    const answer = await this.teams.remove({ ...removal, reason: this.masked(reason) || null }, clock());
    if (typeof answer === "string") return answer;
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
  async deposit(deposit: Deposit): Promise<Deposited | DepositRefusal | NotReady> {
    const { clock, onBalance } = this.options;
    const trust = await this.trustOf(deposit.userId);
    if (trust === "gone") return "gone";
    if (!isTrusted(trust)) return { notReady: trust };
    const answer = await this.teams.deposit(deposit, clock());
    // Also after a repeated press, as with `found`.
    if (typeof answer !== "string") onBalance(deposit.userId, answer.balance);
    return answer;
  }

  /** Asks the leader for coins. `reason`: as the member typed it, at least one character and at most `reasonLength`. */
  async request({ reason, ...wish }: CoinRequest): Promise<Requested | RequestRefusal | "invalid_reason"> {
    const characters = [...reason.trim()].length;
    if (characters === 0 || characters > TEAM_CONFIG.reasonLength) return "invalid_reason";
    return this.teams.request({ ...wish, reason: this.masked(reason) }, this.options.clock());
  }

  cancelRequest(userId: string, teamId: string, requestId: string): Promise<Done | "gone"> {
    return this.teams.cancelRequest(userId, teamId, requestId, this.options.clock());
  }

  /** `answer`: as the reason of `remove`. */
  decline({ answer, ...refusal }: Decline): Promise<Done | "gone" | "not_leader"> {
    return this.teams.decline({ ...refusal, answer: this.masked(answer) || null }, this.options.clock());
  }

  /** Pays requests, one or all that wait. */
  grant(approval: Grant): Promise<Done | GrantRefusal | SwitchedOff> {
    return this.payOut(() => this.teams.grant(approval, this.options.clock()));
  }

  /** Gives coins to a member who has not asked, or to each member the same. */
  give(gift: Gift): Promise<Done | GiftRefusal | SwitchedOff> {
    return this.payOut(() => this.teams.give(gift, this.options.clock()));
  }

  /** What the members have now is told to their own pages, and not to the leader. */
  private async payOut<Refusal extends GrantRefusal | GiftRefusal>(deed: () => Promise<Granted | Refusal>): Promise<Done | Refusal | SwitchedOff> {
    const { arePayoutsOn, onBalance } = this.options;
    if (!arePayoutsOn()) return "switched_off";
    const answer = await deed();
    if (!isGranted(answer)) return answer;
    answer.paid.forEach(({ userId, balance }) => onBalance(userId, balance));
    return { isNew: answer.paid.length > 0 };
  }

  /** What a player typed, as others read it. */
  private masked(text: string | null): string {
    return this.options.words.filter(text?.trim() ?? "");
  }

  sawRefusal(userId: string, teamId: string): Promise<void> {
    return this.teams.sawRefusal(userId, teamId);
  }
}

const progress = (done: number, needed: number): Progress => ({ done: Math.min(done, needed), needed });
const isDone = ({ done, needed }: Progress): boolean => done >= needed;
const isTrusted = ({ days, games }: Trust): boolean => isDone(days) && isDone(games);

const keyOf = (checked: CheckedName | undefined): string | null => (checked?.ok === true ? checked.key : null);
