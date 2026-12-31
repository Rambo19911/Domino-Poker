import { createHash, randomUUID } from "node:crypto";

import { CRYSTAL_BACK, CRYSTAL_KEEPERS, CRYSTAL_PRICE, crystalIncome, crystalLevel, crystalPart, GAME_LANGUAGES, keeperCoins, TEAM_CONFIG, TEAM_PRICE, WALLET_LIMIT, type GameLanguage, type social } from "@domino-poker/shared";
import { z } from "zod";

import { DEFAULT_ACCOUNT_LANGUAGE, type HardDeleteOutcome } from "../auth/AuthStore.js";
import { integer } from "../cup/cupRows.js";
import { AWAY_MS, canLead, nextLeader, type TeamMate } from "../teams/nextLeader.js";
import { bookRow, closeDays, playersOn } from "../teams/teamBook.js";
import type { CheckedName } from "../teams/teamName.js";
import { hasWeekBegun, keepTeam, keepTeamsOfNow, ranksOnMonday, ratingsNow, weekShown } from "../teams/teamWeek.js";
import { DAY_MS, utcDayKey, utcDayStart } from "../time/utcDay.js";
import type { FriendPerson } from "./FriendStore.js";
import { layCoins } from "./ParcelStore.js";
import { newInviteCode, person, PERSON_COLUMNS } from "./ReferralStore.js";
import { isActiveBan } from "./schema.js";
import { holdAccounts, holdWallets, moveCoins, rowsOf, whoIsThere, type Script, type ScriptRunner, type Statement } from "./script.js";
import { keptSince, peopleOf, unreadBy, writeLevels, writeLine, writeRenamed } from "./TeamChatStore.js";

/** A name or a tag as `teamName` and `teamTag` let it pass. It is not looked at again here. */
type Usable = Extract<CheckedName, { readonly ok: true }>;

export interface NewTeam {
  readonly founderId: string;
  /** Made by the page for one press of the button, and sent again with it: one press founds one team. */
  readonly pressId: string;
  readonly name: Usable;
  readonly tag: Usable;
  /** The code of its design. */
  readonly crest: string;
}

export interface Founded {
  readonly teamId: string;
  /** What the founder has now. */
  readonly balance: number;
  /** False: this press had founded the team before, and nothing was taken now. */
  readonly isNew: boolean;
}
/** "gone": the account is not there (any more). */
export type FoundRefusal = "gone" | "in_team" | "name_taken" | "tag_taken" | "insufficient_coins";

export interface Left {
  /** Nobody is in the team any more: it is closed, and what was in its bank is burned. */
  readonly closed: boolean;
}
export type LeaveRefusal = "not_member";

export interface Done {
  /** False: it was so already, and nothing was done now. */
  readonly isNew: boolean;
}
/**
 * Why an account can not become a member now. "waits": it left another team by itself less than `rejoinDays` ago.
 * "gone": the team, the account or the application is not there (any more).
 */
export type JoinRefusal = "gone" | "in_team" | "waits" | "full";

/** What a leader does about somebody who has applied. */
export interface Answer {
  readonly leaderId: string;
  readonly teamId: string;
  readonly applicantId: string;
}

/** Coins of a member for the bank of their team, or for its crystal. */
export interface Deposit {
  readonly userId: string;
  readonly teamId: string;
  /** Made by the page for one press of the button, and sent again with it: one press moves the coins once. */
  readonly pressId: string;
  /** Whole coins, at least one. */
  readonly amount: number;
}
export interface Deposited {
  /** What the member has now. */
  readonly balance: number;
  /** False: this press had put the coins in before, and nothing was taken now. */
  readonly isNew: boolean;
}
export type DepositRefusal = "gone" | "not_member" | "insufficient_coins";

export interface Invested extends Deposited {
  /** What the crystal took. Less than was offered, if it lacked no more: the rest was not touched. */
  readonly amount: number;
}
/** "finished": the crystal has the coins for all its levels, and takes no more. */
export type InvestRefusal = DepositRefusal | "finished";

export interface ClosedDays extends Done {
  /** Coins the crystal has paid into the bank with it. */
  readonly income: number;
}

export interface Removal {
  readonly leaderId: string;
  readonly teamId: string;
  readonly memberId: string;
  /** For the one who is removed, as they will read it. */
  readonly reason: string | null;
}
export interface Removed {
  /** What the member was paid from the bank. */
  readonly share: number;
  /** What the member has now. For their own pages: to the leader it is not told. */
  readonly balance: number;
}
/** "yourself": a leader leaves, and waits like everybody who does. */
export type RemoveRefusal = "not_leader" | "yourself" | "not_member";

/** A member asks the leader for coins of the bank. */
export interface CoinRequest {
  readonly userId: string;
  readonly teamId: string;
  /** Made by the page for one press of the button, and sent again with it: one press is one request. */
  readonly pressId: string;
  /** Whole coins, at least one. */
  readonly amount: number;
  /** What for, as the team will read it. */
  readonly reason: string;
}
export interface Requested {
  readonly requestId: string;
  /** False: this press had asked before, and nothing was done now. */
  readonly isNew: boolean;
}
/** "one_request": the member has one already that waits. */
export type RequestRefusal = "not_member" | "one_request";

export interface Decline {
  readonly leaderId: string;
  readonly teamId: string;
  readonly requestId: string;
  /** Why, for the one who asked, as they will read it. */
  readonly answer: string | null;
}

/** The leader says yes to requests: to one of them, or to all. */
export interface Grant {
  readonly leaderId: string;
  readonly teamId: string;
  /** What the leader gives for each: as many coins as were asked for, or fewer. */
  readonly items: readonly { readonly requestId: string; readonly amount: number }[];
}
/** The leader gives coins nobody has asked for. */
export interface Gift {
  readonly leaderId: string;
  readonly teamId: string;
  /** As that of a deposit: one press gives once, to however many. */
  readonly pressId: string;
  /** Anybody in the team, the leader too. Null: each of them gets `amount`. */
  readonly memberId: string | null;
  /** Whole coins, at least one. */
  readonly amount: number;
}
export interface Granted {
  /**
   * Who was paid now, and what they have since. For their own pages: to the leader it is not told. Nobody: this leader had
   * given it before, and nothing was moved now.
   */
  readonly paid: readonly { readonly userId: string; readonly balance: number }[];
}
/** Whether anybody was paid, now or before. */
export const isGranted = (answer: Granted | GrantRefusal | GiftRefusal): answer is Granted => typeof answer === "object" && "paid" in answer;

/** Nobody got anything, for a purse has no room for so much. Of several the one with the least `room`. */
export interface WalletFull {
  readonly walletFull: { readonly name: string; readonly room: number };
}
/** "payouts_wait": a member has saved the team, and the day on which it would have closed has not come. */
export type PayRefusal = "not_leader" | "payouts_wait" | "insufficient_bank" | WalletFull;
/** "gone": none of the requests waits any more. "more_than_asked": no page offers that. */
export type GrantRefusal = PayRefusal | "gone" | "more_than_asked";
export type GiftRefusal = PayRefusal | "not_member";

/** A row in the books of a bank. */
export interface Movement {
  /** No two rows of a bank have the same: the next page is asked for with that of the last row. */
  readonly at: number;
  /** Into the bank, or less than 0: out of it. */
  readonly delta: number;
  /** What was in the bank after it. */
  readonly balance: number;
  /** One of `BankReason`, or what a newer release has written. */
  readonly reason: string;
  /** Whose coins they were or are now, and who moved them. Null: nobody, or the account is gone. */
  readonly member: FriendPerson | null;
  readonly by: FriendPerson | null;
}

/** The leader makes a member the leader. */
export interface HandOver {
  readonly leaderId: string;
  readonly teamId: string;
  readonly memberId: string;
}
/** "away": the game would take the team from that member at once, for they are away or banned while another is here. */
export type HandOverRefusal = "not_leader" | "not_member" | "away";

/** Who was last here after `after`, and at `until` or before. */
export interface Absence {
  readonly after: number;
  readonly until: number;
}
/** What a mail to a leader who is away needs. The address is for the mail alone: no log and no answer may have it. */
export interface LeaderNotice {
  readonly email: string;
  /** Of the account. */
  readonly language: GameLanguage;
  /** What the team is called now. */
  readonly team: string;
}

/** "too_late": the day has come. */
export type CallOffRefusal = "not_leader" | "too_late";
/** "not_yours": it was this account that disbanded the team. */
export type KeepRefusal = "not_member" | "not_disbanding" | "not_yours" | "too_late";

/** What the house changes of a team; what is not named stays. */
export interface Mending {
  readonly teamId: string;
  readonly name?: Usable | undefined;
  readonly tag?: Usable | undefined;
  /** The code of a design whose picture is there. */
  readonly crest?: string | undefined;
  /** For the audit log. */
  readonly reason: string;
  /** Where the admin sits. */
  readonly ip?: string | undefined;
}
export interface Mended extends Done {
  /** Who has asked to join, or has not read yet that they may not: they see the team by its name too. */
  readonly applicants: readonly string[];
}
/** "gone": no open team has this id. */
export type MendRefusal = "gone" | "name_taken" | "tag_taken";

/** What only the running server knows: who is here, and whether the crystals pay. */
export interface Presence {
  /** Since when the account has been here without a break; `undefined`: it is not here. */
  readonly onlineSince: (userId: string) => number | undefined;
  /** Who is not here and was last seen then or before is away (`nextLeader`). */
  readonly absentSince: (now: number) => number;
  /** The switch `crystal`. Without it nobody here can tell: the days are closed, and wait to be paid by who can. */
  readonly isCrystalOn?: () => boolean;
}

/** What only the running server knows and does when an account is deleted. */
export interface Farewell extends Presence {
  readonly now: number;
  /** Called once the account is gone, with each team that is not as it was: the one it was in, and those it had asked to let it in. */
  readonly changed: (teamId: string) => void;
}
/** For a deletion that no running server asks for: nobody is here, and nobody is told. */
export const silentFarewell = (): Farewell => ({ now: Date.now(), onlineSince: () => undefined, absentSince: () => -Infinity, changed: () => undefined });

/** What a storage does that can delete an account that is in a team (`AuthStore.hardDeleteUser`). */
export interface AccountDeletion {
  hardDeleteUser(userId: string, farewell?: Farewell): Promise<HardDeleteOutcome>;
}
/** What came of one try of it. "moved": as `leaveForGood` says it. */
export interface Deletion {
  readonly outcome: HardDeleteOutcome | "moved";
  /** The teams that are not as they were. */
  readonly changed: readonly string[];
}
export const deletion = (outcome: Deletion["outcome"], changed: readonly string[] = []): Deletion => ({ outcome, changed });
/** Whether what was done stays. */
export const isDeletion = ({ outcome }: Deletion): boolean => outcome === "deleted" || outcome === "not_found";
/** `attempt`: one transaction. It is made anew as long as the account moves meanwhile; the teams hear of it once it is over. */
export async function deleteBy(attempt: () => Deletion | Promise<Deletion>, farewell: Farewell): Promise<HardDeleteOutcome> {
  const { outcome, changed } = await attempt();
  if (outcome === "moved") return deleteBy(attempt, farewell);
  changed.forEach(farewell.changed);
  return outcome;
}

/** What an account has moved in one team, in coins. Nothing in it is anybody's words. */
export interface TeamSums {
  readonly name: string;
  readonly tag: string;
  /** When the account became a member; null: it is none (any more). */
  readonly joinedAt: number | null;
  readonly isLeader: boolean;
  /** From its purse into the bank, and into the crystal. */
  readonly deposited: number;
  readonly invested: number;
  /** Out of the bank into its purse: what a leader gave, and its shares when it was removed or the team closed. */
  readonly granted: number;
  readonly shares: number;
}

/** A team as those outside it see it. */
export interface ListedTeam {
  readonly teamId: string;
  readonly name: string;
  readonly tag: string;
  readonly crest: string;
  readonly level: number;
  readonly members: number;
  /** False: nobody in it has been here for `awayDays`. */
  readonly isAwake: boolean;
  /** Who answers an application, and when they were last here, if that is known. Null: the account is gone. */
  readonly leader: { readonly name: string; readonly lastSeenAt: number | null } | null;
}

/** A team in the table of the week. */
export interface RatedTeam extends ListedTeam {
  readonly rating: number;
  /** Its place on Monday. Null: it slept then. */
  readonly rank: number | null;
}

/** Somebody in the team of who reads. */
export type OwnMate = FriendPerson & TeamMate;

