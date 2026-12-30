import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { eyeOwners, eyeTeams } from "../../src/teams/eyeTeams.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { PlayWorld, START } from "./playWorld.js";
import { lookAtEverything } from "./secrecy.js";
import { tilesIn } from "./tableWorld.js";

// Thousands of fake-clock steps against a real database: the time grows with the machine's load.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SEED = Uint8Array.from({ length: 32 }, (_, index) => (index * 37 + 11) & 0xff);
/** Names that would be found anywhere. */
const OWLS = "team-of-the-night-owls";
const LARKS = "team-of-the-day-larks";

describeIfPostgres("Crystal Eye in the Weekly Cup, over crashes and with its switch (real PostgreSQL, real tables)", () => {
  let world: PlayWorld;
  /** With which team each account has it, the switch, and every question that was asked. */
  const teams = new Map<string, string>();
  let isOn: boolean;
  const asked: (readonly string[])[] = [];
  let ids: string[];
  let outsider: string;

  beforeEach(async () => {
    teams.clear();
    asked.length = 0;
    isOn = true;
    const facts = {
      teamsWith: async (userIds: readonly string[]) => {
        asked.push(userIds);
        return new Map([...teams].filter(([userId]) => userIds.includes(userId)));
      }
    };
    world = await PlayWorld.open({ seed: SEED, eyeOwners: eyeOwners({ facts, isOn: () => isOn }) });
    [outsider, ...ids] = (await world.addAccounts(10)) as [string, ...string[]];
    // All but the last three, in two teams that are found at every table.
    ids.slice(0, 6).forEach((id, index) => teams.set(id, index % 2 === 0 ? OWLS : LARKS));
    await world.toTheStart(ids);
  });

  afterEach(() => world.close());

  /** The process dies, and another server takes the cup over as soon as the lease has run out. */
  const takenOver = async (): Promise<void> => {
    await world.crash();
    const crashedAt = world.clock.now();
    await world.startAgain();
    await world.advanceTo(crashedAt + LEASE_TTL_MS + WAKE_INTERVAL_MS);
  };
  const eyeOfInputs = (from: number, to?: number) => world.opened.slice(from, to).map(({ input }) => input.eyeTeams);
  /** What the seats of the table opened as the `n`th should have, by who sits there. */
  const seatsOf = (n: number) => world.opened[n]!.input.table.seats.map((seat) => (seat.kind === "user" ? seat.userId : undefined));
  const roundOf = (client: Client): number | undefined => client.table()?.view.game.currentRound;

  /** A page of somebody who has the Eye, and when it may, it presses. */
  const presser = async (): Promise<{ readonly page: Client; readonly act: () => void; readonly presses: () => number }> => {
    const page = await world.net.connect(ids[0]!);
    let presses = 0;
    const act = (): void => {
      const view = page.table()?.view;
      if (view?.you.ownEye !== "ready") return;
      const answer = page.openEye(view, view.game.turnId!, (view.you.seat + 1) % 4, 1);
      expect(answer).toMatchObject({ ok: true });
      presses += 1;
    };
    return { page, act, presses: () => presses };
  };

  it("is asked for once as a table is first opened, about all its accounts together; the table keeps it over crashes, whoever leaves a team or the switch", async () => {
    await world.advanceTo(START + 10_000);
    const expected = [0, 1, 2].map((n) => eyeTeams(seatsOf(n), teams));
    expect(expected.flat().filter((team) => team !== null)).toHaveLength(6);
    expect(eyeOfInputs(0)).toEqual(expected);
    expect(asked).toEqual([0, 1, 2].map((n) => seatsOf(n).filter((userId) => userId !== undefined)));

    // It dies before any round is saved. By the time another has taken over nobody is in a team, and the switch is off.
    teams.clear();
    isOn = false;
    await takenOver();
    expect(eyeOfInputs(3)).toEqual(expected);

    // It dies again in the middle of round 2, with a tile open.
    const { page, act, presses } = await presser();
    const watcher = await world.net.connect(outsider);
    expect(watcher.watch({ ...page.table()!.view })).toMatchObject({ ok: true });
    await world.run(() => roundOf(page) === 2 && presses() === 2, act);
    expect(page.table()!.view).toMatchObject({ you: { ownEye: "spent", eyeTiles: [{}] } });
    await takenOver();
    expect(eyeOfInputs(6)).toEqual(expected);
    expect(world.opened.slice(6).every(({ from }) => from !== undefined)).toBe(true);
    expect(page.table()!.view).toMatchObject({ game: { currentRound: 2 }, you: { ownEye: "waiting" } });
    expect(page.table()!.view.you).not.toHaveProperty("eyeTiles");
    await world.run(() => roundOf(page) === 3 && presses() === 4, act);
    expect(asked).toHaveLength(3);

    // What is saved between the rounds, the admin's page and the lines of the log say nothing of it.
    const saved = await world.rows<{ state_json: string }>(`SELECT state_json FROM cup_checkpoints`);
    expect(saved).toHaveLength(3);
    const overview = JSON.stringify(await world.admin.overview());
    expect(overview).toContain('"tables"');
    expect(tilesIn(JSON.parse(overview))).toEqual([]);
    for (const text of [...saved.map(({ state_json }) => state_json), overview, ...world.lines]) expect(text).not.toMatch(/eye|team/iu);

    // The next stage's tables are new ones, and the switch is still off.
    const before = world.opened.length;
    await world.run(() => world.decisions.length === 2, act);
    await world.advanceTo(world.clock.now() + 1_000);
    expect(world.opened.length).toBeGreaterThan(before);
    expect(eyeOfInputs(before).flat().every((team) => team === null)).toBe(true);
    expect(asked).toHaveLength(3);

    expect(lookAtEverything(world.net).toWatchers).toBeGreaterThan(50);
    const sent = world.net.sent.map(({ payload }) => payload).join("");
    expect(sent).toContain('"eyed"');
    expect(sent).not.toMatch(/night-owls|day-larks/u);
  });

  it("switched on again, the tables of the next stage have it", async () => {
    isOn = false;
    await world.advanceTo(START + 10_000);
    expect(eyeOfInputs(0).flat().every((team) => team === null)).toBe(true);
    isOn = true;
    await world.run(() => world.decisions.length === 2);
    await world.advanceTo(world.clock.now() + 1_000);
    expect(eyeOfInputs(3)).toEqual(world.opened.slice(3).map((_table, n) => eyeTeams(seatsOf(3 + n), teams)));
    expect(asked).toHaveLength(world.opened.length - 3);
  });

  it("a table that the release before the Eye had opened plays on without it to the end of its match, and nobody is asked about it", async () => {
    await world.advanceTo(START + 10_000);
    // That release does not know the column.
    await world.rows(`UPDATE cup_tables SET eye_teams = NULL`);
    await takenOver();
    const page = await world.net.connect(ids[0]!);
    expect(eyeOfInputs(3)).toEqual([undefined, undefined, undefined]);
    expect(page.table()!.view.you).not.toHaveProperty("ownEye");
    expect(asked).toHaveLength(3);
    // The tables of the next stage are this release's own.
    await world.run(() => world.decisions.length === 2);
    await world.advanceTo(world.clock.now() + 1_000);
    expect(eyeOfInputs(6).flat().some((team) => team !== null)).toBe(true);
  });
});
