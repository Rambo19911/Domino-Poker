import { PLAIN_CREST } from "@domino-poker/shared";
import { z } from "zod";

import type { ChatModerationService } from "../admin/ChatModerationService.js";
import { integer } from "../cup/cupRows.js";
import type { FriendPerson } from "../storage/FriendStore.js";
import { rowsOf, type Script, type ScriptRunner } from "../storage/script.js";
import { applicants, matesOf, mateRow, movements, openRequests, type Done, type Mending, type MendRefusal, type Movement, type TeamStore } from "../storage/TeamStore.js";
import type { Crests } from "./crestImage.js";
import { keysToFind, teamName, teamTag, type NameRefusal } from "./teamName.js";
import type { Happened } from "./TeamNews.js";

/** An account as the admin's panel names it. Its id goes nowhere else. */
export interface HousePerson {
  readonly id: string;
  readonly name: string;
}

/** A team in the panel's list. */
export interface HouseTeamRow {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly members: number;
  /** Null: nobody is in the team any more. */
  readonly leader: HousePerson | null;
  readonly bank: number;
  readonly level: number;
  readonly createdAt: number;
  /** When a disbanded team closes. */
  readonly closesAt: number | null;
  readonly closedAt: number | null;
}

/** What somebody has put into a bank, and what they were given from it. */
interface Moved {
  readonly putIn: number;
  readonly got: number;
}

export interface HouseMember extends HousePerson, Moved {
  readonly joinedAt: number;
  readonly lastSeenAt: number | null;
  readonly isBanned: boolean;
}

/** All the panel shows of a team but its books. What its members have written is not in it: neither what is said in the chat nor what a request is for. */
export interface HouseTeam extends Omit<HouseTeamRow, "members" | "leader"> {
  readonly crest: string;
  readonly leaderId: string | null;
  /** The bank of a saved team gives nothing out before; null: it does. */
  readonly payoutsFrom: number | null;
  /** The first to join first. */
  readonly members: readonly HouseMember[];
  /** Of all who are in it no more. */
  readonly others: Moved;
  /** What was in the bank as the team closed, and went to nobody. */
  readonly burned: number;
  /** Who asks the leader for coins, the first first. */
  readonly requests: readonly (HousePerson & { readonly amount: number; readonly at: number })[];
  /** Who asks to join, the first first. */
  readonly applicants: readonly HousePerson[];
}

export interface HouseMovement extends Omit<Movement, "member" | "by"> {
  readonly member: HousePerson | null;
  readonly by: HousePerson | null;
}

export type TeamSign = Pick<HouseTeamRow, "id" | "name" | "tag">;

/** What the admin wants another, as they typed it. */
export interface Repair extends Pick<Mending, "teamId" | "reason" | "ip"> {
  readonly name?: string | undefined;
  readonly tag?: string | undefined;
  /** The plain crest in the place of the one the team has. */
  readonly resetCrest?: boolean | undefined;
}

/** Why no team is given such a name or such a tag. */
type SignRefusal = `${"name" | "tag"}_${NameRefusal}`;

export interface TeamHouseOptions {
  readonly db: ScriptRunner;
  readonly store: Pick<TeamStore, "mend">;
  readonly crests: Pick<Crests, "prepare" | "find" | "draw">;
  readonly words: Pick<ChatModerationService, "list">;
  readonly tell: (what: Happened) => void;
  readonly clock: () => number;
}

interface Page {
  readonly limit: number;
  readonly offset: number;
}

/** Of a crest in the panel, in its pixels: sharp also on a screen with two points to each. */
const CREST_WIDTH = 256;

/** What the house, which is the admin, sees of the teams, and the one thing it changes: a name, a tag or a crest that may not stay. */
export class TeamHouse {
  constructor(private readonly options: TeamHouseOptions) {}

  /** The teams with `typed` in their name or tag, with a member called so, or with that id; without it all. The newest first, the closed ones last. */
  async list(typed: string, { limit, offset }: Page): Promise<{ readonly teams: readonly HouseTeamRow[]; readonly hasMore: boolean }> {
    const rows = await this.read(listed(typed.trim(), limit + 1, offset));
    return { teams: rows.slice(0, limit), hasMore: rows.length > limit };
  }

  find(teamId: string): Promise<HouseTeam | undefined> {
    return this.read(whole(teamId, this.options.clock()));
  }

