import { crystalBonus, listLook, type ListLook } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { rowsOf, type ScriptRunner } from "../storage/script.js";
import { openLevel } from "./TeamFacts.js";

/** What each account wears, as far as a list of players shows it. Who has never chosen anything is missing. */
export type MatesLooks = ReadonlyMap<string, ListLook>;

const chosen = z
  .object({ user_id: z.string(), loadout: z.string(), open_level: integer })
  .transform(({ user_id, loadout, open_level }) => [user_id, listLook(withoutClosed(JSON.parse(loadout), open_level))] as const);

/** A choice without the bonuses this level does not open: they were put on in a team whose crystal had grown further. */
const withoutClosed = (choice: Readonly<Record<string, string>>, level: number): object =>
  Object.fromEntries(Object.entries(choice).filter(([, id]) => (crystalBonus(id)?.level ?? 0) <= level));

/**
 * One question for all of a team: it is asked each time somebody comes or goes. A choice was held against what the account
 * owns when it was saved, and nothing that is bought or earned is taken away again but what the crystal of a team opens.
 */
export async function looksOf(db: ScriptRunner, teamId: string, now: number): Promise<MatesLooks> {
  const sql = `SELECT l.user_id, l.loadout, ${openLevel("@2")} FROM team_members m JOIN teams t ON t.id = m.team_id JOIN user_loadout l ON l.user_id = m.user_id WHERE m.team_id = @1`;
  return new Map(await db.runScript(rowsOf(chosen, { sql, values: [teamId, now] }), () => true));
}
