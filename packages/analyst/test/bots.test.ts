import { setImmediate } from "node:timers/promises";

import { autoChooser, playToEnd, type Chooser, type Choosers, type GameToPlay, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { botChooser, decideAsBot } from "../src/bots.ts";
import type { BotDifficulty } from "../src/difficulty.ts";
import { buildPlayerView, fromBotMove } from "../src/playerView.ts";
import { written } from "./obviousMistakes.ts";

/**
 * Medium, Hard, Epic and the bot of the rooms, by seat: written down from the page's worker as it was when the bots lived
 * there, and as it answers in Node (see the head of `bots.ts`). With another level in its place each of the three would bid
 * or play something else here.
 */
const GAME: GameToPlay = { gameId: "round", seed: "bots-9", numberOfRounds: 1 };
const AS_ON_THE_PAGE = {
  bids: [6, 2, 1, 0],
  plays: ["33 15 23 03", "14 11 00 34", "01 35 16 13", "666 06 26 36", "222 02 25 44", "555 12 05 45", "242 04 46 56"]
};
/** All three search through the round, which takes some seconds. */
const LONG = 240_000;

async function roundOf(bot: (level: BotDifficulty) => Chooser): Promise<typeof AS_ON_THE_PAGE> {
  const { coreState } = await playToEnd(GAME, [bot("medium"), bot("hard"), bot("epic"), autoChooser]);
  return {
    bids: coreState.players.map(({ bid }) => bid),
    plays: coreState.completedTricks.map((trick) => trick.map((play) => written(play)).join(" "))
  };
}

describe("a bot of the page, without the page", () => {
  it("bids and plays as it did there", async () => {
    const choice = ({ coreState }: MultiplayerGameState, playerId: string, level: BotDifficulty) =>
      decideAsBot(buildPlayerView(coreState, coreState.players.findIndex(({ id }) => id === playerId)), level);
    const asked = (level: BotDifficulty): Chooser => ({
      bid: (state, playerId) => choice(state, playerId, level).bid!,
      move: (state, playerId) => fromBotMove(choice(state, playerId, level).move!)
    });
    expect(await roundOf(asked)).toEqual(AS_ON_THE_PAGE);
  }, LONG);

  it("does the same in a seat of a game, with a pause after every 64 rounds it plays out for a tile", async () => {
    const pauses = { medium: 0, hard: 0, epic: 0 };
    expect(await roundOf((level) => botChooser(level, () => (pauses[level] += 1)))).toEqual(AS_ON_THE_PAGE);
    // 8,000, 30,000 and 50,000 for each of the seven tiles, up to a whole block.
    expect(pauses).toEqual({ medium: 7 * 125, hard: 7 * 469, epic: 7 * 782 });
  }, LONG);

  it("goes by its own tiles and the table alone", async () => {
    const medium = botChooser("medium");
    const othersEmpty = (state: MultiplayerGameState, playerId: string): MultiplayerGameState => ({
      ...state,
      coreState: { ...state.coreState, players: state.coreState.players.map((player) => (player.id === playerId ? player : { ...player, hand: [] })) }
    });
    const askedTwice: Chooser = {
      async bid(state, playerId) {
        const bid = await medium.bid(state, playerId);
        expect(await medium.bid(othersEmpty(state, playerId), playerId)).toBe(bid);
        return bid;
      },
      async move(state, playerId) {
        const move = await medium.move(state, playerId);
        expect(await medium.move(othersEmpty(state, playerId), playerId)).toEqual(move);
        return move;
      }
    };
    expect((await playToEnd(GAME, [askedTwice, autoChooser, autoChooser, autoChooser])).coreState.phase).toBe("gameEnd");
  });

  it("stops in the middle of a tile when its pause fails", async () => {
    const stop = new AbortController();
    const reason = new Error("the server stops");
    let pauses = 0;
    const epic = botChooser("epic", () => {
      pauses += 1;
      // As a message of another process: it is heard only while nothing runs here.
      if (pauses === 10) globalThis.setImmediate(() => stop.abort(reason));
      return setImmediate(undefined, { signal: stop.signal });
    });
    let search: Promise<unknown> | undefined;
    const watched: Chooser = { ...epic, move: (state, playerId) => (search = Promise.resolve(epic.move(state, playerId))) as ReturnType<Chooser["move"]> };
    const four: Choosers = [autoChooser, watched, autoChooser, autoChooser];
    await expect(playToEnd(GAME, four, stop.signal)).rejects.toBe(reason);
    await expect(search).rejects.toMatchObject({ name: "AbortError", cause: reason });
    expect(pauses).toBe(10);
  });
});
