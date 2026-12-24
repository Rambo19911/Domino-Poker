import { CLASSIC_CONFIG, replayClassic, type Seat } from "@domino-poker/core/classic";
import { botLoadout } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { SaidTexts } from "../../src/chat/SaidTexts.js";
import { type Client, ClassicWorld, firstLegal, START_COINS } from "./classicWorld.js";
import { publicKeyOf } from "../cup/keys.js";

/**
 * The match at the table as its players meet it (design 04, row 6c): over
 * sockets, through the real gateway, with the real tables on a fake clock.
 * Each client plays as a client does, from its own table frames: its hand,
 * the line, the turn id it was shown.
 */

/** What those in a room are told when it is over by itself. A page from before `gameOver` reads the reason, which it knows. */
const GAME_OVER = (roomId: string) => ({ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "owner_left", gameOver: true });

const FEE = 100;
const TARGET = 50;

type Frame = ReturnType<Client["tables"]>[number];

/** What everyone sees of a table frame: the frame without its receiver and their hand. */
function inPublic(frame: Frame): unknown {
  const { phase } = frame.table;
  const open = phase.kind === "playing" ? (({ hand: _hand, ...rest }) => rest)(phase) : phase;
  return { type: frame.type, events: frame.type === "CLASSIC_EVENT" ? frame.events : [], table: { ...frame.table, phase: open } };
}

const lastEvents = (client: Client): string[] => client.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events.map((event) => event.type) : []));
const isOver = (client: Client) => (): boolean => client.room()?.room.state !== "PLAYING";
const ended = (client: Client) => client.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events : [])).find((event) => event.type === "MATCH_ENDED");

/** A paid room filled as `seats` says ("bot" seats are the owner's bots) and its countdown run: the match is on. */
async function matchOf(world: ClassicWorld, people: readonly Client[], seats: readonly ("human" | "bot")[], fee = FEE): Promise<string> {
  const roomId = await world.roomOf(people[0]!, fee, TARGET);
  let next = 1;
  for (const at of [1, 2, 3] as const) {
    if (seats[at] === "bot") people[0]!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: at });
    else people[(next += 1) - 1]!.sit(roomId, at);
  }
  await world.settle();
  await world.advance(CLASSIC_CONFIG.countdownMs);
  expect(people[0]!.room()!.room.state).toBe("PLAYING");
  return roomId;
}

