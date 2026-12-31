import { CRYSTAL_PRICE, type MyTeam, type TeamHistory, type TeamTable, type TeamToJoin } from "@domino-poker/shared";

import type { FriendPerson } from "../storage/FriendStore.js";
import { shareOf, type Applications, type Departed, type ListedTeam, type Movement, type OwnMate, type OwnTeam, type RatedTeam, type Wait } from "../storage/TeamStore.js";
import type { MatesLooks } from "./matesLooks.js";
import { canLead, nextLeader } from "./nextLeader.js";

/**
 * What of a team is told to whom, as `@domino-poker/shared` describes it (`teams/protocol.ts`). Everything the store reads
 * names accounts by their id; nothing that goes out of here does.
 */

type InTeam = Exclude<MyTeam, { readonly role: "none" }>;
type AsLeader = Extract<MyTeam, { readonly role: "leader" }>;
type Outside = Extract<MyTeam, { readonly role: "none" }>;
type Person = InTeam["members"][number]["player"];

const publicly = ({ publicKey, name, avatar }: FriendPerson): Person => ({ u: publicKey, name, avatar });

/** What is told of a team besides what it is itself, or decides what its members may do now. */
export interface Circumstances {
  /** Its place in the table on Monday (`TeamStore.rankOf`). */
  readonly rank: number | null;
  readonly now: number;
  /** Who was last seen then or before is away (`nextLeader`). */
  readonly absentSince: number;
  /** The switch `teamPayouts`. */
  readonly arePayoutsOn: boolean;
  /** The switch `crystal`. */
  readonly isCrystalOn: boolean;
  readonly depositNeeds: InTeam["depositNeeds"];
  readonly looks: MatesLooks;
}

/** A team for `me`, one of its members. */
export function toMember(team: OwnTeam, me: string, around: Circumstances): InTeam {
  const { rank, now, isCrystalOn, depositNeeds } = around;
  const { teamId, name, tag, crest, level, bank, crystal, members, disbandsAt, disbandsBy } = team;
  const playerOf = (userId: string | null): Person | null => {
    const mate = members.find((one) => one.userId === userId);
    return mate === undefined ? null : publicly(mate);
  };
  const all = {
    teamId,
    name,
    tag,
    crest,
    level,
    rank,
    bank,
    crystal: { ...crystal, isOpen: isCrystalOn && crystal.invested < CRYSTAL_PRICE },
    requests: team.requests.flatMap(({ requestId, userId, amount, reason, at }) => {
      const player = playerOf(userId);
      return player === null ? [] : [{ requestId, player, amount, reason, at }];
    }),
    closes: disbandsAt === null ? null : { at: disbandsAt, by: playerOf(disbandsBy) },
    payoutsFrom: waitsToPay(team, now) ? team.payoutsFrom : null,
    depositNeeds
  };
  const save = canStillStay(team, now) && disbandsBy !== me;
  if (team.forLeader !== null) return { ...all, ...toLeader(team, team.forLeader, me, around, save) };
  const request = !team.requests.some(({ userId }) => userId === me);
  return { ...all, role: "member", members: members.map((mate) => mateOf(team, mate, around.looks)), may: { save, request } };
}

function toLeader(team: OwnTeam, { applicants, given }: NonNullable<OwnTeam["forLeader"]>, me: string, { now, absentSince, arePayoutsOn, looks }: Circumstances, save: boolean) {
  const { bank, members, leaderId, inviteCode } = team;
  const next = nextLeader(members.filter(({ userId }) => userId !== me), leaderId, absentSince);
  const toOther = (mate: OwnMate): Pick<AsLeader["members"][number], "canLead" | "removal"> => ({
    canLead: canLead(members, mate.userId, absentSince),
    // Who is removed is paid, so nobody can be while payouts are switched off.
    removal: arePayoutsOn ? { share: shareOf(bank, members.length, given.get(mate.userId)) } : null
  });
  return {
    role: "leader" as const,
    members: members.map((mate) => ({ ...mateOf(team, mate, looks), ...(mate.userId === me ? { canLead: false, removal: null } : toOther(mate)) })),
    applicants: applicants.map(publicly),
    inviteCode,
    nextLeader: next === undefined ? null : publicly(next),
    may: { save, pay: arePayoutsOn && !waitsToPay(team, now), disband: team.disbandsAt === null, takeBack: canStillStay(team, now) }
  };
}