  /** The books of its bank, the newest row first. */
  async history(teamId: string, { limit, offset }: Page): Promise<{ readonly rows: readonly HouseMovement[]; readonly hasMore: boolean } | undefined> {
    const rows = await this.read(movements("team_id = @1", [teamId], limit + 1, offset));
    if (rows.length === 0 && !(await this.isThere(teamId))) return undefined;
    return { rows: rows.slice(0, limit).map(({ member, by, ...row }) => ({ ...row, member: member && toPerson(member), by: by && toPerson(by) })), hasMore: rows.length > limit };
  }

  /** The picture of a crest, also while Teams is switched off for the players. One that could not be drawn before is drawn now. */
  async crest(code: string): Promise<Uint8Array | undefined> {
    const { crests } = this.options;
    const look = async () => (await crests.find(code, CREST_WIDTH))?.bytes;
    const bytes = await look();
    if (bytes !== null) return bytes;
    await crests.draw(code);
    return (await look()) ?? undefined;
  }

  /** The team an account is in; null: in none. */
  async teamOf(userId: string): Promise<TeamSign | null> {
    const [team] = await this.read(rowsOf(signRow, { sql: `SELECT t.id, t.name, t.tag FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = @1`, values: [userId] }));
    return team ?? null;
  }

  /** The open teams with a name or a tag no team is given today: a word was blocked after they were founded. */
  async toMend(): Promise<readonly TeamSign[]> {
    const blocked = this.options.words.list();
    const teams = await this.read(rowsOf(signRow, { sql: `SELECT id, name, tag FROM teams WHERE closed_at IS NULL ORDER BY created_at, id`, values: [] }));
    return teams.filter(({ name, tag }) => !teamName(name, blocked).ok || !teamTag(tag, blocked).ok);
  }

  /** Everybody in the team sees it at once, and so does whoever has asked to join. `isNew` false: it was so already. */
  async mend({ teamId, name, tag, resetCrest, reason, ip }: Repair): Promise<Done | MendRefusal | "closed" | SignRefusal> {
    const { store, crests, words, tell, clock } = this.options;
    const signs = usable({ name, tag }, words.list());
    if (typeof signs === "string") return signs;
    const crest = resetCrest ? PLAIN_CREST : undefined;
    // Nobody is to see a place without a picture.
    if (crest !== undefined) await crests.prepare(crest);
    const answer = await store.mend({ teamId, ...signs, crest, reason, ip }, clock());
    if (answer === "gone" && (await this.isThere(teamId))) return "closed";
    if (typeof answer === "string") return answer;
    if (answer.isNew) tell({ teamId });
    // One by one: there can be more of them than one message to the other servers can name.
    answer.applicants.forEach((userId) => tell({ outside: [userId] }));
    return { isNew: answer.isNew };
  }

  private async isThere(teamId: string): Promise<boolean> {
    return (await this.read(rowsOf(signRow, { sql: `SELECT id, name, tag FROM teams WHERE id = @1`, values: [teamId] }))).length > 0;
  }

  private read<T>(script: Script<T>): Promise<T> {
    return this.options.db.runScript(script, () => true);
  }
}

/** The name and the tag as a team may have them, by the rules for whoever founds one. */
function usable({ name, tag }: Pick<Repair, "name" | "tag">, blocked: readonly string[]): Pick<Mending, "name" | "tag"> | SignRefusal {
  const asName = name === undefined ? undefined : teamName(name, blocked);
  if (asName?.ok === false) return `name_${asName.error}`;
  const asTag = tag === undefined ? undefined : teamTag(tag, blocked);
  if (asTag?.ok === false) return `tag_${asTag.error}`;
  return { name: asName, tag: asTag };
}

const toPerson = ({ userId, name }: Pick<FriendPerson, "userId" | "name">): HousePerson => ({ id: userId, name });

const signRow = z.object({ id: z.string(), name: z.string(), tag: z.string() });
const teamRow = signRow.extend({ bank: integer, level: integer, created_at: integer, disbands_at: integer.nullable(), closed_at: integer.nullable(), leader_id: z.string() });
const TEAM_COLUMNS = "t.id, t.name, t.tag, t.bank, t.level, t.created_at, t.disbands_at, t.closed_at, t.leader_id";