describe("a whole match at the table (04, row 6c)", () => {
  it("two people, two bots and a spectator: every change reaches everyone, only a seat sees its hand, the best two are paid, the moves replay it", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "full-1" });
    const [ann, ben, eve] = await world.connectAll(["ann", "ben", "eve"]);
    const roomId = await world.roomOf(ann!, FEE, TARGET);
    eve!.view(roomId);
    ben!.sit(roomId, 1);
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 2 });
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 3 });
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);

    await world.playOut(roomId, [ann!, ben!], isOver(ann!));

    // Everyone was told every change, in the same order; the seated saw their own hand and nobody else's.
    const seen = (client: Client) => client.tables().map(inPublic);
    expect(seen(eve!)).toEqual(seen(ann!));
    expect(seen(ben!)).toEqual(seen(ann!));
    expect(ann!.tables().length).toBeGreaterThan(40);
    for (const frame of eve!.tables()) {
      expect(frame.you).toBeNull();
      expect(frame.table.phase).not.toHaveProperty("hand");
    }
    for (const [client, seat] of [[ann!, 0], [ben!, 1]] as const) {
      for (const frame of client.tables()) {
        expect(frame.you).toBe(seat);
        if (frame.table.phase.kind === "playing") expect(frame.table.phase.hand!.length).toBe(frame.table.phase.handCounts[seat]);
      }
    }
    expect(JSON.stringify(eve!.frames)).not.toContain('"hand"');

    // The server keeps the pauses: a pass is shown for 1.5 s before the next turn opens, a round's end for 8 s before the next starts.
    const frames = eve!.tables();
    let breaks = 0;
    let passes = 0;
    frames.forEach((frame, at) => {
      const next = frames[at + 1];
      if (frame.type !== "CLASSIC_EVENT" || next === undefined) return;
      const passed = frame.events.filter((event) => event.type === "PASSED").length;
      if (frame.table.nextRoundAt !== undefined && frame.table.phase.kind === "roundOver") {
        breaks += 1;
        expect(frame.table.nextRoundAt).toBe(frame.serverNow + passed * CLASSIC_CONFIG.passPauseMs + CLASSIC_CONFIG.roundPauseMs);
        expect(next).toMatchObject({ serverNow: frame.table.nextRoundAt, events: [{ type: "ROUND_STARTED" }] });
      } else if (passed > 0 && frame.table.turnClock !== undefined) {
        passes += 1;
        expect(frame.table.turnClock.opensAt).toBe(frame.serverNow + passed * CLASSIC_CONFIG.passPauseMs);
        expect(frame.table.turnClock.endsAt).toBe(frame.table.turnClock.opensAt + CLASSIC_CONFIG.turnMs);
      }
    });
    expect(breaks).toBeGreaterThan(0);
    expect(passes).toBeGreaterThan(0);

    // The match ended at its target; the room shows the result; the best two people share the bank 70/30.
    const end = ended(eve!);
    expect(end).toMatchObject({ type: "MATCH_ENDED" });
    if (end?.type !== "MATCH_ENDED") return;
    expect(Math.max(...end.totals)).toBeGreaterThanOrEqual(TARGET);
    expect(ann!.room()!.room.state).toBe("RESULT");
    const people = end.standings.filter((seat) => seat === 0 || seat === 1);
    const name = (seat: Seat) => (seat === 0 ? "ann" : "ben");
    expect(world.memory.balance(name(people[0]!))).toBe(START_COINS - FEE + 140);
    expect(world.memory.balance(name(people[1]!))).toBe(START_COINS - FEE + 60);
    expect(world.memory.balanced()).toEqual({ fees: 2 * FEE, out: 2 * FEE });

    // The result tells everyone, the spectator too, what each seat was paid: exactly what the ledger paid.
    const [paidOut] = world.memory.settled;
    const shares = [0, 1, 2, 3].map((seat) => paidOut!.payouts.find((one) => one.ref === `${roomId}:m1:${seat}`)?.amount ?? 0);
    expect(shares.filter((share) => share > 0).sort()).toEqual([140, 60]);
    for (const client of [ann!, ben!, eve!]) {
      expect(client.room()!.room.payout).toEqual({ shares, burned: paidOut!.burned });
    }
    expect(ann!.rooms().filter((frame) => frame.room.state !== "RESULT").some((frame) => "payout" in frame.room)).toBe(false);

    // The record: every seat's place, the people finished, the moves replay the match to the same end.
    const [settled] = world.memory.settled;
    const record = settled!.record!;
    expect(record.rated).toBe(false);
    expect(record.seats.map((seat) => seat.place)).toEqual([0, 1, 2, 3].map((seat) => end.standings.indexOf(seat as Seat) + 1));
    expect(record.seats.map((seat) => seat.player)).toEqual(["human", "human", "bot", "bot"]);
    const replayed = replayClassic({ seed: "full-1", target: TARGET }, record.moves);
    expect(replayed.ok && replayed.state.phase).toMatchObject({ kind: "matchOver", standings: end.standings });
    expect(replayed.ok && replayed.state.totals).toEqual(end.totals);
    expect(world.live!.view(`${roomId}:m1`, null)?.phase.kind).toBe("matchOver");
  });

  it("four people, one who never plays: the clock plays for them after 20 s, then (A) at the bots' tempo, until they act", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "idle-1" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await matchOf(world, people, ["human", "human", "human", "human"]);
    const dan = people[3]!;
    const players = people.slice(0, 3);

    // dan's first turn: nobody plays for him until his clock runs out.
    await world.playOut(roomId, players, () => dan.table()!.table.phase.kind === "playing" && (dan.table()!.table.phase as { turn: Seat }).turn === 3);
    const opened = dan.table()!.table;
    const clock = opened.turnClock!;
    await world.playOut(roomId, players, () => dan.table()!.table.turnId !== opened.turnId);
    const timedOut = dan.tables().find((frame) => frame.type === "CLASSIC_EVENT" && frame.table.turnId > opened.turnId && frame.events.some((event) => event.type === "PLAYED" && event.seat === 3));
    expect(timedOut?.serverNow).toBe(clock.endsAt);
    expect(timedOut?.type === "CLASSIC_EVENT" && timedOut.events[0]).toMatchObject({ type: "PLAYED", seat: 3, source: "timeout" });

    // Three in a row: (A) shows at dan's seat for everyone, the room's people and dan.
    await world.playOut(roomId, players, () => dan.table()!.table.autopilot[3] || isOver(dan)());
    expect(people[0]!.table()!.table.autopilot).toEqual([false, false, false, true]);
    const playedFor = dan.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events : [])).filter((event) => event.type === "PLAYED" && event.seat === 3);
    expect(playedFor.length).toBeGreaterThanOrEqual(CLASSIC_CONFIG.idleMarkAfterTimeouts);

    // He writes in the chat: he is back, the mark goes, and his clock is his again.
    dan.chat(roomId, "sorry, back");
    await world.settle();
    expect(people[0]!.table()).toMatchObject({ type: "CLASSIC_STATE", table: { autopilot: [false, false, false, false] } });

    await world.playOut(roomId, people, isOver(dan));
    expect(lastEvents(dan)).toContain("MATCH_ENDED");
    // Idle is not away: dan is still eligible, sat to the end.
    expect(world.memory.settled[0]!.record!.seats[3]).toMatchObject({ outcome: "finished" });
  });
});

