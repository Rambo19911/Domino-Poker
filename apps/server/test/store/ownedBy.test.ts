import { NO_FACTS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { deedsOf } from "../../src/store/ownedBy.js";

describe("what a player has done", () => {
  const wallet = { bossPoints: async () => 0 };

  it("is nothing where nobody can say: a server without cups, invitations, teams, a league and puzzles", async () => {
    expect(await deedsOf({ wallet }, "ann")).toEqual(NO_FACTS);
  });

  it("is told by each part that knows, of the player asked for", async () => {
    const asked: string[] = [];
    const say = <T,>(answer: T) => async (userId: string) => (asked.push(userId), answer);
    const patrons = { isClubPatron: say(true) } as unknown as Parameters<typeof deedsOf>[0]["patrons"];
    expect(await deedsOf({ wallet: { bossPoints: say(7) }, patrons, referrals: { friendsPlayed: say(12) }, teams: { factsOf: say({ team: "Night Owls", level: 23 }) }, league: { bestLevelOf: say(9) }, puzzles: { totals: say({ answered: 180, right: 131, bestRun: 4 }) } }, "ann")).toEqual({ bossPoints: 7, clubPatron: true, friendsPlayed: 12, teamLevel: 23, leagueBest: 9, puzzlesRight: 131 });
    expect(asked).toEqual(Array(6).fill("ann"));
  });

  it("is no level of a crystal for who is in no team", async () => {
    expect(await deedsOf({ wallet, teams: { factsOf: async () => undefined } }, "ann")).toEqual(NO_FACTS);
  });
});
