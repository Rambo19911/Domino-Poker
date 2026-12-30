import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { rowsOf, type ScriptRunner } from "../storage/script.js";
import { isBanned } from "../storage/TeamStore.js";

/** Of the team an account is in now, what its crystal's bonuses hang on. */
export interface TeamFact {
  readonly team: string;
  /** Up to which level the crystal opens something for this member. */
  readonly level: number;
}

/**
 * SQL: up to which level the crystal of the team `t` opens something for its member `m`. An account with a ban has none of
 * it, though it may still be in the team. The one place that says so.
 */
export const openLevel = (now: string): string => `CASE WHEN ${isBanned("m.user_id", now)} THEN 0 ELSE t.level END AS open_level`;

const memberRow = z.object({ user_id: z.string(), team_id: z.string(), open_level: integer });
const factRow = z.object({ name: z.string(), open_level: integer }).transform(({ name, open_level }): TeamFact => ({ team: name, level: open_level }));

/**
 * What a player has of the team they are in. Nothing of it is kept, neither here nor for the player: it is read from the
 * database each time, so it ends for whoever is out of the team, whatever put them out and whichever server did it.
 */
export class TeamFacts {
  constructor(private readonly options: { readonly db: ScriptRunner; readonly clock: () => number }) {}

  /** Undefined: they are in no team. */
  async factsOf(userId: string): Promise<TeamFact | undefined> {
    const sql = `SELECT t.name, ${openLevel("@2")} FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = @1`;
    return (await this.options.db.runScript(rowsOf(factRow, { sql, values: [userId, this.options.clock()] }), () => true))[0];
  }

  /** One question for all of them: the id of the team each account is in, as far as its crystal opens `level` for them. Who is missing has nothing of it. */
  async teamsWith(userIds: readonly string[], level: number): Promise<ReadonlyMap<string, string>> {
    if (userIds.length === 0) return new Map();
    const accounts = userIds.map((_, n) => `@${n + 2}`).join(", ");
    const sql = `SELECT m.user_id, m.team_id, ${openLevel("@1")} FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id IN (${accounts})`;
    const rows = await this.options.db.runScript(rowsOf(memberRow, { sql, values: [this.options.clock(), ...userIds] }), () => true);
    return new Map(rows.filter(({ open_level }) => open_level >= level).map(({ user_id, team_id }) => [user_id, team_id]));
  }
}