describe("one who comes to the table halfway (6e)", () => {
  it("is told what those who saw it all know: where the round's first tile lies in the line, who played each tile, and how each earlier round ended", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "halfway-1" });
    const [ann] = await world.connectAll(["ann"]);
    const roomId = await world.roomOf(ann!, 0, 300);
    for (const seat of [1, 2, 3] as const) ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);
    const lineNow = () => {
      const phase = ann!.table()!.table.phase;
      return phase.kind === "playing" ? phase.line : undefined;
    };
    // On into a later round, until a tile has gone to the left of the round's first one.
    await world.playOut(roomId, [ann!], () => ann!.table()!.table.round >= 2 && (lineNow()?.first ?? 0) >= 2);

    // What Ann saw: the tile each round began with, and how each round ended.
    const events = ann!.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events : []));
    const sinceRound = events.slice(events.map((event) => event.type).lastIndexOf("ROUND_STARTED"));
    const opened = sinceRound.find((event) => event.type === "PLAYED");
    const endings = events.flatMap((event) => (event.type === "ROUND_ENDED" ? [{ round: event.round, kind: event.result.kind }] : []));
    expect(endings.length).toBeGreaterThan(0);

    const eve = await world.connect("eve");
    eve.view(roomId);
    await world.settle();
    const seen = eve.table()!;
    expect(seen.type).toBe("CLASSIC_STATE");
    const line = seen.table.phase.kind === "playing" ? seen.table.phase.line : undefined;
    expect(line).toEqual(lineNow());
    const first = line!.tiles[line!.first]!;
    expect(opened).toMatchObject({ type: "PLAYED" });
    expect([first.left, first.right].sort()).toEqual(opened?.type === "PLAYED" ? [opened.tile.side1, opened.tile.side2].sort() : []);
    // Each tile is the one's who was seen to play it, counted in the room's seats for whoever looks.
    const tileKey = (a: number, b: number) => [a, b].sort().join("-");
    const played = new Map(sinceRound.flatMap((event) => (event.type === "PLAYED" ? [[tileKey(event.tile.side1, event.tile.side2), event.seat] as const] : [])));
    expect(line!.tiles.map((tile) => tile.seat)).toEqual(line!.tiles.map((tile) => played.get(tileKey(tile.left, tile.right))));
    expect(new Set(line!.tiles.map((tile) => tile.seat)).size).toBeGreaterThan(2);
    expect(seen.table.gains.map(({ round, kind }) => ({ round, kind }))).toEqual(endings);
  });
});

