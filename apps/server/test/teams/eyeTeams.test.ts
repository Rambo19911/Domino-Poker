import { crystalBonus } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { eyeOwners, eyeSeed, eyeTeams } from "../../src/teams/eyeTeams.js";
import { lightningSeed } from "../../src/store/lightning.js";
import { DAY, describeTeamsOverHttp } from "./teamWorld.js";

const EYE_LEVEL = 30;

describe("the seats of a table that play with Crystal Eye", () => {
  const teams = new Map([["ann", "owls"], ["ben", "larks"], ["cid", "owls"]]);

  it("have the number of their team at this table, which says nothing of which team it is", () => {
    expect(eyeTeams(["ann", "ben", "cid", "dan"], teams)).toEqual([0, 1, 0, null]);
    expect(eyeTeams(["dan", "ben", "cid", "ann"], teams)).toEqual([null, 0, 1, 1]);
  });

  it("are never those of a bot or a guest, and an account in two seats has it in its first", () => {
    expect(eyeTeams([undefined, "ann", "ann", undefined], teams)).toEqual([null, 0, null, null]);
    expect(eyeTeams([undefined, undefined, undefined, undefined], teams)).toEqual([null, null, null, null]);
  });

  it("draw their backs from a seed of its own", () => {
    expect(new Set(["game", eyeSeed("game"), lightningSeed("game")]).size).toBe(3);
    expect(eyeSeed("game")).toBe(eyeSeed("game"));
  });
});

describe("who has Crystal Eye", () => {
  it("is asked of the teams at the level that opens it, and of nobody while the switch is off", async () => {
    const asked: unknown[] = [];
    let isOn = true;
    const owners = eyeOwners({
      facts: {
        teamsWith: async (...question) => {
          asked.push(question);
          return new Map([["ann", "owls"]]);
        }
      },
      isOn: () => isOn
    });
    expect(await owners(["ann", "ben"])).toEqual(new Map([["ann", "owls"]]));
    isOn = false;
    expect(await owners(["ann", "ben"])).toEqual(new Map());
    expect(asked).toEqual([[["ann", "ben"], EYE_LEVEL]]);
    expect(crystalBonus("reward.eye.crystal")!.level).toBe(EYE_LEVEL);
  });

  it("is nobody when it can not be read: the game starts all the same, and the log names no account", async () => {
    const lines: string[] = [];
    const teamsWith = async (): Promise<never> => {
      throw Object.assign(new Error("no row for ann"), { code: "08006" });
    };
    expect(await eyeOwners({ facts: { teamsWith }, isOn: () => true, log: (line) => void lines.push(line) })(["ann"])).toEqual(new Map());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("08006");
    expect(lines[0]).not.toContain("ann");
  });
});

describeTeamsOverHttp("The team each account has a bonus with", (world) => {
  const { turned, sql, annsTeam, found, press, ban, pass, eyeTeamsOf } = world;

  it("is told of all in one question: at the level and above it, and never of who is in no team", async () => {
    const teamId = await annsTeam();
    const larks = await found("cid", "Day Larks", "LARK");
    await sql(`UPDATE teams SET level = 29`);
    expect(await eyeTeamsOf(["ann", "ben", "cid"])).toEqual({});
    await sql(`UPDATE teams SET level = 30 WHERE id = @1`, teamId);
    turned.asked.length = 0;
    expect(await eyeTeamsOf(["ann", "early", "ben", "cid"])).toEqual({ ann: teamId, ben: teamId });
    expect(turned.asked).toHaveLength(1);
    await sql(`UPDATE teams SET level = 30`);
    expect(await eyeTeamsOf(["ben", "cid"])).toEqual({ ben: teamId, cid: larks });
    expect(await eyeTeamsOf(["ben"], 31)).toEqual({});
    turned.asked.length = 0;
    expect(await eyeTeamsOf([])).toEqual({});
    expect(turned.asked).toEqual([]);
  });

  it("is none for who is out of the team or banned, until the ban ends", async () => {
    const teamId = await annsTeam();
    await sql(`UPDATE teams SET level = 30`);
    await ban("ben", world.now() + DAY);
    expect(await eyeTeamsOf(["ann", "ben"])).toEqual({ ann: teamId });
    pass(DAY + 1);
    expect(await eyeTeamsOf(["ann", "ben"])).toEqual({ ann: teamId, ben: teamId });
    await press("ben", "leave", { teamId });
    expect(await eyeTeamsOf(["ann", "ben"])).toEqual({ ann: teamId });
  });
});