const factsOf = ({ id, name, tag, bank, level, created_at, disbands_at, closed_at }: z.output<typeof teamRow>) => ({ id, name, tag, bank, level, createdAt: created_at, closesAt: closed_at === null ? disbands_at : null, closedAt: closed_at });

const listedRow = teamRow.extend({ members: integer, leader: z.string().nullable() });

function* listed(typed: string, limit: number, offset: number): Script<readonly HouseTeamRow[]> {
  const rows = yield* rowsOf(listedRow, {
    sql: `SELECT ${TEAM_COLUMNS}, (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) AS members,
                 (SELECT u.username FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = t.id AND m.user_id = t.leader_id) AS leader
            FROM teams t
           ${typed === "" ? "" : `WHERE ${IS_FOUND}`}
           ORDER BY CASE WHEN t.closed_at IS NULL THEN 0 ELSE 1 END, t.created_at DESC, t.id
           LIMIT @1 OFFSET @2`,
    values: [limit, offset, ...(typed === "" ? [] : valuesToFind(typed))]
  });
  return rows.map((row) => ({ ...factsOf(row), members: row.members, leader: row.leader === null ? null : { id: row.leader_id, name: row.leader } }));
}

/** What was typed stands nowhere in a pattern of `LIKE` that could read a sign of it as its own: a key has only letters and digits, and in a player's name it is looked for by taking it out. */
const IS_FOUND = `(t.id = @3 OR t.name_key LIKE @4 OR t.tag_key LIKE @5
                   OR EXISTS (SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = t.id AND REPLACE(u.username_norm, @6, '') <> u.username_norm))`;

function valuesToFind(typed: string): readonly (string | null)[] {
  const { name, tag } = keysToFind(typed);
  const within = (key: string): string | null => (key === "" ? null : `%${key}%`);
  return [typed, within(name), within(tag), typed.toLowerCase()];
}

const wholeRow = teamRow.extend({ crest: z.string(), payouts_from: integer.nullable() });
const movedRow = z.object({ reason: z.string(), member_id: z.string().nullable(), coins: integer });

/** Nothing is held: others may change the team between two of the questions. */
function* whole(teamId: string, now: number): Script<HouseTeam | undefined> {
  const [team] = yield* rowsOf(wholeRow, { sql: `SELECT ${TEAM_COLUMNS}, t.crest, t.payouts_from FROM teams t WHERE t.id = @1`, values: [teamId] });
  if (team === undefined) return undefined;
  const mates = yield* rowsOf(mateRow, matesOf(teamId, now));
  const moved = yield* rowsOf(movedRow, { sql: `SELECT reason, member_id, SUM(ABS(delta)) AS coins FROM team_ledger WHERE team_id = @1 GROUP BY reason, member_id`, values: [teamId] });
  const coins = (reasons: readonly string[], isWhose: (memberId: string | null) => boolean): number =>
    moved.filter(({ reason, member_id }) => reasons.includes(reason) && isWhose(member_id)).reduce((sum, row) => sum + row.coins, 0);
  const movedBy = (isWhose: (memberId: string | null) => boolean): Moved => ({ putIn: coins(["deposit"], isWhose), got: coins(["grant", "share"], isWhose) });
  const ids = new Set<string | null>(mates.map(({ userId }) => userId));
  const waiting = yield* openRequests(teamId, now);
  return {
    ...factsOf(team),
    crest: team.crest,
    leaderId: ids.has(team.leader_id) ? team.leader_id : null,
    payoutsFrom: team.payouts_from !== null && team.payouts_from > now && team.closed_at === null ? team.payouts_from : null,
    members: [...mates]
      .sort((one, other) => one.joinedAt - other.joinedAt || (one.userId < other.userId ? -1 : 1))
      .map((mate) => ({ ...toPerson(mate), joinedAt: mate.joinedAt, lastSeenAt: mate.lastSeenAt || null, isBanned: mate.isBanned, ...movedBy((id) => id === mate.userId) })),
    others: movedBy((id) => !ids.has(id)),
    burned: coins(["burned"], () => true),
    requests: waiting.flatMap(({ userId, amount, at }) => mates.filter((mate) => mate.userId === userId).map((mate) => ({ ...toPerson(mate), amount, at }))),
    applicants: (yield* applicants(teamId, now)).map(toPerson)
  };
}