describe("leaving, going away and coming back (J9, J15, K3)", () => {
  it("one leaves: a bot plays the seat and they are told nothing more of the table; one goes away and comes back to their own hand; one goes and stays away", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "away-1" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const [ann, ben, cid, dan] = people as [Client, Client, Client, Client];
    const roomId = await matchOf(world, people, ["human", "human", "human", "human"]);
    await world.playOut(roomId, people, () => ann.table()!.table.turnId >= 6);

    // ben leaves: his fee is forfeit, a bot has his seat, and the table is no longer his to see.
    ben.leave(roomId);
    await world.settle();
    expect(ann.room()!.room.seats[1]).toEqual({ kind: "leaverBot", loadout: botLoadout(roomId, 1, "middle") });
    const benSaw = ben.tables().length;

    // cid's socket drops: the others see (A) on his seat and the autopilot plays it.
    cid.drop();
    await world.settle();
    expect(ann.room()!.room.seats[2]).toMatchObject({ kind: "human", away: true });
    expect(ann.table()!.table.autopilot).toEqual([false, false, true, false]);
    const stayers = [ann, dan];
    await world.playOut(roomId, stayers, () => ann.table()!.table.turnId >= 20);

    // He comes back: he is shown the room, his seat, and his own hand as the table has it, and plays on himself.
    const back = await world.connect("cid", { inPlaceOf: cid });
    await world.settle();
    expect(back.room()).toMatchObject({ you: 2, room: { state: "PLAYING" } });
    const shown = back.tables()[0]!;
    expect(shown).toMatchObject({ type: "CLASSIC_STATE", you: 2 });
    const truth = world.live!.view(`${roomId}:m1`, 2)!;
    expect(shown.table.phase).toEqual(truth.phase);
    expect(back.table()!.table.autopilot[2]).toBe(false);

    // dan goes and does not come back.
    dan.drop();
    await world.settle();
    await world.playOut(roomId, [ann, back], isOver(ann));

    expect(ben.tables()).toHaveLength(benSaw);
    const record = world.memory.settled[0]!.record!;
    expect(record.seats.map((seat) => ("outcome" in seat ? seat.outcome : "bot"))).toEqual(["finished", "left", "finished", "absent"]);
    // Eligible: ann and cid only (07, "Izmaksa"); the bank is theirs, 70/30 by place.
    const paid = world.memory.settled[0]!.payouts.map((payout) => payout.userId).sort();
    expect(paid).toEqual(["ann", "cid"]);
    expect(world.memory.balance("ben")).toBe(START_COINS - FEE);
    expect(world.memory.balance("dan")).toBe(START_COINS - FEE);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    // The absent's seat is free after the match; the leaver's bot's too (J11, J15).
    expect(ann.room()!.room.seats.map((seat) => seat.kind)).toEqual(["human", "free", "human", "free"]);

    // A person who comes back after the end is shown the result and the table as it ended.
    const late = await world.connect("cid", { inPlaceOf: back });
    expect(late.table()).toMatchObject({ type: "CLASSIC_STATE", you: 2, table: { phase: { kind: "matchOver" } } });
  });
});