/** A team as the server reads it for one of its members. What of it they are told is decided in `teams/teamView.ts`. */
export interface OwnTeam {
  readonly teamId: string;
  readonly name: string;
  readonly tag: string;
  readonly crest: string;
  readonly level: number;
  readonly inviteCode: string;
  readonly bank: number;
  readonly leaderId: string;
  /** When a disbanded team closes, and who has disbanded it. */
  readonly disbandsAt: number | null;
  readonly disbandsBy: string | null;
  /** The bank of a saved team gives nothing out before. It may have been long ago. */
  readonly payoutsFrom: number | null;
  /** The first to join first. */
  readonly members: readonly OwnMate[];
  readonly crystal: {
    /** All coins it has ever taken. */
    readonly invested: number;
    /** Days that are over on which the team played. */
    readonly playedDays: number;
    /** The last level who reads has seen it grow to. */
    readonly knownLevel: number;
    /** What it has paid for yesterday; null: nothing, or not yet. */
    readonly paid: {
      readonly day: string;
      readonly income: number;
      /** What the game of who reads has added to it. */
      readonly own: number;
      readonly isSeen: boolean;
    } | null;
  };
  /** Who has finished a game today. */
  readonly playedToday: ReadonlySet<string>;
  /** What each member has put into it since they joined; who has put in nothing is not among them. */
  readonly investedBy: ReadonlyMap<string, number>;
  readonly requests: readonly { readonly requestId: string; readonly userId: string; readonly amount: number; readonly reason: string; readonly at: number }[];
  /** Read only if it is the leader who reads; else null. */
  readonly forLeader: {
    /** Who has applied, the first first. */
    readonly applicants: readonly FriendPerson[];
    /** What each member has put into the bank and the crystal since they joined. */
    readonly given: ReadonlyMap<string, number>;
  } | null;
}

/** Who leads a team, and who of its members could. */
export type Leadership = Pick<OwnTeam, "teamId" | "leaderId"> & { readonly members: readonly TeamMate[] };

/** A member as far as it decides what they are told, all of it read at one moment. */
export interface Hearer {
  readonly userId: string;
  readonly teamId: string;
  readonly isLeader: boolean;
  /** The last line of the chat. */
  readonly lastSeq: number;
  /** Up to which one they have read. */
  readonly readSeq: number;
  /** The last level for which the crystal has given its members something back: when it is another, a box may wait for them. */
  readonly backLevel: number;
  readonly unread: social.TeamUnread;
}

/** How it ended with the last team of an account that is in none. */
export interface Departed {
  readonly teamId: string;
  readonly team: string;
  readonly at: number;
  readonly how: "left" | "removed" | "closed";
  /** What they were given of the bank. */
  readonly share: number;
  readonly reason: string | null;
  /** Whether the account knows it. */
  readonly isSeen: boolean;
}

/** Until when an account that left a team waits for every other one. To `butFor`, the one it left, it can go back before. */
export interface Wait {
  readonly until: number;
  readonly butFor: string;
}

/** What became of an account's applications. */
export interface Applications {
  readonly waiting: readonly ListedTeam[];
  /** Who has refused the account or not answered it in time, which it has not read yet (`sawRefusal`), the first first. */
  readonly refusedBy: readonly { readonly teamId: string; readonly name: string }[];
}

/**
 * Teams, who is in them, their bank and their crystal (migrations 0042 and 0045).
 *
 * Every transaction that changes a team takes its locks in this order:
 *
 *   cups -> the team's row -> wallets -> accounts -> every other row
 *
 * - The team's row (`holdTeam`): whatever is read of a team after it stays true to the end. Founding has none to hold yet
 *   and writes its own there; so it waits for whoever founds a team of the same name, while it holds nothing they need.
 *   Whoever changes the members or the crystal closes the days before first (`toToday`), with the members and the level of
 *   then. They name no account, and nobody else writes them, so they need no lock of their own.
 * - Wallets, all of them at once (`holdWallets`), if coins of an account move.
 * - Accounts (`holdAccount`, `holdMembers`), before a row of theirs is changed and before one is written that names them.
 *
 * The deletion of an account (`leaveForGood`) keeps to the same order, and then takes every row that names it. Who holds such
 * a row already and asks for the wallet or the account only now waits for the deletion, which waits for them. The deletion of
 * a release that knows no teams holds no team, so one that is held can still lose a member until its accounts are held too.
 * What is read before the locks may be old: it is read again, or the write itself decides.
 */
export class TeamStore {
  private readonly db: { runScript<T>(script: Script<T>): Promise<T> };

  constructor(
    db: ScriptRunner,
    private readonly presence: Presence,
    private readonly newCode: () => string = newInviteCode
  ) {
    this.db = { runScript: (script) => db.runScript(script, isDone) };
  }

  /** Founds a team with its founder as the only member. `TEAM_PRICE` is taken and gone. */
  found(team: NewTeam, now: number): Promise<Founded | FoundRefusal> {
    return whoIsThere(this.db, () => found(team, this.newCode, now));
  }

  /** `teamId`: the team the player saw. A press that comes late does not put them out of the one they are in by then. */
  leave(userId: string, teamId: string, now: number): Promise<Left | LeaveRefusal> {
    return whoIsThere(this.db, () => leave(userId, teamId, this.presence, now));
  }

  /**
   * Looks anew who leads the team, and gives it another leader if the one it has is away, banned or gone. To be asked when
   * any of that may have changed; a member who leaves needs no call of it. `isNew`: there is another leader. A team in which
   * nobody is any more is closed by it.
   */
  checkLeader(teamId: string, now: number): Promise<Done | "gone"> {
    return whoIsThere(this.db, () => checkLeader(teamId, this.presence, now));
  }

  /** The teams whose leader has been away so long and may have to be told that another will lead (`noticeToLeader`). */
  withAbsentLeader({ after, until }: Absence): Promise<readonly string[]> {
    return this.teamsWhere({ sql: `SELECT t.id ${UNTOLD_LEADERS}`, values: [after, until] });
  }

  /**
   * Writes down that the leader of the team was told of this absence, and answers what they are to be told with. Once for each
   * absence, whoever asks and how often. `undefined`: they are not to be told, for they were, are not away so long, have no
   * address or are banned, or would go on leading all the same.
   */
  noticeToLeader(teamId: string, absence: Absence, now: number): Promise<LeaderNotice | undefined> {
    return this.db.runScript(noticeToLeader(teamId, absence, this.presence, now));
  }

  /** The old leader stays a member. */
  handOver(change: HandOver, now: number): Promise<Done | HandOverRefusal> {
    return whoIsThere(this.db, () => handOver(change, this.presence, now));
  }

  /** Asks the leader to be let in. It waits for `requestDays`; asked again meanwhile it changes nothing. Any number of teams can be asked. */
  apply(userId: string, teamId: string, now: number): Promise<Done | JoinRefusal> {
    return whoIsThere(this.db, () => apply(userId, teamId, now));
  }

  /** Takes an application back. "gone": it was answered before. */
  cancelApplication(userId: string, teamId: string): Promise<Done | "gone"> {
    return whoIsThere(this.db, () => cancelApplication(userId, teamId));
  }

  /** Makes an applicant a member. Whom else they have asked is over with it. */
  letIn(answer: Answer, now: number): Promise<Done | JoinRefusal | "not_leader"> {
    return whoIsThere(this.db, () => letIn(answer, this.presence, now));
  }

  /** The applicant is told of it once (`Applications.refusedBy`), and may ask again. */
  refuse(answer: Answer, now: number): Promise<Done | "gone" | "not_leader"> {
    return whoIsThere(this.db, () => refuse(answer, now));
  }

  /** Puts a member out of the team, with their share of the bank (`shareOf`). They may join any other at once. */
  remove(removal: Removal, now: number): Promise<Removed | RemoveRefusal> {
    return whoIsThere(this.db, () => remove(removal, this.presence, now));
  }

  /** Moves coins of a member into the bank. Whether the account may do that yet is asked before (`TeamService.deposit`). */
  deposit(deposit: Deposit, now: number): Promise<Deposited | DepositRefusal> {
    return whoIsThere(this.db, () => putIntoBank(deposit, now));
  }

  /**
   * Moves coins of a member into the crystal, and nobody ever gets them out again. Whether the account may do that yet, and
   * whether the crystal is switched on, is asked before (`TeamService.invest`).
   */
  invest(coins: Deposit, now: number): Promise<Invested | InvestRefusal> {
    return whoIsThere(this.db, () => invest(coins, this.presence, now));
  }

  /** Asks for coins of the bank. It waits for `requestDays`, and goes on waiting when somebody else leads the team by then. */
  request(wish: CoinRequest, now: number): Promise<Requested | RequestRefusal> {
    return whoIsThere(this.db, () => request(wish, now));
  }

  /** Takes a request back. "gone": it waits no more. */
  cancelRequest(userId: string, teamId: string, requestId: string, now: number): Promise<Done | "gone"> {
    return whoIsThere(this.db, () => cancelRequest(userId, teamId, requestId, now));
  }

  /** Whoever asked may ask again. "gone": the request waits no more. */
  decline(refusal: Decline, now: number): Promise<Done | "gone" | "not_leader"> {
    return whoIsThere(this.db, () => decline(refusal, now));
  }

  /** Pays what was asked for, or less: all of the requests, or none. One that waits no more is left out. */
  grant(approval: Grant, now: number): Promise<Granted | GrantRefusal> {
    return whoIsThere(this.db, () => grant(approval, now));
  }

  /** Pays a member who has not asked, or each member: all of them, or none. */
  give(gift: Gift, now: number): Promise<Granted | GiftRefusal> {
    return whoIsThere(this.db, () => give(gift, now));
  }

  /**
   * The team closes in `disbandDays`. Until then all goes on, and whoever leads it can call that off. `isNew` false: it was
   * disbanded before, and the day stays the same.
   */
  disband(leaderId: string, teamId: string, now: number): Promise<Done | "not_leader"> {
    return whoIsThere(this.db, () => disband(leaderId, teamId, now));
  }

  callOff(leaderId: string, teamId: string, now: number): Promise<Done | CallOffRefusal> {
    return whoIsThere(this.db, () => callOff(leaderId, teamId, now));
  }

  /**
   * Saves a team from its end. Who disbanded it leaves alone, if they are still in it, and the bank gives nothing out until
   * the day on which the team would have closed: nobody saves it to empty its bank.
   */
  keep(userId: string, teamId: string, now: number): Promise<Done | KeepRefusal> {
    return whoIsThere(this.db, () => keep(userId, teamId, this.presence, now));
  }

  /** Gives a team another name, tag or crest, with an entry in the admin's audit log of what was and what is. */
  async mend(mending: Mending, now: number): Promise<Mended | MendRefusal> {
    try {
      return await this.db.runScript(mend(mending, now));
    } catch (error) {
      if ((error as { readonly code?: unknown }).code !== UNIQUE_VIOLATION) throw error;
      // Another team has taken the name at this moment: now it can be seen.
      return this.db.runScript(mend(mending, now));
    }
  }

  /** The disbanded teams whose day has come. */
  dueToClose(now: number): Promise<readonly string[]> {
    return this.teamsWhere({ sql: `SELECT id FROM teams WHERE closed_at IS NULL AND disbands_at <= @1`, values: [now] });
  }

  /** Closes such a team, and shares its bank among the members. Answers who was paid, and what they have since. */
  closeDisbanded(teamId: string, now: number): Promise<Granted["paid"]> {
    return whoIsThere(this.db, () => closeDisbanded(teamId, this.presence, now));
  }

  /** The books of the bank of the team the account is in, the newest row first. `before`: the `at` of the last row seen. */
  history(userId: string, limit: number, before = Number.MAX_SAFE_INTEGER): Promise<readonly Movement[]> {
    return this.db.runScript(history(userId, limit, before));
  }

  /**
   * Closes the books of every day that is over by `now` (`teams/teamBook.ts`), and has the crystal pay for them. Whoever joins,
   * leaves, removes or invests does it first by themselves. `isNew`: a level that had waited for the days is there, or what one
   * brings the members that a release reached which gives nothing back.
   */
  closeDays(teamId: string, now: number): Promise<ClosedDays> {
    return this.db.runScript(closeBooks(teamId, this.presence, now));
  }

  /**
   * The open teams with a day that is over by `now` and not closed in their books, or not paid for if it can be paid now, or with
   * a level whose members were given nothing back.
   */
  withOpenDays(now: number): Promise<readonly string[]> {
    const isOwed = this.presence.isCrystalOn?.() ? `OR id IN (SELECT team_id FROM team_days WHERE income IS NULL)` : "";
    return this.teamsWhere({ sql: `SELECT id FROM teams WHERE closed_at IS NULL AND (closed_through < @1 ${isOwed} OR ${OWES_MEMBERS})`, values: [utcDayKey(now - DAY_MS)] });
  }

  /** Writes down that the requests of a team that have waited too long are over, and answers which. Nobody can pay, decline or take them back since then in any case. */
  expireRequests(teamId: string, now: number): Promise<readonly string[]> {
    return this.db.runScript(expireRequests(teamId, now));
  }

  withOverdueRequests(now: number): Promise<readonly string[]> {
    return this.teamsWhere({ sql: `SELECT DISTINCT team_id AS id FROM team_requests WHERE ${isOverdue("@1")}`, values: [openSince(now)] });
  }

  /**
   * The open teams that `checkLeader` helps whoever is away: nobody is in them, or their leader is no member or is banned while
   * another is not. A release that knows no teams leaves the first two behind when it deletes an account.
   */
  withoutLeader(now: number): Promise<readonly string[]> {
    return this.teamsWhere({
      sql: `SELECT t.id FROM teams t
             WHERE t.closed_at IS NULL
               AND (NOT EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id AND m.user_id = t.leader_id)
                    OR (${isBanned("t.leader_id", "@1")} AND EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id AND NOT ${isBanned("m.user_id", "@1")})))`,
      values: [now]
    });
  }

