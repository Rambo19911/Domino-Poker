import { createNewGame, makeBid, type GameState } from "@domino-poker/core";
import { legalMoves, mulberry32, tileIndex, type Move, type PlayerView } from "@domino-poker/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildPlayerView, decideAdvice, decideBid, decideHint, decideMove } from "../../lib/bot/botBridge";

type Asked = { readonly id: number; readonly kind: string; readonly view: PlayerView } & Record<string, unknown>;
const asked: Asked[] = [];

/** Answers with the first move the rules allow. */
class FirstMove {
  onmessage: ((event: { readonly data: { readonly id: number; readonly move: Move } }) => void) | null = null;
  postMessage(request: Asked): void {
    asked.push(request);
    this.onmessage?.({ data: { id: request.id, move: legalMoves(request.view.hand, request.view.trick)[0]! } });
  }
}

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal("Worker", FirstMove);
});
afterEach(() => vi.unstubAllGlobals());

function playing(): GameState {
  let game = createNewGame({ numberOfRounds: 1, rng: mulberry32(4) });
  while (game.phase === "bidding") game = makeBid(game, 1);
  return game;
}

describe("what The Sage is told", () => {
  const game = playing();
  const seat = game.currentPlayerIndex;

  it("knows the table as the player sees it, with the tiles that lie face up", async () => {
    const tile = { side1: 0, side2: 6 };
    await decideHint(game, seat, [{ seat: 2, tile }]);
    expect(asked[0]).toMatchObject({
      kind: "advice",
      view: buildPlayerView(game, seat),
      revealed: [{ seat: 2, tile: tileIndex(0, 6) }]
    });
  });

  it("thinks the same in a game with other people", async () => {
    await decideHint(game, seat, []);
    await decideAdvice(buildPlayerView(game, seat), []);
    const [alone, together] = asked.map(({ id: _id, ...request }) => request);
    expect(together).toEqual(alone);
  });

  it("is asked in a way of its own: a bot is told its level, and the same for a bid as for a tile", async () => {
    await decideMove(game, seat, "epic");
    // This worker knows no bids.
    await expect(decideBid(game, seat, "hard")).rejects.toThrow();
    const view = buildPlayerView(game, seat);
    expect(asked).toEqual([{ id: expect.any(Number), kind: "choice", view, level: "epic" }, { id: expect.any(Number), kind: "choice", view, level: "hard" }]);
  });
});