describe("the owner leaves the match (J14)", () => {
  it("those who stay are shown its result and what it paid, and one who comes to watch too; nothing can follow it; the room closes by itself after 30 s", async () => {
    // A deal that ends in two rounds: five take this test past its time on a busy machine.
    const world = new ClassicWorld({ tables: "live", seeds: () => "last-2" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const [ann, ben, cid, dan] = people as [Client, Client, Client, Client];
    const roomId = await matchOf(world, people, ["human", "human", "human", "human"]);
    await world.playOut(roomId, people, () => ann.table()!.table.turnId >= 6);
    ann.leave(roomId);
    await world.settle();
    const annHeard = ann.classic().length;

    await world.playOut(roomId, [ben, cid, dan], isOver(ben));

    // The pot is paid as ever: the best two who stayed share it, the owner's fee stays in it.
    const [paidOut] = world.memory.settled;
    const shares = [0, 1, 2, 3].map((seat) => paidOut!.payouts.find((one) => one.ref === `${roomId}:m1:${seat}`)?.amount ?? 0);
    expect(shares[0]).toBe(0);
    expect(shares.filter((share) => share > 0).sort()).toEqual([120, 280]);
    expect(world.memory.balance("ann")).toBe(START_COINS - FEE);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });

    // Each of the three sees the result: the places on the table, the payout in the room, no owner's seat, and when the room closes.
    const endedAt = world.clock.now();
    for (const [client, seat] of [[ben, 1], [cid, 2], [dan, 3]] as const) {
      expect(client.room()).toEqual({
        type: "CLASSIC_ROOM",
        serverNow: endedAt,
        you: seat,
        room: {
          id: roomId,
          state: "RESULT",
          target: TARGET,
          entryFee: FEE,
          ownerSeat: null,
          seats: [{ kind: "leaverBot", loadout: botLoadout(roomId, 0, "middle") }, ...["ben", "cid", "dan"].map((name) => ({ kind: "human", name, avatar: `avatar-of-${name}`, publicKey: publicKeyOf(name), pending: false, away: false }))],
          decideBy: endedAt + 30_000,
          payout: { shares, burned: 0 }
        }
      });
      expect(client.table()).toMatchObject({ you: seat, table: { phase: { kind: "matchOver" } } });
      expect(client.closures()).toEqual([]);
    }

    // One who opens the room now is shown the same result, table and all.
    const eve = await world.connect("eve");
    eve.view(roomId);
    await world.settle();
    expect(eve.room()).toMatchObject({ you: null, room: { state: "RESULT", ownerSeat: null, payout: { shares, burned: 0 } } });
    expect(eve.table()).toMatchObject({ type: "CLASSIC_STATE", you: null, table: { phase: { kind: "matchOver" } } });

    // Nothing can follow it: no rematch for anyone, the owner who left included, and no new seat.
    ben.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    ann.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    eve.sit(roomId, 0);
    await world.settle();
    expect([ben.errors(), ann.errors(), eve.errors()]).toEqual([["wrong_state"], ["wrong_state"], ["wrong_state"]]);
    expect(dan.room()!.room.state).toBe("RESULT");

    // Leaving it costs nothing; the others go on seeing it.
    const before = world.memory.balance("cid");
    cid.leave(roomId);
    await world.settle();
    expect(world.memory.balance("cid")).toBe(before);
    expect(ben.room()!.room).toMatchObject({ state: "RESULT", seats: [{ kind: "leaverBot" }, { kind: "human" }, { kind: "free" }, { kind: "human" }], payout: { shares, burned: 0 } });

    // 30 s after the match ended the room closes, for the seated and the watcher; the table goes with it.
    await world.advance(29_999);
    expect(ben.closures()).toEqual([]);
    expect(world.live!.size).toBe(1);
    await world.advance(1);
    const closed = [GAME_OVER(roomId)];
    expect([ben.closures(), dan.closures(), eve.closures()]).toEqual([closed, closed, closed]);
    expect(world.live!.size).toBe(0);
    expect(world.rooms.isLive(roomId)).toBe(false);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    expect(world.memory.count("classic_refund")).toBe(0);

    // The owner who left heard none of it but their own refusal, and may open a room again now.
    expect(ann.classic().length).toBe(annHeard + 1);
    ann.create(TARGET, 0);
    await world.settle();
    expect(ann.room()).toMatchObject({ you: 0, room: { state: "WAITING" } });
  });

  it("the last one to stay leaves the result: nobody closed the room, so nobody is told that its owner did", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "last-2" });
    const people = await world.connectAll(["ann", "ben"]);
    const [ann, ben] = people as [Client, Client];
    const roomId = await matchOf(world, people, ["human", "human", "bot", "bot"]);
    ann.leave(roomId);
    await world.settle();
    await world.playOut(roomId, [ben], isOver(ben));
    expect(ben.room()!.room).toMatchObject({ state: "RESULT", ownerSeat: null });

    ben.leave(roomId);
    await world.advance(30_000);

    expect([ann, ben].map((client) => client.closures())).toEqual([[], []]);
    expect(world.rooms.isLive(roomId)).toBe(false);
    expect(world.live!.size).toBe(0);
    expect(world.clock.pendingTimers()).toBeLessThanOrEqual(1);

    // Both gone before the end: the bots finish, the pot burns, and neither hears of the result.
    const [cid, dan] = (await world.connectAll(["cid", "dan"])) as [Client, Client];
    const second = await matchOf(world, [cid, dan], ["human", "human", "bot", "bot"]);
    cid.leave(second);
    dan.drop();
    await world.settle();
    await world.runUntil(() => !world.rooms.isLive(second));
    expect(cid.rooms().concat(dan.rooms()).filter((frame) => frame.room.id === second && frame.room.state === "RESULT")).toEqual([]);
    expect(world.memory.settled.at(-1)).toMatchObject({ matchId: `${second}:m1`, payouts: [], burned: 2 * FEE });
    expect(world.live!.size).toBe(0);
  });

  it("bots play out a match everyone left: who watches sees who won, then the room is over; the owner hears nothing, and may open another room once the match is", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "last-3" });
    const [ann, eve] = (await world.connectAll(["ann", "eve"])) as [Client, Client];
    const roomId = await matchOf(world, [ann], ["human", "bot", "bot", "bot"], 0);
    eve.view(roomId);
    ann.leave(roomId);
    await world.settle();
    const annHeard = ann.classic().length;

    await world.playOut(roomId, [], isOver(eve));

    expect(eve.room()).toMatchObject({ you: null, room: { state: "RESULT", ownerSeat: null, decideBy: world.clock.now() + 30_000 } });
    expect(eve.table()).toMatchObject({ table: { phase: { kind: "matchOver" } } });
    expect(eve.closures()).toEqual([]);
    ann.create(TARGET, 0);
    await world.settle();
    expect(ann.room()).toMatchObject({ you: 0, room: { state: "WAITING" } });

    await world.advance(30_000);
    expect(eve.closures()).toEqual([GAME_OVER(roomId)]);
    expect(world.rooms.isLive(roomId)).toBe(false);
    expect(ann.classic().slice(annHeard).filter((frame) => "roomId" in frame && frame.roomId === roomId)).toEqual([]);
    expect(ann.closures()).toEqual([]);
  });
});