  openTeams(): Promise<readonly string[]> {
    return this.teamsWhere({ sql: `SELECT id FROM teams WHERE closed_at IS NULL`, values: [] });
  }

  private async teamsWhere(statement: Statement): Promise<readonly string[]> {
    return (await this.db.runScript(rowsOf(writtenRow, statement))).map(({ id }) => id);
  }

  /** The applications nobody answered in time, and the refusals nobody has come to read for long. No list shows the first. */
  overApplications(now: number): Promise<readonly OverApplication[]> {
    return this.db.runScript(rowsOf(overApplicationRow, { sql: `SELECT team_id, user_id FROM team_applications WHERE (${isUnanswered("@1")}) OR ${isForgotten("@2")}`, values: [openSince(now), now - REFUSAL_MS] }));
  }

  /** Ends one of them, unless it was made anew meanwhile: what nobody answered is told to its player once, like a refusal (`Applications.refusedBy`), and a refusal nobody has read goes. */
  async endApplication({ teamId, userId }: OverApplication, now: number): Promise<void> {
    await this.db.runScript(endApplication(teamId, userId, now));
  }

  /** The team the account is in, if it is in one. */
  ownTeam(userId: string, now: number): Promise<OwnTeam | undefined> {
    return this.db.runScript(ownTeam(userId, this.presence, now));
  }

  /** Who leads the team the account is in, if it is in one. */
  leadership(userId: string, now: number): Promise<Leadership | undefined> {
    return this.db.runScript(leadership(userId, this.presence, now));
  }

  /** Whether the team is still led by whom it should be. If not, `checkLeader` gives it another. */
  isLedWell({ leaderId, members }: Leadership, now: number): boolean {
    return nextLeader(members, leaderId, this.presence.absentSince(now))?.userId === leaderId;
  }

  /** Everybody in a team; nobody if it is closed. */
  hearers(teamId: string, now: number): Promise<readonly Hearer[]> {
    return this.db.runScript(hearers("m.team_id", teamId, now));
  }

  /** The account in its team, if it is in one. */
  async hearer(userId: string, now: number): Promise<Hearer | undefined> {
    return (await this.db.runScript(hearers("m.user_id", userId, now)))[0];
  }

  /** The others in the account's team. */
  async mates(userId: string): Promise<readonly string[]> {
    const team = `(SELECT team_id FROM team_members WHERE user_id = @1)`;
    return (await this.db.runScript(rowsOf(userRow, { sql: `SELECT user_id FROM team_members WHERE team_id = ${team} AND user_id <> @1`, values: [userId] }))).map(({ user_id }) => user_id);
  }

  /** The teams the account has asked to let it in, and that have not answered. */
  askedBy(userId: string): Promise<readonly string[]> {
    return this.teamsWhere({ sql: `SELECT team_id AS id FROM team_applications WHERE user_id = @1 AND refused_at IS NULL`, values: [userId] });
  }

  async isMember(userId: string): Promise<boolean> {
    return (await this.db.runScript(rowsOf(userRow, { sql: `SELECT user_id FROM team_members WHERE user_id = @1`, values: [userId] }))).length > 0;
  }

  async departureOf(userId: string): Promise<Departed | undefined> {
    return (await this.db.runScript(rowsOf(departedRow, { sql: DEPARTED_SQL, values: [userId] })))[0];
  }

  /** The account has read how it ended at `at` (`Departed`). One that came since stays to be read. */
  async sawEnding(userId: string, at: number): Promise<void> {
    await this.db.runScript(sawEnding(userId, at));
  }

  /** The member has seen what the crystal of their team has paid for this day. It never goes back to an earlier one. */
  async sawIncome(userId: string, teamId: string, day: string): Promise<void> {
    await this.db.runScript(sawIncome(userId, teamId, day));
  }

  /** The member has seen the crystal of their team grow to this level. It never goes back to a lower one. */
  async sawLevel(userId: string, teamId: string, level: number): Promise<void> {
    await this.db.runScript(sawLevel(userId, teamId, level));
  }

  /** Which of the keys of a name and a tag an open team has. */
  async taken(nameKey: string | null, tagKey: string | null): Promise<{ readonly name: boolean; readonly tag: boolean }> {
    return this.db.runScript(taken(nameKey, tagKey));
  }

  async isAnyTeam(): Promise<boolean> {
    return (await this.teamsWhere({ sql: `SELECT id FROM teams WHERE closed_at IS NULL LIMIT 1`, values: [] })).length > 0;
  }

  /** The table of the week (`teams/teamWeek.ts`), without who sleeps now: the highest rating first, equal ones in the order of `toJoin`. */
  weekTable(limit: number, now: number): Promise<readonly RatedTeam[]> {
    return this.db.runScript(weekTable(limit, now));
  }

  /** The place the team had in the table on Monday. Null: it was not in it. */
  async rankOf(teamId: string, now: number): Promise<number | null> {
    return (await this.db.runScript(ranksOnMonday(now))).get(teamId) ?? null;
  }

  /** Gives the week of `now` the teams of this moment, if it has none. */
  keepTeamsOfNow(now: number): Promise<void> {
    return this.db.runScript(keepTeamsOfNow(now));
  }

  /** The teams one can join: with a free place, and somebody there. The highest level first, then the most members, then the oldest. */
  toJoin(limit: number, now: number): Promise<readonly ListedTeam[]> {
    return this.db.runScript(toJoin(limit, now));
  }

  /** The team a leader's link leads to, also a full one or one that sleeps. Who comes by it applies like everybody. */
  async byInvite(code: string, now: number): Promise<ListedTeam | undefined> {
    return (await this.db.runScript(rowsOf(listedRow, { sql: listedSql("WHERE t.invite_code = @2"), values: [awakeSince(now), code] })))[0];
  }

  applicationsOf(userId: string, now: number): Promise<Applications> {
    return this.db.runScript(applicationsOf(userId, now));
  }

  /** The account has read that this team did not let it in. */
  async sawRefusal(userId: string, teamId: string): Promise<void> {
    await this.db.runScript(sawRefusal(userId, teamId));
  }

  /** Who waits for the leader's answer, the first first. */
  applicants(teamId: string, now: number): Promise<readonly FriendPerson[]> {
    return this.db.runScript(applicants(teamId, now));
  }
}

/** When anybody was last seen; `null`: nobody ever was. */
export async function lastSight(db: ScriptRunner): Promise<number | null> {
  const [row] = await db.runScript(rowsOf(z.object({ seen_at: integer.nullable() }), { sql: `SELECT MAX(last_seen_at) AS seen_at FROM users`, values: [] }), isDone);
  return row!.seen_at;
}

/** What an account has moved in each team it is or was in, the first first. For the admin panel: no list of a player's shows it. */
export function teamSums(db: ScriptRunner, userId: string): Promise<readonly TeamSums[]> {
  return db.runScript(rowsOf(sumsRow, { sql: SUMS_SQL, values: [userId] }), () => true);
}

/** A deed is answered with what was done, or with why it was not, mostly in one word: then nothing of it stays. */
const isDone = (answer: unknown): boolean => typeof answer !== "string" && !(typeof answer === "object" && answer !== null && "walletFull" in answer);

/** So a press sent again finds the team it has founded or the request it has made, and no other account's press can ever be taken for it. */
const idOfPress = (userId: string, pressId: string): string => createHash("sha256").update(`${userId}:${pressId}`).digest("base64url").slice(0, 22);

interface Member {
  readonly userId: string;
  readonly name: string;
}

/** A member as the database knows them: whether they are here now it does not. */
type Mate = FriendPerson & Omit<TeamMate, "onlineSince">;

/** A write that names an account, and says by its rows whether it wrote. */
const userRow = z.object({ user_id: z.string() });
/** The same of a row with an id. */
const writtenRow = z.object({ id: z.string() });

function* found(team: NewTeam, newCode: () => string, now: number): Script<Founded | FoundRefusal> {
  const { founderId } = team;
  const teamId = idOfPress(founderId, team.pressId);
  const standing = yield* standingOf(team, teamId);
  if (standing === "founded") return { teamId, balance: (yield* holdWallets([founderId], now)).get(founderId)!, isNew: false };
  if (standing !== "free") return standing;
  // Nothing was written: somebody was faster, which can be seen now, or only the invite code is another team's.
  if (!(yield* writeTeam(team, teamId, newCode(), now))) return yield* found(team, newCode, now);
  yield* holdWallets([founderId], now);
  const founder = yield* holdAccount(founderId);
  if (founder === undefined) return "gone";
  const paid = yield* moveCoins({ userId: founderId, delta: -TEAM_PRICE, reason: "team_create", ref: teamId, minBalance: 0, now });
  if (!paid.ok) return "insufficient_coins";
  if (!(yield* addMember(teamId, founderId, now))) return "in_team";
  // The team they left is not forgotten: when the new one closes they may go back to it at once (`depart`).
  yield { sql: `DELETE FROM team_departures WHERE user_id = @1 AND how <> 'left'`, values: [founderId] };
  yield* writeLine(teamId, "created", founder, now);
  yield* startReading(teamId, founderId);
  return { teamId, balance: paid.balance, isNew: true };
}

