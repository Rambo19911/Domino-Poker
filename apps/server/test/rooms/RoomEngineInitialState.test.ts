import { describe, expect, it } from "vitest";

import { GameDirector } from "../../src/rooms/GameDirector.js";
import { RoomEngine } from "../../src/rooms/RoomEngine.js";
import { ManualTimerController } from "../../src/timers/ManualTimerController.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";

const gameId = "room-1";

function newEngine(): RoomEngine {
  const engine = new RoomEngine({ clock: () => 1_000, scheduler: noopTurnTimerScheduler });
  expect(
    engine.dispatch({ type: "CREATE_GAME", gameId, requestId: "create", seed: "seed-1", humanSeatIndices: [], numberOfRounds: 2 })
      .accepted
  ).toBe(true);
  return engine;
}

/** Plays the all-bot game until the first round is over and returns the engine. */
function playedToRoundEnd(): RoomEngine {
  const engine = newEngine();
  const director = new GameDirector({ engine, gameId });
  while (engine.getGameState().coreState.phase !== "roundEnd") {
    director.step();
  }
  return engine;
}

describe("RoomEngine started from a state it is given", () => {
  it("has no state until a game is created, when it is given none", () => {
    const engine = new RoomEngine({ clock: () => 0, scheduler: noopTurnTimerScheduler });

    expect(engine.hasState()).toBe(false);
  });

  it("holds the given state from the start", () => {
    const state = playedToRoundEnd().getGameState();

    const engine = new RoomEngine({ clock: () => 0, scheduler: noopTurnTimerScheduler, initialState: state });

    expect(engine.hasState()).toBe(true);
    expect(engine.getGameState()).toBe(state);
    expect(engine.getSeq()).toBe(0);
  });

  it("plays on from the given state to the same end as the engine it came from", () => {
    const original = playedToRoundEnd();
    const copy = new RoomEngine({
      clock: () => 1_000,
      scheduler: noopTurnTimerScheduler,
      initialState: JSON.parse(JSON.stringify(original.getGameState()))
    });

    new GameDirector({ engine: original, gameId }).advance();
    new GameDirector({ engine: copy, gameId }).advance();

    expect(copy.getGameState().coreState.phase).toBe("gameEnd");
    expect(copy.getPublicSnapshot()).toEqual(original.getPublicSnapshot());
  });

  it("refuses to create a game over the given state", () => {
    const engine = new RoomEngine({
      clock: () => 0,
      scheduler: noopTurnTimerScheduler,
      initialState: playedToRoundEnd().getGameState()
    });

    const created = engine.dispatch({ type: "CREATE_GAME", gameId, requestId: "again", seed: "other" });

    expect(created.accepted).toBe(false);
    expect(created.errors.map((error) => error.code)).toEqual(["game_already_created"]);
  });

  it("arms the turn timer for turns opened after it was given a state", () => {
    const timer = new ManualTimerController(5_000);
    const engine = new RoomEngine({
      clock: timer.now,
      scheduler: timer.scheduler,
      initialState: playedToRoundEnd().getGameState()
    });
    expect(timer.hasPendingTimer()).toBe(false);

    engine.dispatch({ type: "START_NEXT_ROUND", gameId, requestId: "next" });
    engine.dispatch({ type: "START_TURN", gameId, requestId: "start", turnId: "t-1", now: 0 });

    expect(timer.hasPendingTimer()).toBe(true);
  });
});