describe("a move once, and only on its turn (K12)", () => {
  it("the same move twice is applied once; an old turn is stale; one without a seat is not playing", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "k12-1" });
    const people = await world.connectAll(["ann", "ben", "cid", "dan", "eve"]);
    const eve = people[4]!;
    const roomId = await matchOf(world, people, ["human", "human", "human", "human"]);
    eve.view(roomId);
    await world.settle();
    // One who starts watching mid-match is shown the table at once, as a spectator sees it.
    expect(eve.tables()).toEqual([expect.objectContaining({ type: "CLASSIC_STATE", you: null, table: world.live!.view(`${roomId}:m1`, null) })]);
    await world.playOut(roomId, people.slice(0, 4), () => people.some((client) => firstLegal(client) !== undefined), () => undefined);
    const mover = people.find((client) => firstLegal(client) !== undefined)!;
    const move = firstLegal(mover)!;
    const before = lastEvents(eve).length;
    const frames = eve.tables().length;

    mover.play(roomId, move.turnId, move.tile, move.end);
    mover.play(roomId, move.turnId, move.tile, move.end);
    eve.play(roomId, move.turnId, move.tile, move.end);
    await world.settle();

    expect(lastEvents(eve).slice(before)[0]).toBe("PLAYED");
    expect(lastEvents(eve).slice(before).filter((type) => type === "PLAYED")).toHaveLength(1);
    // A refused move changes nothing, so nobody is told anything of it.
    expect(eve.tables()).toHaveLength(frames + 1);
    expect(mover.errors()).toEqual(["stale_turn"]);
    expect(eve.errors()).toEqual(["not_playing"]);
  });
});