/** What a wish to found a team meets, as far as it can be seen without a lock. "founded": by the same press. */
function* standingOf({ founderId, name, tag }: NewTeam, teamId: string): Script<"founded" | "free" | Exclude<FoundRefusal, "insufficient_coins">> {
  const [row] = yield* rowsOf(z.object({ standing: z.enum(["founded", "in_team", "name_taken", "tag_taken", "free"]) }), {
    sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM teams WHERE id = @2) THEN 'founded'
                      WHEN EXISTS (SELECT 1 FROM team_members m WHERE m.user_id = u.id) THEN 'in_team'
                      WHEN EXISTS (SELECT 1 FROM teams WHERE name_key = @3 AND closed_at IS NULL) THEN 'name_taken'
                      WHEN EXISTS (SELECT 1 FROM teams WHERE tag_key = @4 AND closed_at IS NULL) THEN 'tag_taken'
                      ELSE 'free' END AS standing
            FROM users u WHERE u.id = @1`,
    values: [founderId, teamId, name.key, tag.key]
  });
  return row?.standing ?? "gone";
}

/** The books of the day before are closed: the team was not there on it. */
function* writeTeam({ founderId, name, tag, crest }: NewTeam, teamId: string, inviteCode: string, now: number): Script<boolean> {
  const written = yield* rowsOf(writtenRow, {
    sql: `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at)
          VALUES (@1, @2, @3, @4, @5, @6, @7, @8, @9, @10) ON CONFLICT DO NOTHING RETURNING id`,
    values: [teamId, name.text, name.key, tag.text, tag.key, crest, founderId, inviteCode, utcDayKey(now - DAY_MS), now]
  });
  return written.length > 0;
}

/**
 * Makes an account that is held a member. False: it is in a team by now. Whom else it has asked is over. They know the level the
 * crystal has now. What they gave it before they once left is older than their joining, also when it was in the same moment or
 * by the clock of another server: it would come back to them again.
 */
function* addMember(teamId: string, userId: string, now: number): Script<boolean> {
  const added = yield* rowsOf(userRow, {
    sql: `INSERT INTO team_members (user_id, team_id, joined_at, shown_level)
          SELECT @1, id, COALESCE((SELECT MAX(created_at) + 1 FROM crystal_investments WHERE team_id = @2 AND user_id = @1 AND created_at >= @3), @3), level
            FROM teams WHERE id = @2 ON CONFLICT DO NOTHING RETURNING user_id`,
    values: [userId, teamId, now]
  });
  if (added.length === 0) return false;
  yield { sql: `DELETE FROM team_applications WHERE user_id = @1`, values: [userId] };
  return true;
}

/** Whoever joins can read what was said before, but it is no news to them: they have read up to the line that tells of their coming, which is the last. */
function* startReading(teamId: string, userId: string): Script<void> {
  yield { sql: `UPDATE team_members SET read_seq = (SELECT last_seq FROM teams WHERE id = @2) WHERE user_id = @1 AND team_id = @2`, values: [userId, teamId] };
}

function* leave(userId: string, teamId: string, presence: Presence, now: number): Script<Left | LeaveRefusal> {
  const team = yield* holdTeamToday(teamId, presence, now);
  if (team === undefined) return "not_member";
  const members = yield* holdMembers(teamId, now);
  const leaver = members.find((member) => member.userId === userId);
  if (leaver === undefined) return "not_member";
  const others = members.filter((member) => member !== leaver);
  yield* depart(teamId, leaver, { how: "left", isLast: others.length === 0 }, now);
  yield* writeLine(teamId, "left", leaver, now);

  if (others.length === 0) {
    yield* close(teamId, team.bank, userId, now);
    return { closed: true };
  }
  yield* makeLeader(teamId, team.leader_id, leaderAmong(others, team.leader_id, presence, now), now);
  return { closed: false };
}

/**
 * What the deletion of an account does first, in its own transaction (`hardDeleteUser` of both storages): the account leaves its
 * team as by a press, and goes out of the books of all banks. In the chats its name stays, and the account goes out of them as it
 * is deleted. The team, the purse and the account are held from then on. Answers the teams that are not as they were.
 * "moved": it came into another team at this moment. Then the transaction has to be taken back and begun anew: the team is held
 * before the account, and which one it is can only be told after.
 */
export function* leaveForGood(userId: string, { now, ...presence }: Farewell): Script<readonly string[] | "moved"> {
  const teamId = yield* teamIdOf(userId);
  if (teamId !== undefined) yield* holdTeam(teamId);
  yield { sql: `SELECT user_id FROM coin_balances WHERE user_id = @1`, values: [userId], lock: "FOR UPDATE" };
  yield* holdToDelete(userId, teamId);
  if ((yield* teamIdOf(userId)) !== teamId) return "moved";

  const asked = yield* rowsOf(writtenRow, { sql: `SELECT team_id AS id FROM team_applications WHERE user_id = @1 AND refused_at IS NULL`, values: [userId] });
  if (teamId !== undefined) yield* leave(userId, teamId, presence, now);
  yield* takeOutOfBooks(userId);
  return [...(teamId === undefined ? [] : [teamId]), ...asked.map(({ id }) => id)];
}

/**
 * Holds an account that is deleted, and with it whoever has asked its team to let them in: `close` needs them. Two who are
 * deleted at once may each have asked the other's team, so all of them are taken in one order, and the later one waits.
 */
function* holdToDelete(userId: string, teamId: string | undefined): Script<void> {
  const applicants = `SELECT user_id FROM team_applications WHERE team_id = @2`;
  for (const [side, lock] of [["<", "FOR KEY SHARE"], ["=", "FOR UPDATE"], [">", "FOR KEY SHARE"]] as const) {
    yield { sql: `SELECT id FROM users WHERE id ${side} @1 AND (id = @1 OR id IN (${applicants})) ORDER BY id`, values: [userId, teamId ?? null], lock };
  }
}

/**
 * Takes the name of an account that is held out of the books of all banks. A row can name two accounts: if both are deleted at
 * once, each takes its rows in the order of their ids, and the later one waits. As the table is read is no such order: of a
 * large one PostgreSQL begins to read in the middle if another is reading it already. And a row can name one account twice. Left to
 * `ON DELETE SET NULL` it is changed once for each name, and for a row it has changed before PostgreSQL looks up the team too:
 * it would wait for whoever holds that team, who may wait for the purse or the account held here. Changed once, it asks for none.
 */
function* takeOutOfBooks(userId: string): Script<void> {
  yield { sql: `SELECT id FROM team_ledger WHERE member_id = @1 OR by_id = @1 ORDER BY id`, values: [userId], lock: "FOR UPDATE" };
  yield { sql: `UPDATE team_ledger SET member_id = NULLIF(member_id, @1), by_id = NULLIF(by_id, @1) WHERE member_id = @1 OR by_id = @1`, values: [userId] };
}

function* teamIdOf(userId: string): Script<string | undefined> {
  return (yield* rowsOf(writtenRow, { sql: `SELECT team_id AS id FROM team_members WHERE user_id = @1`, values: [userId] }))[0]?.id;
}

function* checkLeader(teamId: string, presence: Presence, now: number): Script<Done | "gone"> {
  const team = yield* holdTeam(teamId);
  if (team === undefined) return "gone";
  const members = yield* holdMembers(teamId, now);
  if (members.length === 0) {
    yield* close(teamId, team.bank, null, now);
    return { isNew: false };
  }
  return { isNew: yield* makeLeader(teamId, team.leader_id, leaderAmong(members, team.leader_id, presence, now), now) };
}

/**
 * The leaders who were last here after @1, and at @2 or before, have an address, and were not told of it. An absence is known by
 * when it began. That only grows from one to the next, so nobody is ever told of the same one again, whoever led meanwhile.
 */
const UNTOLD_LEADERS = `
  FROM teams t JOIN users u ON u.id = t.leader_id LEFT JOIN user_preferences p ON p.user_id = u.id
 WHERE t.closed_at IS NULL AND u.email IS NOT NULL AND u.last_seen_at > @1 AND u.last_seen_at <= @2
   AND (t.leader_mail_for IS NULL OR t.leader_mail_for < u.last_seen_at)`;
const untoldRow = z.object({ name: z.string(), email: z.string(), language: z.enum(GAME_LANGUAGES).catch(DEFAULT_ACCOUNT_LANGUAGE), last_seen_at: integer });

function* noticeToLeader(teamId: string, { after, until }: Absence, presence: Presence, now: number): Script<LeaderNotice | undefined> {
  const team = yield* holdTeam(teamId);
  if (team === undefined || !willBeReplaced(team, present(yield* holdMembers(teamId, now), presence))) return undefined;
  // Read last: whoever has come back by now is not among them any more.
  const [leader] = yield* rowsOf(untoldRow, { sql: `SELECT t.name, u.email, p.language, u.last_seen_at ${UNTOLD_LEADERS} AND t.id = @3`, values: [after, until, teamId] });
  if (leader === undefined) return undefined;
  yield { sql: `UPDATE teams SET leader_mail_for = @2 WHERE id = @1`, values: [teamId, leader.last_seen_at] };
  return { email: leader.email, language: leader.language, team: leader.name };
}

/** Whether another leads the team on the day its leader has been away for `awayDays`, if nobody comes until then. */
function willBeReplaced(team: HeldTeam, members: readonly OwnMate[]): boolean {
  const leader = members.find(({ userId }) => userId === team.leader_id);
  // Who is banned loses the team now, and not for being away.
  if (leader === undefined || leader.isBanned || isDue(team, leader.lastSeenAt + AWAY_MS)) return false;
  return nextLeader(members, leader.userId, leader.lastSeenAt) !== leader;
}

function* handOver({ leaderId, teamId, memberId }: HandOver, presence: Presence, now: number): Script<Done | HandOverRefusal> {
  const team = yield* holdTeam(teamId);
  if (team?.leader_id !== leaderId) return "not_leader";
  const members = yield* holdMembers(teamId, now);
  const [leader, member] = [leaderId, memberId].map((id) => members.find(({ userId }) => userId === id));
  // Their account is being deleted.
  if (leader === undefined) return "not_leader";
  if (member === undefined) return "not_member";
  if (!canLead(present(members, presence), memberId, presence.absentSince(now))) return "away";
  return { isNew: yield* makeLeader(teamId, leaderId, member, now, leader) };
}

/** The members, and since when each of them is here. */
const present = (members: readonly Mate[], { onlineSince }: Presence): readonly OwnMate[] => members.map((mate) => ({ ...mate, onlineSince: onlineSince(mate.userId) }));

/** Who of the members leads a team that `leaderId` has led until now. */
const leaderAmong = (members: readonly Mate[], leaderId: string, presence: Presence, now: number): Member | undefined =>
  nextLeader(present(members, presence), leaderId, presence.absentSince(now));

/** Writes down who leads a team that is held, if it is not who led it before. `by`: who handed it over, if anybody did. */
function* makeLeader(teamId: string, before: string, leader: Member | undefined, now: number, by?: Member): Script<boolean> {
  if (leader === undefined || leader.userId === before) return false;
  yield { sql: `UPDATE teams SET leader_id = @2 WHERE id = @1`, values: [teamId, leader.userId] };
  yield* writeLine(teamId, "leader", leader, now, { by });
  return true;
}

interface Departure {
  readonly how: "left" | "removed" | "closed";
  readonly share?: number;
  readonly reason?: string | null;
  /** They leave a team in which nobody else is. */
  readonly isLast?: boolean;
  /** They did not leave by a press of their own, and have to be told. */
  readonly isNews?: boolean;
}

/** Takes a member who is held out of a team that is held, and writes down how that ended. */
function* depart(teamId: string, { userId }: Member, { how, share, reason, isLast = false, isNews = how !== "left" }: Departure, now: number): Script<void> {
  yield { sql: `DELETE FROM team_members WHERE user_id = @1`, values: [userId] };
  yield { sql: `UPDATE team_requests SET state = 'cancelled', decided_at = @2 WHERE user_id = @1 AND state = 'open'`, values: [userId, now] };
  // There is a row already if they left a team and founded this one. Nobody can go back into a closed team, so the one they
  // left before stays the one that is theirs to go back to, and to any other they wait from now on.
  if (!isLast) yield* forgetDeparture(userId);
  yield {
    sql: `INSERT INTO team_departures (user_id, team_id, left_at, how, share, reason, seen) VALUES (@1, @2, @3, @4, @5, @6, @7)
          ON CONFLICT (user_id) DO UPDATE SET left_at = excluded.left_at`,
    values: [userId, teamId, now, how, share ?? null, reason ?? null, isNews ? 0 : 1]
  };
}

function* forgetDeparture(userId: string): Script<void> {
  yield { sql: `DELETE FROM team_departures WHERE user_id = @1`, values: [userId] };
}

/** Ends a team in which nobody is any more. Nobody gets what is in its bank, and nobody waits for its answer. `byId`: who left it last, if anybody did. */
function* close(teamId: string, bank: number, byId: string | null, now: number): Script<void> {
  if (bank > 0) yield* moveBank({ teamId, delta: -bank, reason: "burned", ref: teamId, memberId: null, byId }, now);
  yield { sql: `SELECT id FROM users WHERE id IN (SELECT user_id FROM team_applications WHERE team_id = @1)`, values: [teamId], lock: "FOR KEY SHARE" };
  // A refusal that nobody has read yet stays to be read.
  yield { sql: `DELETE FROM team_applications WHERE team_id = @1 AND refused_at IS NULL`, values: [teamId] };
  yield { sql: `UPDATE teams SET closed_at = @2 WHERE id = @1`, values: [teamId, now] };
}

/** A team that this account leads, with both of them held. */
function* holdLed(leaderId: string, teamId: string): Script<{ readonly team: HeldTeam; readonly leader: Member } | undefined> {
  const team = yield* holdTeam(teamId);
  const leader = yield* holdAccount(leaderId);
  return team?.leader_id === leaderId && leader !== undefined ? { team, leader } : undefined;
}

function* disband(leaderId: string, teamId: string, now: number): Script<Done | "not_leader"> {
  const led = yield* holdLed(leaderId, teamId);
  if (led === undefined) return "not_leader";
  if (led.team.disbands_at !== null) return { isNew: false };
  const closesAt = now + DISBAND_MS;
  yield { sql: `UPDATE teams SET disbands_at = @2, disbands_by = @3 WHERE id = @1`, values: [teamId, closesAt, leaderId] };
  yield* writeLine(teamId, "disband", led.leader, now, { closesAt });
  return { isNew: true };
}

function* callOff(leaderId: string, teamId: string, now: number): Script<Done | CallOffRefusal> {
  const led = yield* holdLed(leaderId, teamId);
  if (led === undefined) return "not_leader";
  if (led.team.disbands_at === null) return { isNew: false };
  if (isDue(led.team, now)) return "too_late";
  yield { sql: `UPDATE teams SET disbands_at = NULL, disbands_by = NULL WHERE id = @1`, values: [teamId] };
  yield* writeLine(teamId, "kept", led.leader, now, { saved: false });
  return { isNew: true };
}

function* keep(userId: string, teamId: string, presence: Presence, now: number): Script<Done | KeepRefusal> {
  const team = yield* holdTeamToday(teamId, presence, now);
  const members = yield* holdMembers(teamId, now);
  const saver = members.find((member) => member.userId === userId);
  // Of a closed team nobody is a member.
  if (team === undefined || saver === undefined) return "not_member";
  if (team.disbands_at === null) return "not_disbanding";
  if (isDue(team, now)) return "too_late";
  if (team.disbands_by === userId) return "not_yours";
  yield { sql: `UPDATE teams SET payouts_from = disbands_at, disbands_at = NULL, disbands_by = NULL WHERE id = @1`, values: [teamId] };
  yield* writeLine(teamId, "kept", saver, now, { saved: true });

  const leaver = members.find((member) => member.userId === team.disbands_by);
  if (leaver !== undefined) {
    yield* depart(teamId, leaver, { how: "left", isNews: true }, now);
    yield* writeLine(teamId, "left", leaver, now);
  }
  const others = members.filter((member) => member !== leaver);
  yield* makeLeader(teamId, team.leader_id, leaderAmong(others, team.leader_id, presence, now), now);
  return { isNew: true };
}

/**
 * Whether the day has come is asked again now that the team is held: another server may have closed it since it was found,
 * or its leader called it off by a clock that is behind this one.
 */
function* closeDisbanded(teamId: string, presence: Presence, now: number): Script<Granted["paid"]> {
  const team = yield* holdTeam(teamId);
  if (team === undefined || !isDue(team, now)) return [];
  const purses = yield* holdWallets(yield* memberIds(teamId), now);
  const members = yield* holdMembers(teamId, now);
  const { bank } = yield* toToday(teamId, team, presence, now);
  const equal = Math.floor(bank / members.length);
  const paid: { userId: string; balance: number }[] = [];
  let rest = bank;
  for (const member of members) {
    const { userId } = member;
    // What the purse has no room for is burned with the rest: nobody is left to own it.
    const share = Math.min(equal, roomIn(purses.get(userId)!));
    if (share > 0) paid.push({ userId, balance: yield* payFromBank("share", { teamId, memberId: userId, amount: share, ref: teamId, byId: null }, now) });
    yield* depart(teamId, member, { how: "closed", share }, now);
    rest -= share;
  }
  yield* close(teamId, rest, null, now);
  return paid;
}

const signsRow = z.object({ name: z.string(), tag: z.string(), crest: z.string() });
type Signs = z.output<typeof signsRow>;

function* mend(mending: Mending, now: number): Script<Mended | MendRefusal> {
  const { teamId, name, tag } = mending;
  if ((yield* holdTeam(teamId)) === undefined) return "gone";
  const before = (yield* rowsOf(signsRow, { sql: `SELECT name, tag, crest FROM teams WHERE id = @1`, values: [teamId] }))[0]!;
  const after = signsAfter(before, mending);
  const changed = (["name", "tag", "crest"] as const).filter((sign) => after[sign] !== before[sign]);
  if (changed.length === 0) return { isNew: false, applicants: [] };
  const [nameKey, tagKey] = [name?.key ?? null, tag?.key ?? null];
  const isTaken = yield* taken(nameKey, tagKey, teamId);
  if (isTaken.name) return "name_taken";
  if (isTaken.tag) return "tag_taken";

  yield {
    sql: `UPDATE teams SET name = @2, name_key = COALESCE(@3, name_key), tag = @4, tag_key = COALESCE(@5, tag_key), crest = @6 WHERE id = @1`,
    values: [teamId, after.name, nameKey, after.tag, tagKey, after.crest]
  };
  const only = (signs: Signs): Partial<Signs> => Object.fromEntries(changed.map((sign) => [sign, signs[sign]]));
  yield auditOfMending(mending, mendedText(before, after, mending.reason), { before: only(before), after: only(after), reason: mending.reason }, now);
  yield* writeRenamed(teamId, now);
  const applicants = yield* rowsOf(userRow, { sql: `SELECT user_id FROM team_applications WHERE team_id = @1 ORDER BY user_id`, values: [teamId] });
  return { isNew: true, applicants: applicants.map(({ user_id }) => user_id) };
}

const signsAfter = (before: Signs, { name, tag, crest }: Mending): Signs => ({ name: name?.text ?? before.name, tag: tag?.text ?? before.tag, crest: crest ?? before.crest });

const auditOfMending = ({ teamId, ip }: Mending, summary: string, diff: object, now: number): Statement => ({
  sql: `INSERT INTO admin_audit_log (id, action, target_type, target_id, summary, diff_json, ip, created_at) VALUES (@1, 'team.mend', 'team', @2, @3, @4, @5, @6)`,
  values: [randomUUID(), teamId, summary, JSON.stringify(diff), ip ?? null, now]
});

/** For the list of the audit log. */
function mendedText(before: Signs, after: Signs, reason: string): string {
  const news = [
    ...(after.name === before.name ? [] : [`the name is “${after.name}” now`]),
    ...(after.tag === before.tag ? [] : [`the tag ${after.tag} (was ${before.tag})`]),
    ...(after.crest === before.crest ? [] : ["the crest the plain one"])
  ];
  return `Team “${before.name}”: ${news.join(", ")}: ${reason}`;
}

const UNIQUE_VIOLATION = "23505";

const DISBAND_MS = TEAM_CONFIG.disbandDays * DAY_MS;

/** Whether a team that is held is disbanded and its day has come. From then on nothing can save it. */
const isDue = ({ disbands_at: closesAt }: HeldTeam, now: number): boolean => closesAt !== null && closesAt <= now;

const REJOIN_MS = TEAM_CONFIG.rejoinDays * DAY_MS;
const APPLICATION_MS = TEAM_CONFIG.requestDays * DAY_MS;
/** A refusal waits so long to be read. */
const REFUSAL_MS = 90 * DAY_MS;

/** True of an application that waits for its answer. `since`: a parameter, `openSince`. */
const isOpen = (application: string, since: string): string => `${application}.refused_at IS NULL AND ${application}.created_at > ${since}`;
/** An application or a request that is not younger is over. */
const openSince = (now: number): number => now - APPLICATION_MS;

/** True of a request that has waited too long and is not written down as over. `since`: as for `isOpen`. */
const isOverdue = (since: string): string => `state = 'open' AND created_at <= ${since}`;
/** True of an application that has waited too long. `since`: as for `isOpen`. */
const isUnanswered = (since: string): string => `refused_at IS NULL AND created_at <= ${since}`;
/** True of a refusal from `unread` or before. */
const isForgotten = (unread: string): string => `refused_at <= ${unread}`;

const overApplicationRow = z.object({ team_id: z.string(), user_id: z.string() }).transform(({ team_id, user_id }) => ({ teamId: team_id, userId: user_id }));
type OverApplication = z.output<typeof overApplicationRow>;

function* apply(userId: string, teamId: string, now: number): Script<Done | JoinRefusal> {
  const team = yield* holdTeam(teamId);
  const applicant = yield* holdAccount(userId);
  if (team === undefined || applicant === undefined) return "gone";
  const standing = yield* standingTo(teamId, userId, now);
  if (standing !== "free") return standing === "member" ? "in_team" : standing;
  const asked = yield* rowsOf(userRow, {
    sql: `INSERT INTO team_applications (team_id, user_id, created_at) VALUES (@1, @2, @3)
          ON CONFLICT (team_id, user_id) DO UPDATE SET created_at = excluded.created_at, refused_at = NULL
             WHERE NOT (${isOpen("team_applications", "@4")}) RETURNING user_id`,
    values: [teamId, userId, now, openSince(now)]
  });
  return { isNew: asked.length > 0 };
}

/** The team is held here too: a leader who lets the applicant in at the same moment is either before this or finds nothing. */
function* cancelApplication(userId: string, teamId: string): Script<Done | "gone"> {
  const team = yield* holdTeam(teamId);
  const applicant = yield* holdAccount(userId);
  if (team === undefined || applicant === undefined) return "gone";
  const taken = yield* rowsOf(userRow, {
    sql: `DELETE FROM team_applications WHERE team_id = @1 AND user_id = @2 AND refused_at IS NULL RETURNING user_id`,
    values: [teamId, userId]
  });
  return taken.length > 0 ? { isNew: true } : "gone";
}

/** One row and no other lock: whoever holds it waits for nothing, so nobody can wait for this in a circle. */
function* endApplication(teamId: string, userId: string, now: number): Script<void> {
  yield { sql: `DELETE FROM team_applications WHERE team_id = @1 AND user_id = @2 AND ${isForgotten("@3")}`, values: [teamId, userId, now - REFUSAL_MS] };
  yield { sql: `UPDATE team_applications SET refused_at = @3 WHERE team_id = @1 AND user_id = @2 AND ${isUnanswered("@4")}`, values: [teamId, userId, now, openSince(now)] };
}

function* letIn({ leaderId, teamId, applicantId }: Answer, presence: Presence, now: number): Script<Done | JoinRefusal | "not_leader"> {
  const team = yield* holdTeamToday(teamId, presence, now);
  if (team?.leader_id !== leaderId) return "not_leader";
  const [leader, applicant] = yield* holdEach([leaderId, applicantId]);
  // Their account is being deleted.
  if (leader === undefined) return "not_leader";
  if (applicant === undefined) return "gone";
  // Asked first: whoever is let in elsewhere between the two has no application any more, and is found in that team.
  const isApplicant = yield* hasApplied(teamId, applicantId, now);
  const standing = yield* standingTo(teamId, applicantId, now);
  if (standing === "member") return { isNew: false };
  if (standing === "in_team") return "in_team";
  if (!isApplicant) return "gone";
  if (standing !== "free") return standing;
  if (!(yield* addMember(teamId, applicantId, now))) return "in_team";
  yield* forgetDeparture(applicantId);
  yield* writeLine(teamId, "joined", applicant, now, { by: leader });
  yield* startReading(teamId, applicantId);
  return { isNew: true };
}

function* refuse({ leaderId, teamId, applicantId }: Answer, now: number): Script<Done | "gone" | "not_leader"> {
  const team = yield* holdTeam(teamId);
  if (team?.leader_id !== leaderId) return "not_leader";
  if ((yield* holdAccount(applicantId)) === undefined || !(yield* hasApplied(teamId, applicantId, now))) return "gone";
  yield { sql: `UPDATE team_applications SET refused_at = @3 WHERE team_id = @1 AND user_id = @2`, values: [teamId, applicantId, now] };
  return { isNew: true };
}

function* remove({ leaderId, teamId, memberId, reason }: Removal, presence: Presence, now: number): Script<Removed | RemoveRefusal> {
  const team = yield* holdTeam(teamId);
  if (team?.leader_id !== leaderId) return "not_leader";
  if (memberId === leaderId) return "yourself";
  // Before the wallet is held: an account that is not there has none.
  if ((yield* standingTo(teamId, memberId, now)) !== "member") return "not_member";
  const purse = (yield* holdWallets([memberId], now)).get(memberId)!;
  const members = yield* holdMembers(teamId, now);
  const [leader, member] = [leaderId, memberId].map((id) => members.find(({ userId }) => userId === id));
  // Their account is being deleted.
  if (leader === undefined) return "not_leader";
  if (member === undefined) return "not_member";
  const { bank } = yield* toToday(teamId, team, presence, now);
  // What the wallet has no room for stays in the bank: the team goes on.
  const share = Math.min(shareOf(bank, members.length, (yield* givenBy(teamId)).get(memberId)), roomIn(purse));
  if (share > 0) yield* payFromBank("share", { teamId, memberId, amount: share, ref: `${teamId}:removed:${randomUUID()}`, byId: leaderId }, now);
  yield* depart(teamId, member, { how: "removed", share, reason }, now);
  yield* writeLine(teamId, "removed", member, now, { by: leader });
  return { share, balance: purse + share };
}

/** As much as each would get if the team were disbanded now, and never more than was `given`: nobody is let in for a share. */
export const shareOf = (bank: number, members: number, given = 0): number => Math.min(Math.floor(bank / members), given);

/** How many coins of a bank a purse can take. Prizes may have made it fuller than its limit. */
const roomIn = (purse: number): number => Math.max(0, WALLET_LIMIT - purse);

/**
 * What each member has put into the bank and the crystal since they joined; who has given nothing is not among them. What
 * they gave before they once left is the team's. The books are gone through once, however many members there are.
 */
const givenBy = (teamId: string): Script<ReadonlyMap<string, number>> => coinsOf(`${DEPOSITED} UNION ALL ${INVESTED}`, teamId);
/** The same of the crystal alone. */
const investedBy = (teamId: string): Script<ReadonlyMap<string, number>> => coinsOf(INVESTED, teamId);

const DEPOSITED = `
  SELECT m.user_id, l.delta AS coins FROM team_members m
    JOIN team_ledger l ON l.team_id = m.team_id AND l.member_id = m.user_id AND l.created_at >= m.joined_at AND l.reason = 'deposit'
   WHERE m.team_id = @1`;
const INVESTED = `
  SELECT m.user_id, i.amount AS coins FROM team_members m
    JOIN crystal_investments i ON i.team_id = m.team_id AND i.user_id = m.user_id AND i.created_at >= m.joined_at
   WHERE m.team_id = @1`;

/** The coins of such rows, added up for each member. */
function* coinsOf(rows: string, teamId: string): Script<ReadonlyMap<string, number>> {
  const sums = yield* rowsOf(z.object({ user_id: z.string(), coins: integer }), { sql: `SELECT user_id, SUM(coins) AS coins FROM (${rows}) AS given GROUP BY user_id`, values: [teamId] });
  return new Map(sums.map(({ user_id, coins }) => [user_id, coins]));
}

function* putIntoBank({ userId, teamId, pressId, amount }: Deposit, now: number): Script<Deposited | DepositRefusal> {
  assertCoins(amount);
  yield* holdTeam(teamId);
  const giver = yield* holdGiver(userId, now);
  if (giver === undefined) return "gone";
  const ref = `${teamId}:${pressId}`;
  const paid = yield* moveCoins({ userId, delta: -amount, reason: "team_deposit", ref, minBalance: 0, now });
  // The ledger knows the press again. It is answered so also when they have left since, or the team has closed.
  if (paid.ok && !paid.applied) return { balance: paid.balance, isNew: false };
  // Of a closed team nobody is a member.
  if ((yield* standingTo(teamId, userId, now)) !== "member") return "not_member";
  if (!paid.ok) return "insufficient_coins";
  yield* moveBank({ teamId, delta: amount, reason: "deposit", ref, memberId: userId, byId: userId }, now);
  yield* writeLine(teamId, "deposit", giver, now, { amount });
  return { balance: paid.balance, isNew: true };
}

function* invest({ userId, teamId, pressId, amount }: Deposit, presence: Presence, now: number): Script<Invested | InvestRefusal> {
  assertCoins(amount);
  const team = yield* holdTeam(teamId);
  const giver = yield* holdGiver(userId, now);
  if (giver === undefined) return "gone";
  const ref = `${teamId}:${pressId}`;
  const id = idOfPress(userId, ref);
  const [before] = yield* rowsOf(z.object({ amount: integer }), { sql: `SELECT amount FROM crystal_investments WHERE id = @1`, values: [id] });
  // It is answered so also when they have left since, the team has closed or the crystal takes no more.
  if (before !== undefined) return { amount: before.amount, balance: giver.purse, isNew: false };
  // Of a closed team nobody is a member.
  if (team === undefined || (yield* standingTo(teamId, userId, now)) !== "member") return "not_member";
  const taken = Math.min(amount, CRYSTAL_PRICE - team.invested);
  if (taken <= 0) return "finished";
  const paid = yield* moveCoins({ userId, delta: -taken, reason: "crystal_invest", ref, minBalance: 0, now });
  if (!paid.ok) return "insufficient_coins";
  const today = yield* toToday(teamId, team, presence, now);
  const grown = crystalLevel(team.invested + taken, today.played_days);
  // Never older than their joining, which may be by the clock of another server: it would count for nobody.
  yield {
    sql: `INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at)
          VALUES (@1, @2, @3, @4, COALESCE((SELECT joined_at FROM team_members WHERE user_id = @3 AND joined_at > @5), @5))`,
    values: [id, teamId, userId, taken, now]
  };
  yield { sql: `UPDATE teams SET invested = invested + @2, level = @3 WHERE id = @1`, values: [teamId, taken, grown] };
  yield* writeLine(teamId, "invested", giver, now, { amount: taken });
  yield* writeLevels(teamId, today.level, grown, now);
  yield* giveBack(teamId, { ...today, level: grown }, now);
  return { amount: taken, balance: paid.balance, isNew: true };
}

/** Who gives coins, held with their purse, and what is in it. `undefined`: the account is not there (any more). */
function* holdGiver(userId: string, now: number): Script<(Member & { readonly purse: number }) | undefined> {
  // Before the wallet is held: an account that is not there has none.
  if (!(yield* isThere(userId))) return undefined;
  const purse = (yield* holdWallets([userId], now)).get(userId)!;
  const giver = yield* holdAccount(userId);
  return giver && { ...giver, purse };
}

/** Less than nothing would be a way for anybody to take coins out of a bank, and for a leader to take them from a member. */
function assertCoins(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`${amount} is not an amount of coins.`);
}

function* request({ userId, teamId, pressId, amount, reason }: CoinRequest, now: number): Script<Requested | RequestRefusal> {
  assertCoins(amount);
  yield* holdTeam(teamId);
  const asker = yield* holdAccount(userId);
  // Of a closed team nobody is a member.
  if (asker === undefined || (yield* standingTo(teamId, userId, now)) !== "member") return "not_member";
  yield { sql: `UPDATE team_requests SET state = 'expired', decided_at = @2 WHERE user_id = @1 AND ${isOverdue("@3")}`, values: [userId, now, openSince(now)] };
  const requestId = idOfPress(userId, pressId);
  const written = yield* rowsOf(writtenRow, {
    sql: `INSERT INTO team_requests (id, team_id, user_id, amount, reason, state, created_at) VALUES (@1, @2, @3, @4, @5, 'open', @6) ON CONFLICT DO NOTHING RETURNING id`,
    values: [requestId, teamId, userId, amount, reason, now]
  });
  if (written.length === 0) {
    const before = yield* rowsOf(writtenRow, { sql: `SELECT id FROM team_requests WHERE id = @1`, values: [requestId] });
    return before.length > 0 ? { requestId, isNew: false } : "one_request";
  }
  yield* writeLine(teamId, "request", asker, now, { amount, requestId });
  return { requestId, isNew: true };
}

function* cancelRequest(userId: string, teamId: string, requestId: string, now: number): Script<Done | "gone"> {
  yield* holdTeam(teamId);
  const asker = yield* holdAccount(userId);
  const waiting = yield* openRequests(teamId, now);
  if (asker === undefined || !waiting.some((one) => one.requestId === requestId && one.userId === userId)) return "gone";
  yield* endRequest(requestId, { state: "cancelled" }, now);
  return { isNew: true };
}

function* decline({ leaderId, teamId, requestId, answer }: Decline, now: number): Script<Done | "gone" | "not_leader"> {
  const team = yield* holdTeam(teamId);
  if (team?.leader_id !== leaderId) return "not_leader";
  const wish = (yield* openRequests(teamId, now)).find((one) => one.requestId === requestId);
  if (wish === undefined) return "gone";
  const [leader, asker] = yield* holdEach([leaderId, wish.userId]);
  // Their account is being deleted.
  if (leader === undefined) return "not_leader";
  if (asker === undefined) return "gone";
  yield* endRequest(requestId, { state: "declined", answer }, now);
  yield* writeLine(teamId, "declined", asker, now, { by: leader, amount: wish.amount, requestId });
  return { isNew: true };
}

/** An approval holds the team too: it has either paid a request before this looks, or finds it over. */
function* expireRequests(teamId: string, now: number): Script<readonly string[]> {
  yield* holdTeam(teamId);
  const overdue = `team_id = @1 AND ${isOverdue("@2")}`;
  yield { sql: `SELECT id FROM users WHERE id IN (SELECT user_id FROM team_requests WHERE ${overdue})`, values: [teamId, openSince(now)], lock: "FOR KEY SHARE" };
  const ended = yield* rowsOf(writtenRow, { sql: `UPDATE team_requests SET state = 'expired', decided_at = @3 WHERE ${overdue} RETURNING id`, values: [teamId, openSince(now), now] });
  return ended.map(({ id }) => id);
}

const requestRow = z
  .object({ id: z.string(), user_id: z.string(), amount: integer, reason: z.string(), created_at: integer })
  .transform(({ id, user_id, created_at, ...row }) => ({ requestId: id, userId: user_id, ...row, at: created_at }));

/** The requests that wait for the leader of a team, at most one of each member, the first first. */
export function openRequests(teamId: string, now: number): Script<readonly z.output<typeof requestRow>[]> {
  return rowsOf(requestRow, {
    sql: `SELECT id, user_id, amount, reason, created_at FROM team_requests WHERE team_id = @1 AND state = 'open' AND created_at > @2 ORDER BY created_at, id`,
    values: [teamId, openSince(now)]
  });
}

interface RequestEnd {
  readonly state: "approved" | "declined" | "cancelled";
  /** Coins; there are some if it is approved, and only then. */
  readonly granted?: number | null;
  readonly answer?: string | null;
}

/** Ends a request that waits. The team is held, so nobody else does, and so is the account: its deletion takes the row along. */
function* endRequest(requestId: string, { state, granted = null, answer = null }: RequestEnd, now: number): Script<void> {
  yield { sql: `UPDATE team_requests SET state = @2, granted = @3, answer = @4, decided_at = @5 WHERE id = @1`, values: [requestId, state, granted, answer, now] };
}

function* grant({ leaderId, teamId, items }: Grant, now: number): Script<Granted | GrantRefusal> {
  items.forEach(({ amount }) => assertCoins(amount));
  const team = yield* holdTeam(teamId);
  const amounts = new Map(items.map(({ requestId, amount }) => [requestId, amount]));
  const waiting = (yield* openRequests(teamId, now)).flatMap((wish) => {
    const amount = amounts.get(wish.requestId);
    return amount === undefined ? [] : [{ ...wish, asked: wish.amount, amount }];
  });
  const refOf = (requestId: string): string => `${teamId}:${requestId}`;
  if (waiting.length === 0 && (yield* hasGiven(teamId, leaderId, [...amounts.keys()].map(refOf)))) return { paid: [] };
  if (team?.leader_id !== leaderId) return "not_leader";
  if (waiting.some(({ amount, asked }) => amount > asked)) return "more_than_asked";
  const payments = waiting.map(({ requestId, userId, amount }) => ({ memberId: userId, amount, ref: refOf(requestId), requestId }));
  return (yield* pay(teamId, team, payments, now)) ?? "gone";
}

function* give({ leaderId, teamId, pressId, memberId, amount }: Gift, now: number): Script<Granted | GiftRefusal> {
  assertCoins(amount);
  const team = yield* holdTeam(teamId);
  const ref = `${teamId}:${pressId}`;
  const refOfNth = (nth: number): string => `${ref}:${nth + 1}`;
  if (yield* hasGiven(teamId, leaderId, [ref, refOfNth(0)])) return { paid: [] };
  if (team?.leader_id !== leaderId) return "not_leader";
  const members = yield* memberIds(teamId);
  if (!members.includes(leaderId)) return "not_leader";
  // The leader is the first: without them nobody is paid, so the press is known again by that row, whoever else is left out.
  const each = [leaderId, ...members.filter((id) => id !== leaderId)].map((id, nth) => ({ memberId: id, amount, ref: refOfNth(nth) }));
  const payments = memberId === null ? each : members.filter((id) => id === memberId).map((id) => ({ memberId: id, amount, ref }));
  return (yield* pay(teamId, team, payments, now, memberId === null ? amount : undefined)) ?? "not_member";
}

/** Whether this leader has given for one of the refs. Such a press is told so also when they lead the team no more, or it is closed. */
function* hasGiven(teamId: string, leaderId: string, refs: readonly string[]): Script<boolean> {
  if (refs.length === 0) return false;
  const rows = yield* rowsOf(z.object({ ref: z.string() }), {
    sql: `SELECT ref FROM team_ledger WHERE team_id = @1 AND by_id = @2 AND reason = 'grant' AND ref IN (${refs.map((_, n) => `@${n + 3}`).join(", ")})`,
    values: [teamId, leaderId, ...refs]
  });
  return rows.length > 0;
}

/** Coins for a member. No two payments of one deed are for the same. */
interface Payment {
  readonly memberId: string;
  readonly amount: number;
  /** Of its row in both books. */
  readonly ref: string;
  /** What it answers, if it was asked for. */
  readonly requestId?: string;
}

interface Due extends Payment {
  readonly member: Member;
  /** How many coins their purse can take. */
  readonly room: number;
}

/** Why a bank can not make all of these payments. */
function refusalOf(due: readonly Due[], bank: number): "insufficient_bank" | WalletFull | undefined {
  if (due.reduce((sum, { amount }) => sum + amount, 0) > bank) return "insufficient_bank";
  const [full] = due.filter(({ amount, room }) => amount > room).sort((one, other) => one.room - other.room);
  return full && { walletFull: { name: full.member.name, room: full.room } };
}

/**
 * The one way coins go from the bank of a team that is held to its members by the hand of its leader: all of the payments
 * are made, or none. Left out is only who is not there any more, for their account is being deleted at this moment;
 * `undefined`: that is everybody. `toEach`: what each member gets, if it is one gift to all of them; the chat tells that in one line.
 */
function* pay(teamId: string, { leader_id: leaderId, bank, payouts_from }: HeldTeam, payments: readonly Payment[], now: number, toEach?: number): Script<Granted | PayRefusal | undefined> {
  if (payouts_from !== null && payouts_from > now) return "payouts_wait";
  const purses = yield* holdWallets(payments.map(({ memberId }) => memberId), now);
  const members = new Map((yield* holdMembers(teamId, now)).map((member) => [member.userId, member]));
  const leader = members.get(leaderId);
  if (leader === undefined) return "not_leader";
  const due = payments.flatMap((payment): Due[] => {
    const member = members.get(payment.memberId);
    return member === undefined ? [] : [{ ...payment, member, room: roomIn(purses.get(payment.memberId)!) }];
  });
  if (due.length === 0) return undefined;
  const refusal = refusalOf(due, bank);
  if (refusal !== undefined) return refusal;

  const paid: { userId: string; balance: number }[] = [];
  for (const { member, amount, ref, requestId } of due) {
    const { userId } = member;
    const balance = yield* payFromBank("grant", { teamId, memberId: userId, amount, ref, byId: leaderId }, now);
    if (requestId !== undefined) yield* endRequest(requestId, { state: "approved", granted: amount }, now);
    paid.push({ userId, balance });
  }
  yield* tellGiven(teamId, leader, due, toEach, now);
  return { paid };
}

/** Says in the chat what the leader has given: each payment, or one gift `toEach` in one line. Who takes coins for themself was given them by nobody. */
function* tellGiven(teamId: string, leader: Member, due: readonly Due[], toEach: number | undefined, now: number): Script<void> {
  if (toEach !== undefined) return yield* writeLine(teamId, "gaveEach", leader, now, { by: leader, amount: toEach });
  for (const { member, amount, requestId } of due) yield* writeLine(teamId, "granted", member, now, { by: member === leader ? undefined : leader, amount, requestId });
}

interface BankPayment extends Pick<Payment, "memberId" | "amount" | "ref"> {
  readonly teamId: string;
  readonly byId: string | null;
}

/** Moves coins out of the bank of a team that is held into a member's purse that is held. Answers what the member has then. */
function* payFromBank(reason: "grant" | "share", { teamId, memberId, amount, ref, byId }: BankPayment, now: number): Script<number> {
  const purse = yield* moveCoins({ userId: memberId, delta: amount, reason: `team_${reason}`, ref, now });
  // Else they would leave the bank and be nowhere.
  if (!purse.ok || !purse.applied) throw new Error(`The purse did not take the coins of ${ref}.`);
  yield* moveBank({ teamId, delta: -amount, reason, ref, memberId, byId }, now);
  return purse.balance;
}

function* isThere(userId: string): Script<boolean> {
  return (yield* rowsOf(userRow, { sql: `SELECT id AS user_id FROM users WHERE id = @1`, values: [userId] })).length > 0;
}

const sumsRow = z
  .object({
    name: z.string(),
    tag: z.string(),
    joined_at: integer.nullable(),
    leads: integer,
    deposited: integer,
    invested: integer,
    granted: integer,
    shares: integer
  })
  .transform(({ joined_at, leads, ...row }): TeamSums => ({ ...row, joinedAt: joined_at, isLeader: leads === 1 }));

const movedFor = (reason: BankReason, sign: "" | "-"): string => `COALESCE(SUM(CASE WHEN c.reason = '${reason}' THEN ${sign}c.delta END), 0)`;
/** Parameter: the account. Every row of `c` is coins it has moved, or that it is a member. */
const SUMS_SQL = `
  SELECT t.name, t.tag, m.joined_at, CASE WHEN m.user_id = t.leader_id THEN 1 ELSE 0 END AS leads,
         ${movedFor("deposit", "")} AS deposited, COALESCE(SUM(c.invested), 0) AS invested, ${movedFor("grant", "-")} AS granted, ${movedFor("share", "-")} AS shares
    FROM (SELECT team_id, reason, delta, 0 AS invested FROM team_ledger WHERE member_id = @1
           UNION ALL
          SELECT team_id, '', 0, amount FROM crystal_investments WHERE user_id = @1
           UNION ALL
          SELECT team_id, '', 0, 0 FROM team_members WHERE user_id = @1) c
    JOIN teams t ON t.id = c.team_id
    LEFT JOIN team_members m ON m.team_id = t.id AND m.user_id = @1
   GROUP BY t.id, t.name, t.tag, t.leader_id, t.created_at, m.joined_at, m.user_id
   ORDER BY t.created_at, t.id`;

const movementRow = z.object({ created_at: integer, delta: integer, balance: integer, reason: z.string(), member_id: z.string().nullable(), by_id: z.string().nullable() });

const history = (userId: string, limit: number, before: number): Script<readonly Movement[]> =>
  movements(`team_id = (SELECT team_id FROM team_members WHERE user_id = @1) AND created_at < @2`, [userId, before], limit);

/** Rows of the books of one bank, the newest first. `which` names it, with `values` as its parameters. */
export function* movements(which: string, values: readonly (string | number)[], limit: number, offset = 0): Script<readonly Movement[]> {
  const rows = yield* rowsOf(movementRow, {
    sql: `SELECT created_at, delta, balance, reason, member_id, by_id FROM team_ledger
           WHERE ${which}
           ORDER BY created_at DESC LIMIT @${values.length + 1} OFFSET @${values.length + 2}`,
    values: [...values, limit, offset]
  });
  const people = yield* peopleOf(rows.flatMap(({ member_id, by_id }) => [member_id, by_id]));
  const personOf = (id: string | null): FriendPerson | null => people.find((one) => one.userId === id) ?? null;
  return rows.map(({ created_at, member_id, by_id, ...row }) => ({ at: created_at, ...row, member: personOf(member_id), by: personOf(by_id) }));
}

/** How an account stands to a team that is held. Only who is "free" can become a member now, if the account is held too. */
function* standingTo(teamId: string, userId: string, now: number): Script<"member" | "in_team" | "waits" | "full" | "free"> {
  const [row] = yield* rowsOf(z.object({ standing: z.enum(["member", "in_team", "waits", "full", "free"]) }), {
    sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM team_members WHERE user_id = @1 AND team_id = @2) THEN 'member'
                      WHEN EXISTS (SELECT 1 FROM team_members WHERE user_id = @1) THEN 'in_team'
                      WHEN EXISTS (SELECT 1 FROM team_departures WHERE user_id = @1 AND team_id <> @2 AND how = 'left' AND left_at > @3) THEN 'waits'
                      WHEN (SELECT COUNT(*) FROM team_members WHERE team_id = @2) >= @4 THEN 'full'
                      ELSE 'free' END AS standing`,
    values: [userId, teamId, now - REJOIN_MS, TEAM_CONFIG.maxMembers]
  });
  return row!.standing;
}

