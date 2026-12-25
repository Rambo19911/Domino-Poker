import { CLASSIC_CONFIG, FIVES_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { type Client, ClassicWorld } from "./classicWorld.js";

/**
 * A match of All Fives at the real tables, over sockets and on a fake clock:
 * the time, the bots, the absent and the rematch are Classic's, and a page
 * from before the game hears nothing of it.
 */

const FEE = 100;

const heard = (client: Client): string[] => client.frames.filter((frame) => frame.startsWith(`{"type":"${classic.CLASSIC_MESSAGE_PREFIX}`));
const isOver = (client: Client) => (): boolean => client.room()!.room.state !== "PLAYING";

describe("a match of All Fives at the table", () => {
  it("a bot moves 0.8 s after its turn opens and 1.4 s after a tile that scored, a person has 20 s, a pass is shown for 1.5 s and a round's end for 8 s; after three clocks run out the server plays for them", async () => {
    const world = new ClassicWorld({ fives: true, tables: "live", seeds: () => "fives-tempo-1" });
    const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"], { fives: true })) as [Client, Client, Client];
    const roomId = await world.fivesMatch([ann, ben], FEE, 300);
    eve.view(roomId);

    await world.playOut(roomId, [], isOver(eve), () => undefined);

    const { turnMs, passPauseMs, roundPauseMs, idleMarkAfterTimeouts } = CLASSIC_CONFIG;
    const waited: Record<number, (number | string)[]> = { 0: [], 1: [], 2: [], 3: [] };
    let pointsShown = 0;
    const frames = eve.fivesTables();
    let passes = 0;
    frames.slice(1).forEach((frame, at) => {
      const { table: before } = frames[at]!;
      if (frame.type !== "CLASSIC_EVENT") return;
      const [first] = frame.events;
      if (first?.type === "PLAYED") {
        const ms = frame.serverNow - before.turnClock!.opensAt;
        const told = frames[at]!.type === "CLASSIC_EVENT" ? frames[at]!.events : [];
        // A pass is shown for longer than the points.
        const scored = told.some((event) => event.type === "PLAYED" && event.points > 0) && !told.some(({ type }) => type === "PASSED");
        const pause = scored ? FIVES_CONFIG.pointsShownMs : 800;
        pointsShown += Number(scored);
        waited[first.seat]!.push(ms === turnMs ? "clock" : ms === pause ? "pause" : ms);
      }
      else expect(frame).toMatchObject({ serverNow: before.nextRoundAt, events: [{ type: "ROUND_STARTED" }] });
      const shown = frame.serverNow + frame.events.filter(({ type }) => type === "PASSED").length * passPauseMs;
      passes += Number(shown > frame.serverNow);
      const { turnClock, nextRoundAt, phase } = frame.table;
      expect({ turnClock, nextRoundAt }).toEqual(
        phase.kind === "playing" ? { turnClock: { opensAt: shown, endsAt: shown + turnMs } } : phase.kind === "roundOver" ? { nextRoundAt: shown + roundPauseMs } : {}
      );
    });
    expect(passes).toBeGreaterThan(0);
    expect(pointsShown).toBeGreaterThan(0);
    expect(frames.at(-1)!.table.round).toBeGreaterThan(1);
    // The two people first, then the two bots.
    for (const seat of [0, 1]) expect(waited[seat]!.slice(0, 5)).toEqual([...Array<string>(idleMarkAfterTimeouts).fill("clock"), "pause", "pause"]);
    for (const seat of [2, 3]) expect(new Set(waited[seat])).toEqual(new Set(["pause"]));
    expect(frames.at(-1)!.table.autopilot).toEqual([true, true, false, false]);
    // Not to move is not to leave: both are paid.
    expect(world.memory.settled[0]!.payouts.map(({ amount }) => amount)).toEqual([140, 60]);
  });

  it("a page from before the game hears nothing of the match its own person plays in another, and neither does one that looks for the room", async () => {
    const world = new ClassicWorld({ fives: true, tables: "live", seeds: () => "fives-old-1" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"], { fives: true });
    const [annOld, eveOld] = (await world.connectAll(["ann", "eve"])) as [Client, Client];
    annOld.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const roomId = await world.fivesMatch(people, FEE);
    await world.playOut(roomId, people, () => people[0]!.fivesTable()!.table.turnId >= 4);
    // One that connects in the middle of it, too.
    const annLate = await world.connect("ann");
    eveOld.view(roomId);
    annLate.play(roomId, people[0]!.fivesTable()!.table.turnId, { side1: 0, side2: 0 }, "up");
    await world.playOut(roomId, people, isOver(people[0]!));
    await world.advance(1_000);

    expect(people[0]!.fivesTables().length).toBeGreaterThan(20);
    expect(heard(annOld).map((frame) => JSON.parse(frame) as unknown)).toEqual([{ type: "CLASSIC_ROOMS", serverNow: expect.any(Number), rooms: [] }]);
    const noRoom = [{ type: "CLASSIC_ERROR", code: "room_not_found", roomId }];
    expect([eveOld.classic(), annLate.classic()]).toEqual([noRoom, noRoom]);
  });

  it("one who comes back is shown the table with their own hand and plays on; the owner's rematch is All Fives again, for a new fee", async () => {
    const world = new ClassicWorld({ fives: true, tables: "live", seeds: () => "fives-back-1" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"], { fives: true });
    const [ann, ben, cid, dan] = people as [Client, Client, Client, Client];
    const roomId = await world.fivesMatch(people, FEE);
    await world.playOut(roomId, people, () => ann.fivesTable()!.table.turnId >= 4);
    ben.drop();
    await world.settle();
    expect(ann.fivesTable()!.table.autopilot).toEqual([false, true, false, false]);
    await world.playOut(roomId, [ann, cid, dan], () => ann.fivesTable()!.table.turnId >= 10);

    const back = await world.connect("ben", { inPlaceOf: ben, fives: true });
    await world.settle();
    expect(back.fivesTables()[0]).toMatchObject({ type: "CLASSIC_STATE", you: 1, table: { phase: (world.live!.view(`${roomId}:m1`, 1) as classic.FivesTableView).phase } });
    expect(back.fivesTable()!.table.autopilot[1]).toBe(false);
    const now = [ann, back, cid, dan];
    await world.playOut(roomId, now, isOver(ann));
    expect(world.memory.settled[0]!.record!.seats.map((seat) => "outcome" in seat && seat.outcome)).toEqual(["finished", "finished", "finished", "finished"]);

    ann.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();
    await world.advance(CLASSIC_CONFIG.rematchCountdownMs);
    expect(world.memory.begun.map(({ matchId, rules, pot }) => ({ matchId, rules, pot }))).toEqual([1, 2].map((n) => ({ matchId: `${roomId}:m${n}`, rules: "fives", pot: 4 * FEE })));
    expect(cid.fivesTable()!.table).toMatchObject({ rules: "fives", matchId: `${roomId}:m2`, round: 1, totals: [0, 0, 0, 0] });
  });
});
