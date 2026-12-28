import { TEAM_PRICE } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded } from "../../src/storage/TeamStore.js";
import { TeamService, type TeamWish } from "../../src/teams/TeamService.js";
import { querySqlite } from "../storage/querySqlite.js";

/** What is written, and what two at once do to each other, is proved on both databases in `storageContract.ts`. */
describe("TeamService", () => {
  /** The first moment of a day by UTC. */
  const MIDNIGHT = Date.UTC(2027, 0, 1);
  let storage: SqliteStorage;
  let teams: TeamService;
  let now: number;
  let told: [string, number][];

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    now = MIDNIGHT;
    told = [];
    teams = new TeamService({ db: storage, words: { list: () => ["bad"] }, onBalance: (...news) => told.push(news), clock: () => now });
    for (const id of ["ann", "bob"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await storage.applyLedger({ id, userId: id, delta: TEAM_PRICE + 5, reason: "admin_adjust", ref: id, now: 1 });
    }
  });

  afterEach(() => storage.close());

  const found = (who: string, wish: Partial<TeamWish> = {}) => teams.found(who, { pressId: "press", name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1", ...wish });
  const rows = (sql: string) => querySqlite(storage, sql);

  it("founds a team as everybody will read it, on the day of the clock, and tells the founder's pages what is left", async () => {
    const answer = await found("ann", { name: "  Night   Owls ", tag: "owl" });
    expect(answer).toEqual({ teamId: expect.any(String), balance: 5, isNew: true });
    expect(rows("SELECT name, tag, crest, closed_through, created_at FROM teams")).toEqual([
      { name: "Night Owls", tag: "OWL", crest: "1-1-1-1-2-1-v1", closed_through: "20261231", created_at: MIDNIGHT }
    ]);
    // The answer was lost: the page sends the press again, and whoever was not told is told now.
    expect(await found("ann")).toEqual({ ...(answer as Founded), isNew: false });
    expect(told).toEqual([["ann", 5], ["ann", 5]]);
  });

  it("a name or a tag that may not be used is refused with its reason, and nothing is taken", async () => {
    expect(await found("ann", { name: "ab" })).toBe("name_too_short");
    expect(await found("ann", { name: "The Bad Ones" })).toBe("name_not_allowed");
    expect(await found("ann", { tag: "OWLET" })).toBe("tag_too_long");
    expect(await found("ann", { tag: "bad" })).toBe("tag_not_allowed");
    expect([rows("SELECT id FROM teams"), told, await storage.getBalance("ann")]).toEqual([[], [], TEAM_PRICE + 5]);
  });

  it("nobody passes for a team that is there: what looks the same is taken", async () => {
    await found("ann", { tag: "COX" });
    expect(await found("bob", { name: "Night-0wIs", tag: "FOX" })).toBe("name_taken");
    // In Cyrillic letters.
    expect(await found("bob", { name: "Foxes", tag: "\u0421\u041e\u0425" })).toBe("tag_taken");
    expect(told).toEqual([["ann", 5]]);
  });

  it("leaves at the time of the clock", async () => {
    const { teamId } = (await found("ann")) as Founded;
    now += 60_000;
    expect(await teams.leave("ann", teamId)).toEqual({ closed: true });
    expect(await teams.leave("ann", teamId)).toBe("not_member");
    expect(rows("SELECT left_at FROM team_departures")).toEqual([{ left_at: MIDNIGHT + 60_000 }]);
  });
});