function* hasApplied(teamId: string, userId: string, now: number): Script<boolean> {
  const open = yield* rowsOf(userRow, {
    sql: `SELECT a.user_id FROM team_applications a WHERE a.team_id = @1 AND a.user_id = @2 AND ${isOpen("a", "@3")}`,
    values: [teamId, userId, openSince(now)]
  });
  return open.length > 0;
}

/** True of an application `a` the leader has to answer. Whoever is in another team by now waits for nothing, also where the two crossed. */
const isWaiting = (since: string): string => `${isOpen("a", since)} AND NOT EXISTS (SELECT 1 FROM team_members other WHERE other.user_id = a.user_id)`;

export function applicants(teamId: string, now: number): Script<readonly FriendPerson[]> {
  return rowsOf(person, {
    sql: `SELECT ${PERSON_COLUMNS} FROM team_applications a JOIN users u ON u.id = a.user_id
           WHERE a.team_id = @1 AND ${isWaiting("@2")}
           ORDER BY a.created_at, a.user_id`,
    values: [teamId, openSince(now)]
  });
}

const hearerRow = z
  .object({ user_id: z.string(), team_id: z.string(), leader_id: z.string(), last_seq: integer, read_seq: integer, back_level: integer, unread: integer, waiting: integer })
  .transform(
    ({ user_id, team_id, leader_id, last_seq, read_seq, back_level, unread, waiting }): Hearer => ({
      userId: user_id,
      teamId: team_id,
      isLeader: user_id === leader_id,
      lastSeq: last_seq,
      readSeq: read_seq,
      backLevel: back_level,
      unread: { team: unread, teamRequests: waiting }
    })
  );

