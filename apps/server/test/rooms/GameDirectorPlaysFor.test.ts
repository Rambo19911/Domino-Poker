import { describe, expect, it } from "vitest";
import { autoBid } from "@domino-poker/core/multiplayer";

import { GameDirector, type StepResult } from "../../src/rooms/GameDirector.js";
import { RoomEngine } from "../../src/rooms/RoomEngine.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";

const gameId = "g";

function allHumanGame(seed = "seed-1"): RoomEngine {
  const engine = new RoomEngine({ clock: () => 1_000, scheduler: noopTurnTimerScheduler });
  expect(
    engine.dispatch({ type: "CREATE_GAME", gameId, requestId: "create", seed, humanSeatIndices: [0, 1, 2, 3], numberOfRounds: 1 })
      .accepted
  ).toBe(true);
  return engine;
}

function statuses(director: GameDirector, steps: number): StepResult["status"][] {
  return Array.from({ length: steps }, () => director.step().status);
}

describe("GameDirector: seats it is told to play for", () => {
  it("waits for every human seat when it is told nothing, as before", () => {
    const engine = allHumanGame();
    const director = new GameDirector({ engine, gameId });

    expect(statuses(director, 3)).toEqual(["awaiting-human", "awaiting-human", "awaiting-human"]);
    expect(engine.getGameState().coreState.players.every((player) => player.bid < 0)).toBe(true);
  });

  it("opens the turn of a seat it plays for as a bot's turn, then makes the bot's bid", () => {
    const engine = allHumanGame();
    const director = new GameDirector({ engine, gameId, playsFor: () => true });

    expect(director.step().status).toBe("bot-turn-started");
    const state = engine.getGameState();
    const actor = state.currentTurn!.playerId;
    const expected = autoBid(state, actor)!.bid;

    const acted = director.step();

    expect(acted.status).toBe("bot-acted");
    expect(acted.events.map((entry) => entry.event)).toMatchObject([
      { type: "BID_ACCEPTED", playerId: actor, bid: expected }
    ]);
  });

  it("plays a whole game of human seats to the end when it plays for all of them", () => {
    const engine = allHumanGame();
    const director = new GameDirector({ engine, gameId, playsFor: () => true });

    const result = director.advance();

    expect(result.awaitingHuman).toBe(false);
    expect(engine.getGameState().coreState.phase).toBe("gameEnd");
    expect(engine.getGameState().players.every((player) => player.status !== "bot")).toBe(true);
  });

  it("plays human seats exactly as it plays bot seats", () => {
    const humans = allHumanGame("seed-9");
    new GameDirector({ engine: humans, gameId, playsFor: () => true }).advance();

    const bots = new RoomEngine({ clock: () => 1_000, scheduler: noopTurnTimerScheduler });
    bots.dispatch({ type: "CREATE_GAME", gameId, requestId: "create", seed: "seed-9", humanSeatIndices: [], numberOfRounds: 1 });
    new GameDirector({ engine: bots, gameId }).advance();

    const scores = (engine: RoomEngine) =>
      engine.getGameState().coreState.players.map(({ bid, tricksWon, totalScore }) => ({ bid, tricksWon, totalScore }));
    expect(scores(humans)).toEqual(scores(bots));
  });

  it("asks again at every step, so a seat can be taken back and given up", () => {
    const engine = allHumanGame();
    let playing = new Set<string>();
    const director = new GameDirector({ engine, gameId, playsFor: (playerId) => playing.has(playerId) });

    expect(director.step().status).toBe("awaiting-human");
    const actor = engine.getGameState().currentTurn!.playerId;
    expect(director.step().status).toBe("awaiting-human");

    playing = new Set([actor]);
    expect(director.step().status).toBe("bot-acted");

    const next = director.step();
    expect(next.status).toBe("awaiting-human");
    expect(engine.getGameState().currentTurn!.playerId).not.toBe(actor);
  });
});
