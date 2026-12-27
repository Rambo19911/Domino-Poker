import { randomUUID } from "node:crypto";

import { SWITCH_KEYS, type SwitchKey } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { rowsOf, type Script, type ScriptRunner } from "./script.js";

/** How a part of the game was switched, by whom and why. */
export interface SwitchChange {
  readonly key: SwitchKey;
  readonly on: boolean;
  readonly reason: string;
  readonly changedBy: string;
  readonly changedAt: number;
}

/** The last change of each switch (migration 0039). A part that was never switched has no row, and is on. */
export class SwitchStore {
  constructor(private readonly db: ScriptRunner) {}

  /** In no particular order. A key this release does not know is left out: a later release, taken back since, wrote it. */
  async list(): Promise<readonly SwitchChange[]> {
    const sql = "SELECT key, is_on, reason, changed_by, changed_at FROM site_switches";
    const rows = await this.db.runScript(rowsOf(switchRow, { sql, values: [] }), () => true);
    return rows.flatMap((row) => SWITCH_KEYS.filter((key) => key === row.key).map((key) => ({ ...row, key })));
  }

  /** The change and its entry in the admin's audit log, both or neither. */
  set(change: SwitchChange, ip: string | undefined): Promise<void> {
    return this.db.runScript(write(change, ip), () => true);
  }
}

const switchRow = z
  .object({ key: z.string(), is_on: z.number(), reason: z.string(), changed_by: z.string(), changed_at: integer })
  .transform((row) => ({ key: row.key, on: row.is_on === 1, reason: row.reason, changedBy: row.changed_by, changedAt: row.changed_at }));

function* write({ key, on, reason, changedBy, changedAt }: SwitchChange, ip: string | undefined): Script<void> {
  yield {
    sql: `INSERT INTO site_switches (key, is_on, reason, changed_by, changed_at) VALUES (@1, @2, @3, @4, @5)
          ON CONFLICT (key) DO UPDATE
          SET is_on = excluded.is_on, reason = excluded.reason, changed_by = excluded.changed_by, changed_at = excluded.changed_at`,
    values: [key, on ? 1 : 0, reason, changedBy, changedAt]
  };
  const state = on ? "on" : "off";
  yield {
    sql: `INSERT INTO admin_audit_log (id, action, target_type, target_id, summary, diff_json, ip, created_at)
          VALUES (@1, @2, 'switch', @3, @4, @5, @6, @7)`,
    values: [randomUUID(), `switch.${state}`, key, `Switched ${key} ${state}: ${reason}`, JSON.stringify({ on, reason }), ip ?? null, changedAt]
  };
}