/** One question, and so one moment for all of it. Nobody is a member of a closed team. */
function hearers(by: "m.team_id" | "m.user_id", id: string, now: number): Script<readonly Hearer[]> {
  return rowsOf(hearerRow, {
    sql: `SELECT m.user_id, m.team_id, t.leader_id, t.last_seq, m.read_seq, t.back_level, ${unreadBy("@2")} AS unread,
                 CASE WHEN t.leader_id <> m.user_id THEN 0
                      ELSE (SELECT COUNT(*) FROM team_requests r WHERE r.team_id = t.id AND r.state = 'open' AND r.created_at > @3)
                         + (SELECT COUNT(*) FROM team_applications a WHERE a.team_id = t.id AND ${isWaiting("@3")}) END AS waiting
            FROM team_members m JOIN teams t ON t.id = m.team_id WHERE ${by} = @1`,
    values: [id, keptSince(now), openSince(now)]
  });
}

function* applicationsOf(userId: string, now: number): Script<Applications> {
  const waiting = yield* rowsOf(listedRow, {
    sql: listedSql(`WHERE t.id IN (SELECT a.team_id FROM team_applications a WHERE a.user_id = @2 AND ${isOpen("a", "@3")})`),
    values: [awakeSince(now), userId, openSince(now)]
  });
  const refusedBy = yield* rowsOf(z.object({ id: z.string(), name: z.string() }).transform(({ id, name }) => ({ teamId: id, name })), {
    sql: `SELECT t.id, t.name FROM team_applications a JOIN teams t ON t.id = a.team_id
           WHERE a.user_id = @1 AND a.refused_at IS NOT NULL ORDER BY a.refused_at, t.id`,
    values: [userId]
  });
  return { waiting, refusedBy };
}

