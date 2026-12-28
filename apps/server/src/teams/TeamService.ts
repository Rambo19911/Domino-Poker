import { TEAM_CONFIG } from "@domino-poker/shared";

import type { ChatModerationService } from "../admin/ChatModerationService.js";
import type { AuthStore } from "../auth/AuthStore.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import type { FriendPerson } from "../storage/FriendStore.js";
import type { ScriptRunner } from "../storage/script.js";
import {
  isGranted,
  lastSight,
  TeamStore,
  type Answer,
  type Applications,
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
  type ListedTeam,
  type Movement,
  type NewTeam,
  type Presence,
  type Removal,
  type Removed,
  type RemoveRefusal,
  type Requested,
  type RequestRefusal
} from "../storage/TeamStore.js";
import { DAY_MS } from "../time/utcDay.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { teamName, teamTag, type NameRefusal } from "./teamName.js";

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

/** What the players of teams do. Who may do it, and what becomes of the coins, is `TeamStore`'s. */
export class TeamService {
  private readonly teams: TeamStore;

  /** To be called before anybody can come: whoever comes is written down as seen, and hides when anybody was seen before the server started. */
  static async start(options: TeamServiceOptions): Promise<TeamService> {
    return new TeamService(options, { at: options.clock(), lastSightBefore: await lastSight(options.db) });
  }

  private constructor(private readonly options: TeamServiceOptions, start: ServerStart) {
    this.teams = new TeamStore(options.db, { onlineSince: options.onlineSince, absentSince: (now) => absentSince(now, start) });
  }

  async found(founderId: string, wish: TeamWish): Promise<Founded | FoundRefusal | `${"name" | "tag"}_${NameRefusal}`> {
    const { words, clock, onBalance } = this.options;
    const name = teamName(wish.name, words.list());
    if (!name.ok) return `name_${name.error}`;
    const tag = teamTag(wish.tag, words.list());
    if (!tag.ok) return `tag_${tag.error}`;
    const answer = await this.teams.found({ founderId, pressId: wish.pressId, name, tag, crest: wish.crest }, clock());
    // Also after a press that is only repeated: the answer to the first may have been lost before anybody was told.
    if (typeof answer !== "string") onBalance(founderId, answer.balance);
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
    if (!isDone(trust.days) || !isDone(trust.games)) return { notReady: trust };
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

  /** The books of the bank of the team the account is in, the newest row first. `before`: the `at` of the last row seen. */
  history(userId: string, limit: number, before?: number): Promise<readonly Movement[]> {
    return this.teams.history(userId, limit, before);
  }

  toJoin(limit: number): Promise<readonly ListedTeam[]> {
    return this.teams.toJoin(limit, this.options.clock());
  }

  byInvite(code: string): Promise<ListedTeam | undefined> {
    return this.teams.byInvite(code, this.options.clock());
  }

  applicationsOf(userId: string): Promise<Applications> {
    return this.teams.applicationsOf(userId, this.options.clock());
  }

  sawRefusal(userId: string, teamId: string): Promise<void> {
    return this.teams.sawRefusal(userId, teamId);
  }

  applicants(teamId: string): Promise<readonly FriendPerson[]> {
    return this.teams.applicants(teamId, this.options.clock());
  }
}

const progress = (done: number, needed: number): Progress => ({ done: Math.min(done, needed), needed });
const isDone = ({ done, needed }: Progress): boolean => done >= needed;
