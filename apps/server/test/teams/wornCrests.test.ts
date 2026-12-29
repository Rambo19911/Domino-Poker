import { crestSetting, CRYSTAL_LEVELS, PLAIN_CREST } from "@domino-poker/shared";
import { expect, it } from "vitest";

import { CREST, describeTeamsOverHttp, idOf, newPress } from "./teamWorld.js";

const plain = { code: CREST, setting: 0 };
/** All that the first `level` levels cost. */
const costOf = (level: number): number => CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);
const WHO_WEARS = /JOIN teams t ON t\.id = m\.team_id/u;

describeTeamsOverHttp("The crest a member of a team wears", ({ turned, sql, keyOf, pay, trust, press, admin, found, letIn, annsTeam, come, crestOf, redrawn, turnTeams, startAnew, settled, round, pass, now, log, deleteAccount }) => {
  const seen = async () => Promise.all(["ann", "ben", "cid"].map(crestOf));

  it("comes with the founding and with being let in, and nobody else has one", async () => {
    const teamId = await found("ann");
    await settled();
    expect([await seen(), redrawn()]).toEqual([[plain, undefined, undefined], ["ann"]]);
    await letIn("ann", teamId, "ben");
    await settled();
    expect([await seen(), redrawn()]).toEqual([[plain, plain, undefined], ["ben"]]);
  });

  it("is gone at once for who leaves and for who is removed, and the others keep it", async () => {
    const teamId = await annsTeam();
    await letIn("ann", teamId, "cid");
    await settled();
    redrawn();
    expect(await press("ben", "leave", { teamId })).toEqual({ closed: false });
    await settled();
    expect([await seen(), redrawn()]).toEqual([[plain, undefined, plain], ["ben"]]);
    await press("ann", "remove", { teamId, player: await keyOf("cid") });
    await settled();
    expect([await seen(), redrawn()]).toEqual([[plain, undefined, undefined], ["cid"]]);
  });

  it("is gone for everybody when the team closes, for who has disbanded a team that is kept, and with an account", async () => {
    const teamId = await annsTeam();
    await letIn("ann", teamId, "cid");
    await press("ann", "disband", { teamId, on: true });
    await press("ben", "keep", { teamId });
    await settled();
    expect(await seen()).toEqual([undefined, plain, plain]);
    redrawn();
    await deleteAccount("cid");
    await settled();
    expect(redrawn()).toEqual(["cid"]);
    await press("ben", "disband", { teamId, on: true });
    pass(8 * 86_400_000);
    await round();
    await settled();
    expect([await seen(), redrawn()]).toEqual([[undefined, undefined, undefined], ["ben"]]);
  });

  it("gets its next setting with the tenth level, for all of the team at once, and no other with the eleventh", async () => {
    const teamId = await annsTeam();
    await trust("ann");
    await pay("ann", 200_000_000);
    const invest = async (amount: number): Promise<void> => {
      expect(await press("ann", "invest", { teamId, pressId: newPress(), amount })).toMatchObject({ amount });
      await settled();
    };
    await sql(`UPDATE teams SET invested = ${costOf(10) - 1_000}, played_days = 400, level = 9, back_level = 5 WHERE id = @1`, teamId);
    await invest(100);
    expect(await seen()).toEqual([{ code: CREST, setting: 5 }, { code: CREST, setting: 5 }, undefined]);
    redrawn();
    await invest(900);
    expect([await seen(), redrawn()]).toEqual([[{ code: CREST, setting: 10 }, { code: CREST, setting: 10 }, undefined], ["ann", "ben"]]);
    await invest(CRYSTAL_LEVELS[10]!.price);
    expect([await seen(), redrawn()]).toEqual([[{ code: CREST, setting: 10 }, { code: CREST, setting: 10 }, undefined], []]);
  });

  it("is the plain one from the moment the house takes away the one they had", async () => {
    const teamId = await annsTeam();
    await settled();
    redrawn();
    await admin("PATCH", `teams/${teamId}`, { resetCrest: true, reason: "rude" });
    await settled();
    expect([await seen(), redrawn()]).toEqual([[{ code: PLAIN_CREST, setting: 0 }, { code: PLAIN_CREST, setting: 0 }, undefined], ["ann", "ben"]]);
  });

  it("is on nobody while Teams is switched off, and back when it is on again", async () => {
    await annsTeam();
    await settled();
    redrawn();
    await turnTeams(false);
    expect([await seen(), redrawn()]).toEqual([[undefined, undefined, undefined], ["ann", "ben"]]);
    // Another switch was turned.
    await turnTeams(false);
    expect(redrawn()).toEqual([]);
    await turnTeams(true);
    expect([await seen(), redrawn()]).toEqual([[plain, plain, undefined], ["ann", "ben"]]);
  });

  it("asks the database once for a deed, and neither for a player nor for a line of the chat", async () => {
    const teamId = await annsTeam();
    await settled();
    turned.asked.length = 0;
    const questions = (): number => turned.asked.splice(0).filter((text) => WHO_WEARS.test(text) && text.includes("t.crest")).length;
    await seen();
    await press("ann", "chat", { teamId, pressId: newPress(), text: "Hello" });
    await press("ben", "chat/read", { teamId, seq: 3 });
    await settled();
    expect(questions()).toBe(0);
    await press("ben", "leave", { teamId });
    await settled();
    expect(questions()).toBe(1);
  });

  it("is looked for again in the next round when the database did not answer, and no line of the log says whose", async () => {
    const teamId = await annsTeam();
    await settled();
    log();
    redrawn();
    turned.broken = /t\.crest, t\.level/u;
    await press("ben", "leave", { teamId });
    await settled();
    expect([await crestOf("ben"), log()]).toEqual([plain, [expect.stringMatching(/^\[teams\] looking what crest is worn failed \(Error 08006\)$/u)]]);
    turned.broken = undefined;
    await round();
    expect([await crestOf("ben"), redrawn(), log()]).toEqual([undefined, ["ben"], []]);
    turned.asked.length = 0;
    await round();
    expect(turned.asked.filter((text) => text.includes("t.crest, t.level"))).toEqual([]);
  });

  it("is known to a server from its start on, which tells nobody then; and all are looked at when something may have gone by unheard", async () => {
    const teamId = await annsTeam();
    const told: string[] = [];
    const other = await startAnew((userId) => told.push(userId));
    expect([other.of(idOf("ann")), other.of(idOf("ben")), other.of(idOf("cid")), told]).toEqual([plain, plain, undefined, []]);
    await press("ben", "leave", { teamId });
    await letIn("ann", teamId, "cid");
    await other.look();
    expect([other.of(idOf("ann")), other.of(idOf("ben")), other.of(idOf("cid")), told.sort()]).toEqual([plain, undefined, plain, [idOf("ben"), idOf("cid")]]);
  });

  it("goes over to the new team of who has left one, also if the old one is looked at last", async () => {
    const teamId = await annsTeam();
    const other = await startAnew(() => undefined);
    await sql(`UPDATE teams SET level = 20 WHERE id = @1`, await found("cid", "Day Larks", "LRK"));
    const [larks] = (await sql(`SELECT id FROM teams WHERE name = 'Day Larks'`)) as readonly { readonly id: string }[];
    await sql(`UPDATE team_members SET team_id = @1, joined_at = ${now()} WHERE user_id = @2`, larks!.id, idOf("ben"));
    await other.look(larks!.id);
    await other.look(teamId);
    expect(other.of(idOf("ben"))).toEqual({ code: CREST, setting: crestSetting(20) });
  });

  it("does not wait for a page: also who is not here is looked at", async () => {
    const teamId = await annsTeam();
    await come("ann");
    await settled();
    redrawn();
    await press("ann", "remove", { teamId, player: await keyOf("ben") });
    await settled();
    expect(redrawn()).toEqual(["ben"]);
  });
});
