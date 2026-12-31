import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import type { LeaderboardResponse } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { LeaderboardService } from "../../src/leaderboard/LeaderboardService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

/**
 * `scripts/seed-leaderboard-demo.mjs` as its head says to use it: a process of its own, then the
 * server's storage on the file it made. It lives here because the root has no test runner, and it
 * needs the built server (`npm run build:server`), as the script does.
 */
const SCRIPT = fileURLToPath(new URL("../../../../scripts/seed-leaderboard-demo.mjs", import.meta.url));

describe("scripts/seed-leaderboard-demo.mjs", { timeout: 60_000 }, () => {
  let folder: string;
  let file: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "seed-demo-"));
    file = join(folder, "data", "seed-demo.sqlite");
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  function seed(): void {
    const { status, stderr } = spawnSync(process.execPath, [SCRIPT], { cwd: folder, encoding: "utf8" });
    expect({ status, stderr: status === 0 ? "" : stderr }).toEqual({ status: 0, stderr: "" });
  }

  /** What the server answers to Demo, signed in, with its usual limits (100 places, 10 games). */
  async function boardSeenByDemo(): Promise<LeaderboardResponse> {
    const storage = new SqliteStorage({ filename: file });
    try {
      const auth = new AuthService({ store: storage, clock: () => 2000 });
      const login = await auth.login({ username: "Demo", password: "demopass123" });
      if (!login.ok) throw new Error(`Demo cannot sign in: ${login.error}`);
      const board = new LeaderboardService({ store: storage, clock: () => 2000, size: 100, minGames: 10, refreshMs: 0 });
      return await board.getResponse(login.user.id, 100);
    } finally {
      await storage.close();
    }
  }

  it("makes a database on which the server shows a full board, and Demo its place below it", async () => {
    seed();
    const { entries, me } = await boardSeenByDemo();
    expect(entries).toHaveLength(100);
    expect(entries[0]).toMatchObject({ rank: 1, username: "Jānis", wins: 23, losses: 1, language: "en" });
    expect(me).toMatchObject({ status: "ranked", entry: { username: "Demo", wins: 2, gamesPlayed: 20 } });
    expect(me.status === "ranked" && me.entry.rank).toBeGreaterThan(100);
  });

  it("gives the same board again, also after somebody played on it", async () => {
    seed();
    const first = await boardSeenByDemo();
    const storage = new SqliteStorage({ filename: file });
    await storage.recordUserMatchOutcome("a-match", "demo-account", "win", 3000);
    await storage.setUserLanguage("demo-account", "de", 3000);
    await storage.updateUserProfile("demo-account", { username: "Other", usernameNorm: "other", avatar: "avatar-09", updatedAt: 3000 });
    await storage.close();
    seed();
    expect(await boardSeenByDemo()).toEqual(first);
  });

  it("finishes what a run that was broken off halfway left undone", async () => {
    seed();
    const first = await boardSeenByDemo();
    const db = new DatabaseSync(file);
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("DELETE FROM users WHERE id > 'seed-050' OR id = 'demo-account'");
    db.exec("DELETE FROM user_stats WHERE user_id = 'seed-050'");
    db.exec("DELETE FROM user_preferences WHERE user_id = 'seed-050'");
    db.close();
    seed();
    // The public key is drawn anew with each account; what is seen on the board is not.
    const seen = ({ entries }: LeaderboardResponse) => entries.map(({ publicKey: _key, ...entry }) => entry);
    expect(seen(await boardSeenByDemo())).toEqual(seen(first));
  });
});
