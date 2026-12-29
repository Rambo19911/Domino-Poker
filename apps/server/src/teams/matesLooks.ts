import { listLook, type ListLook } from "@domino-poker/shared";
import { z } from "zod";

import { rowsOf, type ScriptRunner } from "../storage/script.js";

/** What each account wears, as far as a list of players shows it. Who has never chosen anything is missing. */
export type MatesLooks = ReadonlyMap<string, ListLook>;

const chosen = z.object({ user_id: z.string(), loadout: z.string() });

/**
 * One question for all of a team: it is asked each time somebody comes or goes. A choice was held against what the account
 * owns when it was saved, and what is bought or earned is never taken away again.
 */
export async function looksOf(db: ScriptRunner, userIds: readonly string[]): Promise<MatesLooks> {
  const places = userIds.map((_, n) => `@${n + 1}`).join(", ");
  const rows = await db.runScript(rowsOf(chosen, { sql: `SELECT user_id, loadout FROM user_loadout WHERE user_id IN (${places})`, values: userIds }), () => true);
  return new Map(rows.map(({ user_id, loadout }) => [user_id, listLook(JSON.parse(loadout))]));
}
