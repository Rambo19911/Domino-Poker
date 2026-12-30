import { completeTrick, createNewGame, makeBid, playTile, type GameState } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { decideBid, decideMove, type BotMove } from "../../lib/bot/botBridge";
import type { BotDifficulty } from "../../lib/bot/difficulty";
import { safetyMove } from "../../lib/bot/liveness";
import { BOSS_BEHAVIORS } from "../../lib/boss/bosses";

/** The page's own worker, in this very thread: what is sent is copied, as on its way to a real one. */
type Listener = ((event: { readonly data: unknown }) => void) | null;
const inside: { onmessage: Listener; postMessage: (data: unknown) => void } = { onmessage: null, postMessage: () => undefined };
class InThisThread {
  onmessage: Listener = null;
  postMessage(data: unknown): void {
    inside.postMessage = (answer) => this.onmessage?.({ data: structuredClone(answer) });
    inside.onmessage!({ data: structuredClone(data) });
  }
}

beforeAll(async () => {
  vi.stubGlobal("self", inside);
  vi.stubGlobal("Worker", InThisThread);
  await import("../../lib/bot/botWorker");
});
afterAll(() => vi.unstubAllGlobals());

/** A round against the three bosses at Medium, by seat and turn by turn: written down before the bots left the worker for a package. */
const BIDS = [2, 1, 1, 3];
const PLAYS = "333 36 23 03  464 44 04 24  353 11 00 34  01 66 16 12  14 13 26 56  15 05 02 45  222 06 25 55".split(/ +/u);

const written = ({ tile, declaredNumber }: Pick<BotMove, "tile"> & Partial<BotMove>): string => `${tile.side1}${tile.side2}${declaredNumber ?? ""}`;
const dealt = (): GameState => createNewGame({ numberOfRounds: 1, rng: mulberry32(1) });
const played = (game: GameState, { tile, declaredNumber }: BotMove): GameState => {
  const { state } = playTile(game, tile, declaredNumber);
  return state.currentTrick.length === 4 ? completeTrick(state) : state;
};

/** The same round after so many of its tiles. */
function after(tiles: number): GameState {
  let game = dealt();
  while (game.phase === "bidding") game = makeBid(game, BIDS[game.currentPlayerIndex]!);
  for (const [side1, side2, declared] of PLAYS.slice(0, tiles).map((play) => [...play].map(Number))) {
    game = played(game, { tile: { side1: side1!, side2: side2! }, declaredNumber: declared });
  }
  return game;
}

describe("the bots of the page, through its worker", () => {
  it("play a round of the three bosses, tile by tile, as they always have", async () => {
    let game = dealt();
    while (game.phase === "bidding") {
      const seat = game.currentPlayerIndex;
      game = makeBid(game, seat === 0 ? BIDS[0]! : await decideBid(game, seat, "medium"));
    }
    while (game.phase === "playing") {
      const seat = game.currentPlayerIndex;
      game = played(game, seat === 0 ? safetyMove(game.players[0]!, game)! : await decideMove(game, seat, "medium", BOSS_BEHAVIORS[seat as 1 | 2 | 3]));
    }
    expect(game.players.map(({ bid }) => bid)).toEqual(BIDS);
    expect(game.completedTricks.flat().map(written)).toEqual(PLAYS);
  }, 60_000);

  it("think as their level does", async () => {
    const game = after(14);
    expect(written(await decideMove(game, 3, "medium"))).toBe("15");
    expect(written(await decideMove(game, 3, "hard"))).toBe("14");
  });

  it("say when they cannot choose, and what they were asked for in vain", async () => {
    await expect(decideBid(dealt(), 1, "unheard of" as BotDifficulty)).rejects.toThrow("TypeError");
    await expect(decideMove(dealt(), 1, "medium")).rejects.toThrow("invalid move response");
    await expect(decideBid(after(14), 3, "medium")).rejects.toThrow("invalid bid response");
  });
});
