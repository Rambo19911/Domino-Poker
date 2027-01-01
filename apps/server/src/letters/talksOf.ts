import { z } from "zod";

import { rowsOf, type ScriptRunner } from "../storage/script.js";

const SQL = `SELECT CASE WHEN low_id = @1 THEN high_id ELSE low_id END AS other_id FROM letter_threads WHERE low_id = @1 OR high_id = @1`;
const otherRow = z.object({ other_id: z.string() });

/** Everybody the account has a talk with, also one that is off its own list: the other one may still have it on theirs. */
export const talksOf =
  (db: ScriptRunner) =>
  async (userId: string): Promise<readonly string[]> =>
    (await db.runScript(rowsOf(otherRow, { sql: SQL, values: [userId] }), () => true)).map((row) => row.other_id);
