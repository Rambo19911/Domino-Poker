import { describe, expect, it } from "vitest";

import { RoomEngine } from "../../src/rooms/RoomEngine.js";

/** What the engine of a room adds to Crystal Eye: the server's clock, and one answer to one request. */

const GAME = { gameId: "room-1" } as const;
const TURN = "turn-1";
const TURN_MS = 10_000;

/** The first turn is that of player 1, who has the Eye, in front of an engine whose own timer never fires. */
function firstTurn() {
  let now = 1_000;
  const engine = new RoomEngine({ clock: () => now, scheduler: { schedule: () => undefined, cancel: () => undefined } });
  const setup = { ...GAME, seed: "s", humanSeatIndices: [0], dealerIndex: 3, turnDurationMs: TURN_MS, eye: { seed: "e", teams: [0, null, null, null] } } as const;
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
});