describe("a move at an end that only All Fives has", () => {
  it("is refused in a Classic room as one that fits nowhere, to the page that sent it, and is no act of its person: (A) stays, and nobody is told", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "arms-1" });
    const [ann, eve] = (await world.connectAll(["ann", "eve"])) as [Client, Client];
    const annToo = await world.connect("ann");
    const roomId = await matchOf(world, [ann], ["human", "bot", "bot", "bot"], 0);
    eve.view(roomId);
    // ann lets her clock run out until the server plays for her, and then her turn comes.
    await world.playOut(roomId, [], () => ann.table()!.table.autopilot[0] && firstLegal(ann) !== undefined);
    const move = firstLegal(ann)!;
    const told = [annToo, eve].map((client) => client.frames.length);

    for (const end of ["up", "down"] as const) ann.play(roomId, move.turnId, move.tile, end);
    await world.settle();

    const refused = { type: "CLASSIC_ERROR", code: "illegal_play", roomId };
    expect(ann.classic().slice(-2)).toEqual([refused, refused]);
    expect([annToo, eve].map((client) => client.frames.length)).toEqual(told);
    expect(world.live!.view(`${roomId}:m1`, null)).toMatchObject({ turnId: move.turnId, autopilot: [true, false, false, false] });
    // The same tile at an end the line has is played, and is her back at the table.
    ann.play(roomId, move.turnId, move.tile, move.end);
    await world.settle();
    expect(eve.table()).toMatchObject({ type: "CLASSIC_EVENT", events: [{ type: "PLAYED", seat: 0, source: "player" }], table: { autopilot: [false, false, false, false] } });
  });
});

describe("the room's chat (J6, J20)", () => {
  it("a line said while the room waits or at its table may be translated; one refused was never said", async () => {
    const said = new SaidTexts();
    const world = new ClassicWorld({ tables: "live", said });
    const [ann, lou] = await world.connectAll(["ann", "lou"]);
    const roomId = await world.roomOf(ann!, 0, TARGET);

    ann!.chat(roomId, " my friend ");
    lou!.chat(roomId, "translate this for me");
    await world.settle();

    expect(ann!.lines()).toMatchObject([{ text: "my friend" }]);
    expect(said.has("my friend")).toBe(true);
    expect(said.has("translate this for me")).toBe(false);
  });

  it("the seated and the viewers write and read it from the wait on; a guest cannot write; nobody writes twice in 3 s; one who joins is sent the lines so far", async () => {
    const world = new ClassicWorld({ tables: "live" });
    const [ann, ben, eve, fay, lou] = await world.connectAll(["ann", "ben", "eve", "fay", "lou"]);
    const guest = await world.connect(undefined);
    const roomId = await world.roomOf(ann!, 0, TARGET);
    guest.sit(roomId, 2);
    ben!.sit(roomId, 1);
    eve!.view(roomId);
    await world.settle();
    // No lines yet: one who comes in is sent no chat at all.
    expect(eve!.types()).not.toContain("CLASSIC_CHAT");

    ann!.chat(roomId, "  gl hf  ");
    await world.settle();
    // One who comes in now is sent the line so far.
    fay!.view(roomId);
    expect(fay!.classic().filter((frame) => frame.type === "CLASSIC_CHAT")).toMatchObject([{ messages: [{ text: "gl hf", author: { name: "ann", seat: 0 } }] }]);
    eve!.chat(roomId, "go ben");
    guest.chat(roomId, "hi");
    lou!.chat(roomId, "let me in");
    await world.settle();
    ann!.chat(roomId, "again");
    await world.settle();

    const lines = [
      { text: "gl hf", author: { name: "ann", seat: 0 } },
      { text: "go ben", author: { name: "eve", seat: null } }
    ];
    for (const client of [ann!, ben!, eve!, fay!, guest]) expect(client.lines(), client.id).toMatchObject(lines);
    expect(lou!.lines()).toEqual([]);
    expect(guest.errors()).toEqual(["guests_cannot_chat"]);
    expect(lou!.errors()).toEqual(["not_playing"]);
    expect(ann!.errors()).toEqual(["chat_rate_limited"]);
    expect(JSON.stringify(ann!.lines())).not.toContain("userId");


    // At the table too, the lines reach everyone; three seconds on ann writes again.
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 3 });
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);
    ann!.chat(roomId, "good luck");
    await world.settle();
    for (const client of [ann!, ben!, eve!, fay!, guest]) expect(client.lines().at(-1), client.id).toMatchObject({ text: "good luck", author: { seat: 0 } });
    // A spectator's line at the table is heard by all and does not touch any seat.
    eve!.chat(roomId, "nice");
    await world.settle();
    for (const client of [ann!, ben!, eve!, fay!, guest]) expect(client.lines().at(-1), client.id).toMatchObject({ text: "nice", author: { name: "eve", seat: null } });
    expect(world.live!.view(`${roomId}:m1`, null)!.autopilot).toEqual([false, false, false, false]);
    expect(eve!.errors()).toEqual([]);
    expect(world.logged.filter((line) => line.includes("failed"))).toEqual([]);
  });
});