const ownRow = z
  .object({
    id: z.string(),
    name: z.string(),
    tag: z.string(),
    crest: z.string(),
    level: integer,
    invite_code: z.string(),
    bank: integer,
    invested: integer,
    played_days: integer,
    leader_id: z.string(),
    disbands_at: integer.nullable(),
    disbands_by: z.string().nullable(),
    payouts_from: integer.nullable(),
    income: integer.nullable(),
    paid_level: integer.nullable(),
    shown_day: z.string().nullable(),
    shown_level: integer
  })
  .transform(({ id, invite_code, invested, played_days, leader_id, disbands_at, disbands_by, payouts_from, income, paid_level, shown_day, shown_level, ...team }) => ({
    teamId: id,
    ...team,
    crystal: { invested, playedDays: played_days, knownLevel: shown_level },
    yesterday: income === null || paid_level === null ? null : { income, level: paid_level, shownDay: shown_day },
    inviteCode: invite_code,
    leaderId: leader_id,
    disbandsAt: disbands_at,
    disbandsBy: disbands_by,
    payoutsFrom: payouts_from
  }));

/** Nothing is held: others may change the team between two of the questions. Whoever is out of it by the second reads nothing of it. */
function* ownTeam(userId: string, presence: Presence, now: number): Script<OwnTeam | undefined> {
  const today = utcDayStart(now);
  const day = utcDayKey(today - DAY_MS);
  // What is in the bank and what has come into it are read at one moment.
  const [row] = yield* rowsOf(ownRow, {
    sql: `SELECT t.id, t.name, t.tag, t.crest, t.level, t.invite_code, t.bank, t.invested, t.played_days, t.leader_id, t.disbands_at, t.disbands_by, t.payouts_from,
                 d.income, d.level AS paid_level, m.shown_day, m.shown_level
            FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN team_days d ON d.team_id = t.id AND d.day = @2 AND d.income > 0
           WHERE m.user_id = @1`,
    values: [userId, day]
  });
  if (row === undefined) return undefined;
  const { yesterday, ...team } = row;
  const { teamId, leaderId } = team;
  const members = [...present(yield* rowsOf(mateRow, matesOf(teamId, now)), presence)].sort((one, other) => one.joinedAt - other.joinedAt || (one.userId < other.userId ? -1 : 1));
  if (!members.some((mate) => mate.userId === userId)) return undefined;
  const requests = yield* openRequests(teamId, now);
  const forLeader = leaderId === userId ? { applicants: yield* applicants(teamId, now), given: yield* givenBy(teamId) } : null;
  const paid = yesterday && {
    day,
    income: yesterday.income,
    own: (yield* playersOn(teamId, today - DAY_MS)).has(userId) ? crystalPart(yesterday.level) : 0,
    isSeen: yesterday.shownDay === day
  };
  return { ...team, crystal: { ...team.crystal, paid }, playedToday: yield* playersOn(teamId, today), members, investedBy: yield* investedBy(teamId), requests, forLeader };
}

function* leadership(userId: string, presence: Presence, now: number): Script<Leadership | undefined> {
  const [team] = yield* rowsOf(z.object({ id: z.string(), leader_id: z.string() }), {
    sql: `SELECT t.id, t.leader_id FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = @1`,
    values: [userId]
  });
  if (team === undefined) return undefined;
  return { teamId: team.id, leaderId: team.leader_id, members: present(yield* rowsOf(mateRow, matesOf(team.id, now)), presence) };
}

/** A team that is closed keeps its row, and so its name. */
const DEPARTED_SQL = `
  SELECT d.team_id, t.name, d.left_at, d.how, COALESCE(d.share, 0) AS share, d.reason, d.seen FROM team_departures d JOIN teams t ON t.id = d.team_id WHERE d.user_id = @1`;
const departedRow = z
  .object({ team_id: z.string(), name: z.string(), left_at: integer, how: z.enum(["left", "removed", "closed"]), share: integer, reason: z.string().nullable(), seen: integer })
  .transform(({ team_id, name, left_at, seen, ...row }): Departed => ({ teamId: team_id, team: name, at: left_at, ...row, isSeen: seen === 1 }));

/** The same rule as in `standingTo`, for the page to say it before the press. */
export const waitAfter = (departed: Departed | undefined, now: number): Wait | null =>
  departed?.how === "left" && departed.at > now - REJOIN_MS ? { until: departed.at + REJOIN_MS, butFor: departed.teamId } : null;

function* sawEnding(userId: string, at: number): Script<void> {
  yield { sql: `UPDATE team_departures SET seen = 1 WHERE user_id = @1 AND left_at = @2`, values: [userId, at] };
}

function* sawIncome(userId: string, teamId: string, day: string): Script<void> {
  yield { sql: `UPDATE team_members SET shown_day = @3 WHERE user_id = @1 AND team_id = @2 AND COALESCE(shown_day, '') < @3`, values: [userId, teamId, day] };
}

function* sawLevel(userId: string, teamId: string, level: number): Script<void> {
  yield { sql: `UPDATE team_members SET shown_level = @3 WHERE user_id = @1 AND team_id = @2 AND shown_level < @3`, values: [userId, teamId, level] };
}

const flag = integer.transform((value) => value === 1);
const takenRow = z.object({ name: flag, tag: flag });
/** The open teams with one of the two keys. Each of the keys has an index of its own; `null` is nobody's. */
const TAKEN_SQL = `
  SELECT 1 AS name, 0 AS tag FROM teams WHERE name_key = @1 AND closed_at IS NULL AND id <> @3
   UNION ALL
  SELECT 0 AS name, 1 AS tag FROM teams WHERE tag_key = @2 AND closed_at IS NULL AND id <> @3`;

