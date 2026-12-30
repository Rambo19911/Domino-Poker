import { CRYSTAL_BONUSES, CRYSTAL_LEVELS, myTeamSchema } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { DAY, describeTeamsOverHttp, newPress } from "./teamWorld.js";

const [CREST_BACK, PLATE, FRAME, HOLOGRAM] = CRYSTAL_BONUSES.map(({ id }) => id) as [string, string, string, string];
const TITLE = "title.night-owl";
const PARCEL = { type: "SOCIAL_PARCEL" };
/** All that the first `level` levels cost. */
const costOf = (level: number): number => CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);

describeTeamsOverHttp("What the crystal of a team opens", (world) => {
  const { turned, sql, send, keyOf, pay, trust, press, found, letIn, annsTeam, come, bonusesOf, wear, lookOf, boxesOf, openBox, buy, ban, redrawn, settled, round, pass, now, deleteAccount } = world;

  const setLevel = async (teamId: string, level: number): Promise<void> => {
    await sql(`UPDATE teams SET level = @1, back_level = @1 WHERE id = @2`, level, teamId);
    // Any deed of the team: the servers look then.
    await press("ann", "chat", { teamId, pressId: newPress(), text: "Hello" });
    await press("ann", "disband", { teamId, on: true });
    await press("ann", "disband", { teamId, on: false });
    await settled();
  };
  /** Ann leads a team of this level, and Ben is in it. */
  const teamOf = async (level: number): Promise<string> => {
    const teamId = await annsTeam();
    await setLevel(teamId, level);
    return teamId;
  };
  const eggs = async (name: string) => (await boxesOf(name)).filter(({ item }) => CRYSTAL_BONUSES.some(({ id }) => id === item)).map(({ item, why }) => [item, why]);
  const givenBy = (team: string, level: number) => ({ of: "crystalBack", team, level });
  /** What the page of Teams shows on each member, by the name. */
  const inTheList = async (reader: string) => {
    const page = myTeamSchema.parse(await (await send(reader, "GET", "/teams/mine")).json());
    return Object.fromEntries((page.role === "none" ? [] : page.members).map(({ player, loadout }) => [player.name, loadout ?? {}]));
  };

  it("belongs to every member, by the level: at 23 those of 21 to 23 and not that of 24, below 21 none, and to nobody else", async () => {
    const teamId = await teamOf(20);
    expect([await bonusesOf("ann"), await bonusesOf("ben")]).toEqual([[], []]);
    await setLevel(teamId, 23);
    for (const name of ["ann", "ben"]) expect(await bonusesOf(name)).toEqual([CREST_BACK, PLATE, FRAME]);
    expect(await bonusesOf("cid")).toEqual([]);
    expect(await wear("ben", { back: CREST_BACK, frame: FRAME })).toEqual({ back: CREST_BACK, frame: FRAME });
    expect(await lookOf("ben")).toEqual({ back: CREST_BACK, frame: FRAME });
    for (const name of ["ben", "cid"]) expect(await wear(name, { medallion: HOLOGRAM })).toBe("not_owned");
    // They are not for sale, neither to who has them nor to who has not.
    await pay("cid", 100_000_000);
    for (const { id } of CRYSTAL_BONUSES) expect(await buy("cid", id)).toEqual({ ok: false, reason: "unknown_item" });
  });

  const farewells: readonly (readonly [string, (teamId: string) => Promise<unknown>])[] = [
    ["leaves", (teamId) => press("ben", "leave", { teamId })],
    ["is removed", async (teamId) => press("ann", "remove", { teamId, player: await keyOf("ben") })],
    ["was in a team that closes", async (teamId) => {
      await press("ann", "disband", { teamId, on: true });
      pass(8 * DAY);
      await round();
    }],
    ["is banned", () => ban("ben")]
  ];
  it.each(farewells)("is gone at once for who %s, and with it its look and its egg; what else they wear stays, and can be changed", async (_what, goes) => {
    const teamId = await teamOf(23);
    await pay("ben", 1_000_000);
    await buy("ben", TITLE);
    expect(await wear("ben", { title: TITLE, frame: FRAME })).toEqual({ title: TITLE, frame: FRAME });
    expect([await lookOf("ben"), (await eggs("ben")).length]).toEqual([{ title: TITLE, frame: FRAME }, 3]);
    redrawn();
    await goes(teamId);
    await settled();
    expect(redrawn()).toContain("ben");
    expect([await bonusesOf("ben"), await lookOf("ben"), await eggs("ben")]).toEqual([[], { title: TITLE }, []]);
    // Their page still sends what they had on.
    expect(await wear("ben", { frame: FRAME })).toEqual({});
    expect(await wear("ben", { frame: FRAME })).toBe("not_owned");
  });

  it("goes with an account that is deleted, and the others keep theirs", async () => {
    const teamId = await teamOf(21);
    await letIn("ann", teamId, "cid");
    await settled();
    redrawn();
    await deleteAccount("cid");
    await settled();
    expect([redrawn(), await bonusesOf("cid"), await bonusesOf("ben")]).toEqual([["cid"], [], [CREST_BACK]]);
  });

  it("is back when a ban ends, and for who comes into another team there is what that one's crystal opens", async () => {
    const teamId = await teamOf(23);
    await wear("ben", { frame: FRAME, plate: PLATE });
    await ban("ben", now() + DAY);
    await settled();
    expect(await lookOf("ben")).toEqual({});
    pass(DAY + 1);
    expect([await bonusesOf("ben"), await lookOf("ben")]).toEqual([[CREST_BACK, PLATE, FRAME], { frame: FRAME, plate: PLATE }]);

    await press("ben", "leave", { teamId });
    const other = await found("cid", "Day Larks", "LARK");
    await sql(`UPDATE teams SET level = 22 WHERE id = @1`, other);
    pass(8 * DAY);
    await letIn("cid", other, "ben");
    await settled();
    expect([await bonusesOf("ben"), await lookOf("ben")]).toEqual([[CREST_BACK, PLATE], { plate: PLATE }]);
  });

  it("is seen on the members in the list of the team, and not on who has put it on in another one or is banned; what is their own is always", async () => {
    await teamOf(23);
    await pay("ben", 1_000_000);
    await buy("ben", TITLE);
    await wear("ann", { frame: FRAME, plate: PLATE });
    await wear("ben", { frame: FRAME, plate: PLATE, title: TITLE });
    expect(await inTheList("ann")).toEqual({ ann: { frame: FRAME, plate: PLATE }, ben: { frame: FRAME, plate: PLATE, title: TITLE } });
    await sql(`UPDATE teams SET level = 22`);
    expect(await inTheList("ann")).toEqual({ ann: { plate: PLATE }, ben: { plate: PLATE, title: TITLE } });
    await ban("ben");
    await settled();
    expect(await inTheList("ann")).toEqual({ ann: { plate: PLATE }, ben: { title: TITLE } });
  });

  describe("its egg", () => {
    it("comes as one egg for each member when the crystal reaches the level, says of which team, and none for who left the day before", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      await trust("ann");
      await pay("ann", 2_000_000_000);
      await sql(`UPDATE teams SET invested = ${costOf(21) - 1_000}, played_days = 400, level = 20, back_level = 20 WHERE id = @1`, teamId);
      await press("cid", "leave", { teamId });
      pass(DAY);
      const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
      await settled();
      for (const page of [ann, ben, cid]) page.heard();
      expect(await press("ann", "invest", { teamId, pressId: newPress(), amount: 1_000 })).toMatchObject({ amount: 1_000 });
      await settled();
      // Their open pages are told that something waits.
      expect([ann, ben, cid].map((page) => page.heard().filter(({ type }) => type === PARCEL.type).length > 0)).toEqual([true, true, false]);
      for (const name of ["ann", "ben"]) {
        expect(await eggs(name)).toEqual([[CREST_BACK, givenBy("Night Owls", 21)]]);
        expect(await eggs(name)).toHaveLength(1);
      }
      expect(await eggs("cid")).toEqual([]);
    });

    it.each([21, 22])("comes for each level at once to who joins a team that has them, and their pages are told (%d)", async (level) => {
      const teamId = await teamOf(level);
      const cid = await come("cid");
      await settled();
      cid.heard();
      await letIn("ann", teamId, "cid");
      await settled();
      expect(cid.heard()).toContainEqual(PARCEL);
      expect(await eggs("cid")).toEqual([[CREST_BACK, givenBy("Night Owls", 21)], [PLATE, givenBy("Night Owls", 22)]].slice(0, level - 20));
    });

    it("comes once in a life: not again for who comes back, and one that was not opened then says of which team it is now", async () => {
      const teamId = await teamOf(22);
      const [first] = await boxesOf("ben");
      expect(first!.item).toBe(CREST_BACK);
      await openBox("ben", first!.ref);
      await press("ben", "leave", { teamId });
      expect(await eggs("ben")).toEqual([]);
      pass(8 * DAY);
      const other = await found("cid", "Day Larks", "LARK");
      await sql(`UPDATE teams SET level = 22 WHERE id = @1`, other);
      await letIn("cid", other, "ben");
      await settled();
      expect(await bonusesOf("ben")).toEqual([CREST_BACK, PLATE]);
      expect(await eggs("ben")).toEqual([[PLATE, givenBy("Day Larks", 22)]]);
    });
  });

  it("sends no page of a team below its first level to look for a box, and asks the database for nobody's team who wears none of it", async () => {
    const teamId = await teamOf(20);
    const ben = await come("ben");
    await settled();
    ben.heard();
    await letIn("ann", teamId, "cid");
    await settled();
    expect(ben.heard()).not.toContainEqual(PARCEL);
    turned.asked.length = 0;
    expect(await lookOf("ben")).toEqual({});
    expect(turned.asked).toEqual([]);
  });
});
