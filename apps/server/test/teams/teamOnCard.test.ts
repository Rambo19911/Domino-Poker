import { CRYSTAL_LEVELS, publicProfileSchema, TEAM_CONFIG, type OwnProfile, type PublicProfile } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { CREST, DAY, describeTeamsOverHttp, idOf, newPress, type Name } from "./teamWorld.js";

/** What a player's card tells of teams: the one they are in now, and that they have founded one. */

const FOUNDER = "trophy.team-founder";
const [EMERALD, SAPPHIRE] = ["trophy.emerald-keeper", "trophy.sapphire-keeper"];
const OWLS = { name: "Night Owls", tag: "OWL", crest: CREST };

describeTeamsOverHttp("teams on a player's card", (world) => {
  const { turned, sql, keyOf, send, admin, press, found, letIn, annsTeam, closeDisbanded, round, pass, deleteAccount, trust, pay } = world;

  /** The card of `name` as `who` reads it: `null` is a guest. */
  const card = async (name: Name, who: Name | null = null): Promise<PublicProfile> => {
    const response = await send(who, "GET", `/profile/${await keyOf(name)}`);
    expect(response.status).toBe(200);
    const answer: unknown = await response.json();
    expect(publicProfileSchema.parse(answer)).toEqual(answer);
    return answer as PublicProfile;
  };
  const trophies = async (name: Name) => (await card(name)).trophies;
  /** What `name` can choose from. */
  const earned = async (name: Name) => ((await (await send(name, "GET", "/profile/me")).json()) as OwnProfile).earned;

  describe("the team", () => {
    it("is on the card of everybody in it, whoever looks, and on nobody else's", async () => {
      await annsTeam();
      for (const who of [null, "ann", "ben", "cid"]) expect([(await card("ann", who)).team, (await card("ben", who)).team], String(who)).toEqual([OWLS, OWLS]);
      expect(await card("cid")).not.toHaveProperty("team");
    });

    it("is read as it is now: by its new name, and not at all once the player has left it or was removed", async () => {
      const teamId = await annsTeam();
      await letIn("ann", teamId, "cid");
      await admin("PATCH", `teams/${teamId}`, { name: "Day Owls", tag: "DAY", reason: "A rude name" });
      expect((await card("ben")).team).toEqual({ ...OWLS, name: "Day Owls", tag: "DAY" });
      await press("ben", "leave", { teamId });
      await press("ann", "remove", { teamId, player: await keyOf("cid") });
      for (const name of ["ben", "cid"]) expect(await card(name), name).not.toHaveProperty("team");
    });

    it("stays on the card of a player who is banned", async () => {
      await annsTeam();
      await sql(`INSERT INTO bans (id, user_id, reason, kind, duration_label, created_at, created_by) VALUES ('ban', @1, 'x', 'permanent', 'x', 1, 'admin')`, idOf("ben"));
      expect((await card("ben")).team).toEqual(OWLS);
    });

    it("is on no card while Teams is switched off: its crest is given to nobody then. The trophy stays", async () => {
      await annsTeam();
      turned.isOn = false;
      for (const name of ["ann", "ben"]) expect(await card(name), name).not.toHaveProperty("team");
      expect(await trophies("ann")).toEqual([FOUNDER]);
    });
  });

  describe("the trophies of a crystal", () => {
    it("are had by who has given enough by its level, for good: after leaving, when the team is closed, and while Teams is switched off", async () => {
      const teamId = await annsTeam();
      const invest = async (who: Name, amount: number) => {
        await pay(who, amount);
        expect(await press(who, "invest", { teamId, pressId: newPress(), amount })).toMatchObject({ isNew: true });
      };
      for (const name of ["ann", "ben"]) await trust(name);
      // So many coins before a level, from whom is not known any more.
      const before = (level: number, coins: number) => sql(`UPDATE teams SET invested = @1, played_days = 90`, CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0) - coins);
      await before(10, 960_000 + 959_999);
      await invest("ann", 959_999);
      expect([await trophies("ann"), await trophies("ben")]).toEqual([[FOUNDER], []]);
      await invest("ben", 960_000);
      expect([await trophies("ann"), await trophies("ben"), await earned("ben")]).toEqual([[FOUNDER], [EMERALD], [EMERALD]]);
      await before(20, 3_010_000);
      await invest("ben", 3_010_000);
      expect(await trophies("ben")).toEqual([EMERALD, SAPPHIRE]);

      for (const name of ["ben", "ann"]) await press(name, "leave", { teamId });
      turned.isOn = false;
      expect([await card("ben"), await earned("ben"), await trophies("ann")]).toEqual([expect.objectContaining({ trophies: [EMERALD, SAPPHIRE] }), [EMERALD, SAPPHIRE], [FOUNDER]]);
    });
  });

  describe("the trophy of a founder", () => {
    it("is had by who founded the team, and not by who joins it", async () => {
      expect([await trophies("ann"), await earned("ann")]).toEqual([[], []]);
      await annsTeam();
      expect([await trophies("ann"), await earned("ann")]).toEqual([[FOUNDER], [FOUNDER]]);
      expect([await trophies("ben"), await earned("ben")]).toEqual([[], []]);
    });

    it("stays with them when they leave, and who leads the team from then on has none", async () => {
      const teamId = await annsTeam();
      await press("ann", "leave", { teamId });
      expect(await card("ann")).toMatchObject({ trophies: [FOUNDER] });
      expect(await card("ann")).not.toHaveProperty("team");
      expect(await card("ben")).toMatchObject({ team: OWLS, trophies: [] });
      // The last one goes, and the team is closed.
      await press("ben", "leave", { teamId });
      expect([await trophies("ann"), await trophies("ben")]).toEqual([[FOUNDER], []]);
    });

    it("stays when the team is disbanded and closed, and when all that was said in it is long forgotten", async () => {
      const teamId = await annsTeam();
      await press("ann", "disband", { teamId, on: true });
      pass(TEAM_CONFIG.disbandDays * DAY);
      await closeDisbanded(teamId);
      pass((TEAM_CONFIG.chatDays + 1) * DAY);
      await round();
      expect(await card("ann")).not.toHaveProperty("team");
      expect([await trophies("ann"), await earned("ann"), await trophies("ben")]).toEqual([[FOUNDER], [FOUNDER], []]);
    });

    it("stays when the team goes on in other hands, and is one however many teams they found", async () => {
      const teamId = await annsTeam();
      await press("ann", "leader", { teamId, player: await keyOf("ben") });
      await press("ben", "remove", { teamId, player: await keyOf("ann") });
      expect([await trophies("ann"), await trophies("ben")]).toEqual([[FOUNDER], []]);
      await found("ann", "Bright Foxes", "FOX");
      expect(await card("ann")).toMatchObject({ team: { name: "Bright Foxes" }, trophies: [FOUNDER] });
      await deleteAccount("ann");
      expect(await trophies("ben")).toEqual([]);
    });
  });
});
