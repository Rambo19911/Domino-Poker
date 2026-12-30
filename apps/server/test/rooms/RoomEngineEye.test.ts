import type { EyeState } from "@domino-poker/core";
import type { KeptOpening } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { RoomEngine } from "../../src/rooms/RoomEngine.js";

/** What the engine of a room adds to Crystal Eye: the server's clock, and one answer to one request. */

const GAME = { gameId: "room-1" } as const;
const TURN = "turn-1";
const TURN_MS = 10_000;

/** The first turn is that of player 1, who has the Eye, in front of an engine whose own timer never fires. */
function firstTurn(onEyeOpened?: (opening: KeptOpening) => void, humanSeatIndices = [0], teams: EyeState["teams"] = [0, null, null, null]) {
  let now = 1_000;
  const engine = new RoomEngine({ clock: () => now, scheduler: { schedule: () => undefined, cancel: () => undefined }, ...(onEyeOpened ? { onEyeOpened } : {}) });
  const setup = { ...GAME, seed: "s", humanSeatIndices, dealerIndex: 3, turnDurationMs: TURN_MS, eye: { seed: "e", teams } } as const;
  expect(engine.dispatch({ type: "CREATE_GAME", requestId: "create", ...setup }).accepted).toBe(true);
  expect(engine.dispatch({ type: "START_TURN", ...GAME, requestId: "start", turnId: TURN, now: 0 }).accepted).toBe(true);
  const press = (requestId: string, said = 0) => engine.dispatch({ type: "OPEN_EYE", ...GAME, requestId, playerId: "1", turnId: TURN, now: said, target: 1, back: 0 });
  return { engine, press, wait: (ms: number) => void (now += ms) };
}

describe("Crystal Eye in the engine of a room", () => {
  it("is held against the server's clock, whatever time the command names", () => {
    const late = firstTurn();
    late.wait(TURN_MS + 1);
    expect(late.press("a").errors.map(({ code }) => code)).toEqual(["ACTION_TOO_LATE"]);
    expect(late.engine.getGameState().eye!.opened).toEqual([]);

    const inTime = firstTurn();
    inTime.wait(TURN_MS);
    expect(inTime.press("a", Number.MAX_SAFE_INTEGER)).toEqual({ accepted: true, idempotentReplay: false, events: [], errors: [] });
  });

  it("answers the same request again as taken, and opens nothing for it", () => {
    const { engine, press } = firstTurn();
    press("a");
    const { eye } = engine.getGameState();
    expect(press("a")).toEqual({ accepted: true, idempotentReplay: true, events: [], errors: [] });
    expect(press("b").errors.map(({ code }) => code)).toEqual(["used"]);
    expect(engine.getGameState().eye).toBe(eye);
    expect([engine.getSeq(), engine.getEventLog().length]).toEqual([1, 1]);
  });

  it("tells whoever keeps the match of each tile once, with the last event before it, and never of a press that opened none", () => {
    const told: KeptOpening[] = [];
    const { engine, press, wait } = firstTurn((opening) => told.push(opening));
    expect(told).toEqual([]);
    press("a");
    const [opened] = engine.getGameState().eye!.opened;
    expect(told).toEqual([{ ...opened, afterEvent: 1 }]);
    expect(told[0]).toMatchObject({ round: 1, by: 0, target: 1 });
    // Sent again, pressed again, and too late.
    press("a");
    press("b");
    wait(TURN_MS + 1);
    press("c");
    expect(engine.dispatch({ type: "TURN_TIMEOUT", ...GAME, requestId: "late", turnId: TURN, now: 0 }).accepted).toBe(true);
    expect(told).toHaveLength(1);
  });

  it("tells of each tile by itself, not of those before it", () => {
    const told: KeptOpening[] = [];
    const { engine, press } = firstTurn((opening) => told.push(opening), [0, 1], [0, 0, null, null]);
    press("a");
    expect(engine.dispatch({ type: "SUBMIT_BID", ...GAME, requestId: "bid", playerId: "1", turnId: TURN, now: 0, bid: 1 }).accepted).toBe(true);
    expect(engine.dispatch({ type: "START_TURN", ...GAME, requestId: "next", turnId: "turn-2", now: 0 }).accepted).toBe(true);
    expect(engine.dispatch({ type: "OPEN_EYE", ...GAME, requestId: "b", playerId: "2", turnId: "turn-2", now: 0, target: 2, back: 0 }).accepted).toBe(true);
    const { opened } = engine.getGameState().eye!;
    expect(told).toEqual([{ ...opened[0], afterEvent: 1 }, { ...opened[1], afterEvent: engine.getSeq() }]);
    expect(told.map(({ by, target }) => [by, target])).toEqual([[0, 1], [1, 2]]);
  });

  it("plays on where what it told could not be taken", () => {
    const { engine, press } = firstTurn(() => {
      throw new Error("the disk is full");
    });
    expect(press("a").accepted).toBe(true);
    expect(engine.getGameState().eye!.opened).toHaveLength(1);
  });
});