describe("who moves a seat, and when (J3, R13)", () => {
  it("a bot moves a bot's pause after its turn opens; a person next to it has the whole 20 s", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "tempo-1" });
    const [ann, ben, eve] = await world.connectAll(["ann", "ben", "eve"]);
    const roomId = await world.roomOf(ann!, FEE, TARGET);
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 1 });
    ben!.sit(roomId, 2);
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 3 });
    eve!.view(roomId);
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);

    // Nobody plays: each seat's first move comes when its clock says, a bot's after 0.8 s, a person's after 20 s.
    await world.playOut(roomId, [], isOver(eve!), () => undefined);
    const waited = new Map<number, number>();
    const frames = eve!.tables();
    frames.forEach((frame, at) => {
      const opened = frames[at - 1]?.table.turnClock?.opensAt;
      const [moved] = frame.type === "CLASSIC_EVENT" ? frame.events : [];
      if (opened === undefined || moved?.type !== "PLAYED" || waited.has(moved.seat)) return;
      waited.set(moved.seat, frame.serverNow - opened);
    });
    expect(Object.fromEntries(waited)).toEqual({ 0: CLASSIC_CONFIG.turnMs, 1: 800, 2: CLASSIC_CONFIG.turnMs, 3: 800 });
  });
});

describe("a match cut short", () => {
  it("the owner goes after the match: the room closes and forgets its table", async () => {
    const world = new ClassicWorld({ tables: "live", seeds: () => "forget-1" });
    const [ann] = await world.connectAll(["ann"]);
    const roomId = await matchOf(world, [ann!], ["human", "bot", "bot", "bot"], 0);
    await world.playOut(roomId, [ann!], () => ann!.room()!.room.state === "RESULT");
    expect(world.live!.size).toBe(1);

    ann!.leave(roomId);
    await world.settle();

    expect(ann!.types()).toContain("CLASSIC_ROOM_CLOSED");
    expect(world.live!.size).toBe(0);
  });

  it("an admin closes the room mid-match: the table stops and is forgotten, and nobody hears of it again", async () => {
    const world = new ClassicWorld({ tables: "live" });
    const people = await world.connectAll(["ann", "ben"]);
    const roomId = await matchOf(world, [...people], ["human", "human", "bot", "bot"]);
    await world.playOut(roomId, people, () => people[0]!.table()!.table.turnId >= 5);
    expect(world.live!.size).toBe(1);

    world.rooms.close(roomId, "admin");
    await world.settle();
    const heard = people[0]!.frames.length;
    await world.run(5 * 60_000);

    expect(world.live!.size).toBe(0);
    expect(people[0]!.frames).toHaveLength(heard);
    expect(world.memory.cancelled).toHaveLength(1);
    expect(world.memory.balanced()).toEqual({ fees: 2 * FEE, out: 2 * FEE });
    expect(world.clock.pendingTimers()).toBe(0);
  });
});
