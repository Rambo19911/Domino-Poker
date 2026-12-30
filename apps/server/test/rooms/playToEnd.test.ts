import { autoChooser, playToEnd, type Chooser, type GameToPlay, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { GameDirector } from "../../src/rooms/GameDirector.js";
import { RoomEngine } from "../../src/rooms/RoomEngine.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";

/** A game that `playToEnd` plays by itself is the game a room plays with the same bots. */

const TEN_SEEDS = Array.from({ length: 10 }, (_unused, index) => `alone-${index}`);
const EVERY_SEAT = [0, 1, 2, 3] as const;
const NEVER = new AbortController().signal;

interface Played {
  /** The table as whoever acts found it, turn by turn. */
  readonly turns: readonly MultiplayerGameState[];
  readonly end: MultiplayerGameState;
}

/** A room whose clock stands still. Its bots play the seats of people too. */
function inARoom(game: GameToPlay): Played {
  const engine = new RoomEngine({ clock: () => 0, scheduler: noopTurnTimerScheduler });
  expect(engine.dispatch({ ...game, type: "CREATE_GAME", requestId: "create" }).accepted).toBe(true);
  const director = new GameDirector({ engine, gameId: game.gameId, playsFor: () => true });
  const turns: MultiplayerGameState[] = [];
  for (let { status } = director.step(); status !== "game-over"; { status } = director.step()) {
    if (status === "bot-turn-started") turns.push(engine.getGameState());
  }
  return { turns, end: engine.getGameState() };
}

async function byItself(game: GameToPlay, signal?: AbortSignal): Promise<Played> {
  const turns: MultiplayerGameState[] = [];
  const bot: Chooser = {
    bid: (state, playerId) => (turns.push(state), autoChooser.bid(state, playerId)),
    move: (state, playerId) => (turns.push(state), autoChooser.move(state, playerId))
  };
  return { end: await playToEnd(game, [bot, bot, bot, bot], signal), turns };
}

describe("a game by itself and the same game in a room", () => {
  it.each<{ readonly table: string; readonly options: Partial<GameToPlay>; readonly signal?: AbortSignal }>([
    { table: "four bots", options: { humanSeatIndices: [] } },
    { table: "a league's day: a person in seat 0, and the dealers named", options: { humanSeatIndices: [0], dealers: [2, 3, 0, 1, 2, 3, 0] } },
    { table: "one that may be broken off", options: { numberOfRounds: 1 }, signal: NEVER },
    { table: "four people with Lightning", options: { humanSeatIndices: EVERY_SEAT, lightning: { seed: "secret", seats: EVERY_SEAT } } }
  ])("are the same at every turn and at the end: $table", async ({ options, signal }) => {
    const points = new Set<string>();
    for (const seed of TEN_SEEDS) {
      const game = { gameId: "day", seed, ...options };
      const room = inARoom(game);
      expect(room.turns).toHaveLength((options.numberOfRounds ?? 7) * 32);
      expect(room.end.coreState.phase).toBe("gameEnd");
      expect(await byItself(game, signal)).toStrictEqual(room);
      points.add(room.end.coreState.players.map(({ totalScore }) => totalScore).join());
    }
    expect(points.size).toBeGreaterThan(5);
  });
});