const mateOf = ({ leaderId, investedBy, playedToday }: OwnTeam, mate: OwnMate, looks: MatesLooks): InTeam["members"][number] => ({
  player: publicly(mate),
  loadout: looks.get(mate.userId),
  isLeader: mate.userId === leaderId,
  invested: investedBy.get(mate.userId) ?? 0,
  playedToday: playedToday.has(mate.userId),
  presence: mate.onlineSince !== undefined ? { online: true } : { online: false, seenAt: mate.lastSeenAt === 0 ? null : mate.lastSeenAt }
});

/** A member has saved the team, and the day on which it would have closed has not come. */
const waitsToPay = ({ payoutsFrom }: OwnTeam, now: number): boolean => payoutsFrom !== null && payoutsFrom > now;

/** The team is disbanded, and its day has not come. */
const canStillStay = ({ disbandsAt }: OwnTeam, now: number): boolean => disbandsAt !== null && disbandsAt > now;

/** For an account that is in no team. */
export const toNobodysMember = (departed: Departed | undefined, { waiting, refusedBy }: Applications): Outside => ({
  role: "none",
  ended: departed === undefined || departed.isSeen ? null : endingOf(departed),
  applied: waiting.map((team) => toStranger(team, null)),
  refusedBy: refusedBy.map(({ teamId, name }) => ({ teamId, name }))
});

function endingOf({ how, team, at, share, reason }: Departed): NonNullable<Outside["ended"]> {
  if (how === "left") return { how: "saved", team, at };
  return how === "removed" ? { how, team, at, share, reason } : { how, team, at, share };
}

/** `wait`: that of the account which looks, if it waits. */
export const toStranger = ({ teamId, name, tag, crest, level, members, isAwake, leader }: ListedTeam, wait: Wait | null): TeamToJoin => ({
  teamId,
  name,
  tag,
  crest,
  level,
  members,
  isAwake,
  leader: leader === null ? null : { name: leader.name, seenAt: leader.lastSeenAt },
  applyFrom: wait === null || wait.butFor === teamId ? null : wait.until
});

const toRow = ({ teamId, name, tag, crest, level, members, rating, rank }: RatedTeam): TeamTable["teams"][number] => ({ teamId, name, tag, crest, level, members, rating, rank });

/** `ranked`: all that are in the table, in their order; `size` of them are its rows. `own`: the team of who reads. */
export function toTable(ranked: readonly RatedTeam[], size: number, own: OwnTeam | undefined): TeamTable {
  return { teams: ranked.slice(0, size).map(toRow), own: own === undefined ? null : ownRow(ranked, own) };
}

function ownRow(ranked: readonly RatedTeam[], { teamId, name, tag, crest, level, members }: OwnTeam): TeamTable["own"] {
  const above = ranked.findIndex((team) => team.teamId === teamId);
  if (above < 0) return { teamId, name, tag, crest, level, members: members.length, rating: null, rank: null, place: null };
  return { ...toRow(ranked[above]!), place: above + 1 };
}

/** A page of so many rows at most. `rows` has one more if there are older ones. */
export function toPage(rows: readonly Movement[], size: number): TeamHistory {
  const page = rows.slice(0, size).map(({ at, delta, balance, reason, member, by }) => ({ at, delta, balance, reason, member: member && publicly(member), by: by && publicly(by) }));
  return { rows: page, next: rows.length > size ? page.at(-1)!.at : null };
}
