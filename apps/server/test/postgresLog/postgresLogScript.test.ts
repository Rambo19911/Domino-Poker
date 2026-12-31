import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** `scripts/postgres-log.mjs` as it is called after the tests. It lives here because the root has no test runner. */
const SCRIPT = fileURLToPath(new URL("../../../../scripts/postgres-log.mjs", import.meta.url));
const AT = "2026-12-31 12:09:48.351 UTC [1893]";
const PROVOKED = `${AT} LOG:  database system is ready to accept connections
${AT} ERROR:  insert or update on table "coin_balances" violates foreign key constraint "coin_balances_user_id_fkey"
${AT} DETAIL:  Key (user_id)=(ann) is not present in table "users".
${AT} STATEMENT:  INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
\t     ON CONFLICT (user_id) DO NOTHING
${AT} FATAL:  terminating connection due to administrator command
${AT} ERROR:  relation "team_crests" does not exist at character 30
${AT} STATEMENT:  SELECT bytes_96 FROM team_crests
${AT} ERROR:  division by zero
${AT} STATEMENT:  CREATE TABLE half (id TEXT); SELECT 1 / 0;
`;

describe("scripts/postgres-log.mjs", { timeout: 60_000 }, () => {
  let folder: string;
  beforeEach(() => (folder = mkdtempSync(join(tmpdir(), "postgres-log-"))));
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  function lookAt(text: string): { readonly status: number | null; readonly said: string } {
    const log = join(folder, "log.txt");
    writeFileSync(log, text);
    const { status, stdout } = spawnSync(process.execPath, [SCRIPT, log, `test-${process.pid}`], { encoding: "utf8" });
    const kept = /all of it: (.+\.txt)\)/u.exec(stdout)?.[1];
    if (kept !== undefined) {
      expect(readFileSync(kept, "utf8")).toBe(text);
      rmSync(kept);
    }
    return { status, said: stdout };
  }

  it("is silent about what tests provoke", () => {
    expect(lookAt(PROVOKED)).toEqual({ status: 0, said: "PostgreSQL: nothing unexpected in the log.\n" });
  });

  it.each([
    ["a transaction left open", "WARNING:  there is already a transaction in progress"],
    ["an error the server swallowed", "ERROR:  cannot execute UPDATE in a read-only transaction"],
    ["a table that is missing", `ERROR:  relation "league_runs" does not exist at character 13`],
    ["a division that is not the migration's", "ERROR:  division by zero"],
    ["a client gone in the middle", "LOG:  unexpected EOF on client connection with an open transaction"]
  ])("tells of %s, with its statement, and fails", (_, trouble) => {
    const { status, said } = lookAt(`${PROVOKED}${AT} ${trouble}\n${AT} STATEMENT:  UPDATE cups\n\t   SET rev = $1\n${AT} ${trouble}\n${AT} STATEMENT:  UPDATE cups\n\t   SET rev = $1\n`);
    expect(status).toBe(1);
    expect(said).toContain(`2 x ${trouble.replace(":  ", ": ")}\n      first at 2026-12-31 12:09:48.351: UPDATE cups SET rev = $1`);
    expect(said.match(/ x /gu)).toHaveLength(1);
  });

  it("reads what Docker Desktop has copied, which puts a time of its own before each line", () => {
    const { status, said } = lookAt(PROVOKED.replaceAll(/^(?=.)/gmu, "2026-12-31 14:09:48.351 | ") + `2026-12-31 14:09:48.351 | ${AT} WARNING:  there is no transaction in progress\n`);
    expect([status, said.match(/ x /gu)?.length]).toEqual([1, 1]);
  });
});