/** `butBy`: a team that is not in its own way. */
function* taken(nameKey: string | null, tagKey: string | null, butBy = ""): Script<{ readonly name: boolean; readonly tag: boolean }> {
  const rows = yield* rowsOf(takenRow, { sql: TAKEN_SQL, values: [nameKey, tagKey, butBy] });
  return { name: rows.some(({ name }) => name), tag: rows.some(({ tag }) => tag) };
}

function* sawRefusal(userId: string, teamId: string): Script<void> {
  yield { sql: `DELETE FROM team_applications WHERE user_id = @1 AND team_id = @2 AND refused_at IS NOT NULL`, values: [userId, teamId] };
}

/** True of a team in which somebody was here lately. Parameter 1: `awakeSince`. */
const IS_AWAKE = "MAX(u.last_seen_at) > @1";
const awakeSince = (now: number): number => now - AWAY_MS;

const listedRow = z
  .object({
    id: z.string(),
    name: z.string(),
    tag: z.string(),
    crest: z.string(),
    level: integer,
    members: integer,
    is_awake: integer,
    leader: z.string().nullable(),
    leader_seen_at: integer.nullable()
  })
  .transform(
    ({ id, leader, leader_seen_at, is_awake, ...team }): ListedTeam => ({
      teamId: id,
      ...team,
      isAwake: is_awake === 1,
      leader: leader === null ? null : { name: leader, lastSeenAt: leader_seen_at }
    })
  );

/**
 * Teams as those outside see them, in the order of the list. One question for all of them, however many there are. A closed
 * team is never among them: nobody is in it.
 */
const listedSql = (which: string, having = ""): string => `
  SELECT t.id, t.name, t.tag, t.crest, t.level, COUNT(*) AS members, CASE WHEN ${IS_AWAKE} THEN 1 ELSE 0 END AS is_awake,
         MAX(CASE WHEN u.id = t.leader_id THEN u.username END) AS leader, MAX(CASE WHEN u.id = t.leader_id THEN u.last_seen_at END) AS leader_seen_at
    FROM teams t JOIN team_members m ON m.team_id = t.id JOIN users u ON u.id = m.user_id
   ${which}
   GROUP BY t.id ${having}
   ORDER BY t.level DESC, COUNT(*) DESC, t.created_at, t.id`;

const toJoin = (limit: number, now: number): Script<readonly ListedTeam[]> =>
  rowsOf(listedRow, { sql: `${listedSql("", `HAVING COUNT(*) < @2 AND ${IS_AWAKE}`)} LIMIT @3`, values: [awakeSince(now), TEAM_CONFIG.maxMembers, limit] });

function* weekTable(limit: number, now: number): Script<readonly RatedTeam[]> {
  const [ratings, ranks] = [yield* ratingsNow(now), yield* ranksOnMonday(now)];
  const awake = yield* rowsOf(listedRow, { sql: listedSql("WHERE t.id IN (SELECT team_id FROM team_weeks WHERE week = @2)", `HAVING ${IS_AWAKE}`), values: [awakeSince(now), weekShown(now)] });
  const teams = awake.flatMap((team) => {
    const rating = ratings.get(team.teamId);
    return rating === undefined ? [] : [{ ...team, rating, rank: ranks.get(team.teamId) ?? null }];
  });
  // Equal ones stay in the order they were read in.
  return teams.sort((one, other) => other.rating - one.rating).slice(0, limit);
}

const heldRow = bookRow.extend({ name: z.string(), leader_id: z.string(), bank: integer, back_level: integer, disbands_at: integer.nullable(), disbands_by: z.string().nullable(), payouts_from: integer.nullable() });
type HeldTeam = z.output<typeof heldRow>;

/** An open team, held to the end of the transaction: until then nobody else changes it, its members, their requests or its bank. */
function* holdTeam(teamId: string): Script<HeldTeam | undefined> {
  const [team] = yield* rowsOf(heldRow, {
    sql: `SELECT name, leader_id, bank, closed_through, invested, played_days, level, back_level, disbands_at, disbands_by, payouts_from FROM teams WHERE id = @1 AND closed_at IS NULL`,
    values: [teamId],
    lock: "FOR UPDATE"
  });
  return team;
}

/** The same with the books of every day that is over closed: for whoever changes the members, so that each day counts those of then. */
function* holdTeamToday(teamId: string, presence: Presence, now: number): Script<HeldTeam | undefined> {
  const team = yield* holdTeam(teamId);
  return team && (yield* toToday(teamId, team, presence, now));
}

/**
 * Closes the books of every day that is over for a team that is held, pays into its bank what they bring, and says in its chat
 * which levels have come with them; the members of now are given back what those bring. The first time in a week they are the
 * ones the team counts with in its table. Answers the team as it is then: what was in the bank before is not to be shared any more.
 * A new line pushes old ones out, and whose they are is held for that: so whoever needs purses holds them before.
 */
function* toToday(teamId: string, team: HeldTeam, { isCrystalOn }: Presence, now: number): Script<HeldTeam> {
  const crystal = yield* closeDays(teamId, team, now);
  if (hasWeekBegun(team.closed_through, now)) {
    yield* holdMembers(teamId, now);
    yield* keepTeam(teamId, now);
  }
  const income = isCrystalOn?.() ? yield* payDays(teamId, now) : 0;
  yield* writeLevels(teamId, team.level, crystal.level, now);
  const today = { ...team, ...crystal, bank: team.bank + income };
  return { ...today, back_level: yield* giveBack(teamId, today, now) };
}

/** True of a team at one of the levels that give something back, if its members have not had it. */
const OWES_MEMBERS = `(${CRYSTAL_BACK.levels.map((level) => `level >= ${level} AND back_level < ${level}`).join(" OR ")})`;

const backRow = z.object({ user_id: z.string(), back_until: integer, coins: integer });

/**
 * Lays ready for each member of a team that is held a part of the coins they have put into its crystal, if it has reached one of
 * the levels that bring this since the last time: once for all of them it has passed. And writes down who keeps the trophy of
 * those levels. Answers up to which of them that is done now.
 *
 * Where one level ends and the next begins is told by how many of a member's coins have had their part, and not by time: many
 * coins can go in at one moment. Those too few for a whole coin count for the next level.
 */
function* giveBack(teamId: string, { name, level, back_level }: Pick<HeldTeam, "name" | "level" | "back_level">, now: number): Script<number> {
  const reached = CRYSTAL_BACK.levels.filter((one) => one <= level).at(-1) ?? 0;
  if (reached <= back_level) return back_level;
  yield { sql: `UPDATE teams SET back_level = @2 WHERE id = @1`, values: [teamId, reached] };
  const givers = yield* rowsOf(backRow, {
    sql: `SELECT m.user_id, m.back_until, SUM(given.coins) AS coins FROM (${INVESTED}) AS given JOIN team_members m ON m.user_id = given.user_id GROUP BY m.user_id, m.back_until`,
    values: [teamId]
  });
  if (givers.length === 0) return reached;
  // Who is not there any more is being deleted.
  const there = yield* holdAccounts(givers.map(({ user_id }) => user_id));
  const crowns = CRYSTAL_KEEPERS.levels.filter((one) => one > back_level && one <= reached);
  for (const { user_id: userId, back_until, coins } of givers.filter(({ user_id }) => there.has(user_id))) {
    const back = Math.floor(((coins - back_until) * CRYSTAL_BACK.percent) / 100);
    if (back > 0) {
      yield* layCoins({ userId, ref: `${teamId}:${reached}`, coins: back, reason: "crystal_back", why: { of: "crystalBack", team: name, level: reached } }, now);
      yield { sql: `UPDATE team_members SET back_until = back_until + @2 WHERE user_id = @1`, values: [userId, (back * 100) / CRYSTAL_BACK.percent] };
    }
    for (const crown of crowns.filter((one) => coins >= keeperCoins(one))) {
      yield { sql: `INSERT INTO crystal_keepers (user_id, level, team_id, created_at) VALUES (@1, @2, @3, @4) ON CONFLICT DO NOTHING`, values: [userId, crown, teamId, now] };
    }
  }
  return reached;
}

const owedRow = z.object({ day: z.string(), active: integer, level: integer });

/**
 * Pays into the bank of a team that is held what its crystal owes for days that are closed, the oldest first, and answers how
 * many coins that is. Each day by what stands in its row, whatever the team is now: also those that were closed while the
 * crystal was switched off, or by a release that did not pay. A day that brings nothing is paid too, with 0.
 */
function* payDays(teamId: string, now: number): Script<number> {
  let sum = 0;
  for (const { day, active, level } of yield* rowsOf(owedRow, { sql: `SELECT day, active, level FROM team_days WHERE team_id = @1 AND income IS NULL ORDER BY day`, values: [teamId] })) {
    const income = crystalIncome(level, active);
    yield { sql: `UPDATE team_days SET income = @3 WHERE team_id = @1 AND day = @2`, values: [teamId, day, income] };
    if (income > 0) yield* moveBank({ teamId, delta: income, reason: "income", ref: day, memberId: null, byId: null }, now);
    sum += income;
  }
  return sum;
}

function* closeBooks(teamId: string, presence: Presence, now: number): Script<ClosedDays> {
  const team = yield* holdTeam(teamId);
  if (team === undefined) return { isNew: false, income: 0 };
  const { level, back_level, bank } = yield* toToday(teamId, team, presence, now);
  return { isNew: level !== team.level || back_level !== team.back_level, income: bank - team.bank };
}

/** The members of a team that is held, as long as nobody of them is deleted. For whoever has to hold their wallets before `holdMembers`. */
function* memberIds(teamId: string): Script<readonly string[]> {
  return (yield* rowsOf(userRow, { sql: `SELECT user_id FROM team_members WHERE team_id = @1`, values: [teamId] })).map(({ user_id }) => user_id);
}

export const mateRow = person.and(
  z
    .object({ joined_at: integer, last_seen_at: integer.nullable(), is_banned: integer })
    .transform(({ joined_at, last_seen_at, is_banned }) => ({ joinedAt: joined_at, lastSeenAt: last_seen_at ?? 0, isBanned: is_banned === 1 }))
);

/** True of an account that is banned. Both are written as the question names them. */
export const isBanned = (userId: string, now: string): string => `EXISTS (SELECT 1 FROM bans WHERE user_id = ${userId} AND ${isActiveBan(now)})`;

/** The members of a team, in no particular order. Of `team_members` nothing is read but by a question within, so that no lock is taken there. */
export const matesOf = (teamId: string, now: number): Statement => ({
  sql: `SELECT ${PERSON_COLUMNS}, u.last_seen_at, (SELECT joined_at FROM team_members m WHERE m.user_id = u.id) AS joined_at,
               CASE WHEN ${isBanned("u.id", "@2")} THEN 1 ELSE 0 END AS is_banned
          FROM users u WHERE u.id IN (SELECT user_id FROM team_members WHERE team_id = @1)`,
  values: [teamId, now]
});

/**
 * The members of a team that is held. None of their accounts is deleted before the end of the transaction, and none that
 * is being deleted is among them. Only the accounts are locked, not their rows in `team_members`: a deletion that has the
 * account would wait for those.
 */
function holdMembers(teamId: string, now: number): Script<readonly Mate[]> {
  return rowsOf(mateRow, { ...matesOf(teamId, now), lock: "FOR KEY SHARE" });
}

/** Accounts that are not deleted before the end of the transaction, in the order of `userIds`; none where one is by now. */
function* holdEach(userIds: readonly string[]): Script<readonly (Member | undefined)[]> {
  const names = yield* holdAccounts(userIds);
  return userIds.map((userId) => {
    const name = names.get(userId);
    return name === undefined ? undefined : { userId, name };
  });
}

function* holdAccount(userId: string): Script<Member | undefined> {
  return (yield* holdEach([userId]))[0];
}

/** Why coins came into a bank or left it. */
type BankReason = "deposit" | "grant" | "share" | "burned" | "income";

interface BankMovement {
  readonly teamId: string;
  readonly delta: number;
  readonly reason: BankReason;
  readonly ref: string;
  /** Whose coins they were or are now; null: nobody's. */
  readonly memberId: string | null;
  /** Who did it; null: nobody, its day had come. */
  readonly byId: string | null;
}

/**
 * The one way coins come into the bank of a team that is held, or leave it: with their row in its books. A row is at least
 * a millisecond younger than the last one of that bank: by their time alone they stand in the order in which the balance
 * went from one to the next, also those of one moment and of two servers whose clocks differ.
 */
function* moveBank({ teamId, delta, reason, ref, memberId, byId }: BankMovement, now: number): Script<void> {
  const [team] = yield* rowsOf(z.object({ bank: integer }), { sql: `UPDATE teams SET bank = bank + @2 WHERE id = @1 RETURNING bank`, values: [teamId, delta] });
  yield {
    sql: `INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at)
          VALUES (@1, @2, @3, @4, @5, @6, @7, @8, COALESCE((SELECT MAX(created_at) + 1 FROM team_ledger WHERE team_id = @2 AND created_at >= @9), @9))`,
    values: [randomUUID(), teamId, delta, team!.bank, reason, ref, memberId, byId, now]
  };
}
