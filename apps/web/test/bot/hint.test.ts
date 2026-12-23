import { createNewGame, makeBid, type GameState } from "@domino-poker/core";
import { legalMoves, mulberry32, tileIndex, type Move, type PlayerView } from "@domino-poker/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bossBehaviors } from "../../lib/boss/bosses";
import { buildPlayerView, decideAdvice, decideHint, decideMove } from "../../lib/bot/botBridge";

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

  it("knows which bosses hunt the player, and the tiles that lie face up", async () => {
    const tile = { side1: 0, side2: 6 };
    await decideHint(game, seat, [{ seat: 2, tile }], bossBehaviors({ kind: "weekly" }));
    expect(asked[0]).toMatchObject({
      kind: "advice",
      view: buildPlayerView(game, seat),
      behaviors: [undefined, undefined, { objective: "denyHuman", targetSeat: 0 }, { objective: "aggressiveVsHuman", targetSeat: 0 }],
      revealed: [{ seat: 2, tile: tileIndex(0, 6) }]
    });
  });

  it("thinks as long in a game with other people, where nobody is known to hunt", async () => {
    await decideHint(game, seat, []);
    await decideAdvice(buildPlayerView(game, seat), []);
    const [alone, together] = asked.map(({ id: _id, ...request }) => request);
    expect(together).toEqual(alone);
    expect(together).toMatchObject({ behaviors: [] });
  });

  it("is asked in a way of its own: a bot's move is asked for as ever", async () => {
    await decideMove(game, seat, "epic");
    expect(asked[0]).toEqual({ id: expect.any(Number), kind: "move", view: buildPlayerView(game, seat), moveIterations: 50_000, seed: expect.any(Number) });
  });
});
