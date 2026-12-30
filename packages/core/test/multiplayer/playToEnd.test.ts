import { getEventListeners } from "node:events";
import { setImmediate } from "node:timers";

import { afterEach, describe, expect, it, vi } from "vitest";

import { SEATS } from "../../src/classic";
import { autoChooser, playToEnd, type Chooser, type Choosers, type MultiplayerGameState } from "../../src/multiplayer";

/**
 * A game that nobody sits at. That it is the game a room would play with the same bots is proven where the rooms are:
 * `apps/server/test/rooms/playToEnd.test.ts`.
 */

const DEALERS = [2, 3, 0, 1, 2, 3, 0];
const GAME = { gameId: "day", seed: "monday", dealers: DEALERS };
const FOUR_BOTS: Choosers = [autoChooser, autoChooser, autoChooser, autoChooser];

const pointsOf = ({ coreState }: MultiplayerGameState): readonly number[] => coreState.players.map(({ totalScore }) => totalScore);

/** `tell` hears of every question before it is answered. */
function heard(chooser: Chooser, tell: (kind: "bid" | "move", state: MultiplayerGameState, playerId: string) => void): Chooser {
  return {
    bid: (state, playerId) => (tell("bid", state, playerId), chooser.bid(state, playerId)),
    move: (state, playerId) => (tell("move", state, playerId), chooser.move(state, playerId))
  };
}

/** The same chooser in each seat. */
const inEachSeat = (chooser: Chooser): Choosers => [chooser, chooser, chooser, chooser];

const soon = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe("a whole game by itself", () => {
  it("gives the same points for the same seed, and others for another", async () => {
    const first = await playToEnd(GAME, FOUR_BOTS);
    expect(first.coreState).toMatchObject({ phase: "gameEnd", currentRound: 7 });
    expect(await playToEnd(GAME, FOUR_BOTS)).toStrictEqual(first);

    const other = await playToEnd({ ...GAME, seed: "tuesday" }, FOUR_BOTS);
    expect(pointsOf(other)).not.toEqual(pointsOf(first));
  });

  it("asks each seat's own chooser, when its turn runs, for a bid in every round and for each of its tiles", async () => {
    const asked = SEATS.map(() => ({ bid: 0, move: 0 }));
    let turns = 0;
    const [first, second, third, fourth] = SEATS.map((seat) =>
      heard(autoChooser, (kind, { currentTurn, players }, playerId) => {
        turns += 1;
        expect(currentTurn).toMatchObject({ turnId: `turn-${turns}`, playerId });
        expect(players[seat]!.playerId).toBe(playerId);
        asked[seat]![kind] += 1;
      })
    );
    await playToEnd(GAME, [first!, second!, third!, fourth!]);
    expect(asked).toEqual(SEATS.map(() => ({ bid: 7, move: 49 })));
  });

  it("is the same game when a chooser answers later", async () => {
    const slow: Chooser = {
      bid: (state, playerId) => soon().then(() => autoChooser.bid(state, playerId)),
      move: (state, playerId) => soon().then(() => autoChooser.move(state, playerId))
    };
    const game = { ...GAME, numberOfRounds: 2, dealers: [2, 3] };
    const end = await playToEnd(game, [autoChooser, slow, autoChooser, slow]);
    expect(end.coreState.phase).toBe("gameEnd");
    expect(end).toStrictEqual(await playToEnd(game, FOUR_BOTS));
  });
});

describe("a game that cannot go on stops with an error", () => {
  const tileOfAnother = ({ coreState }: MultiplayerGameState, playerId: string) => ({ tile: coreState.players.find(({ id }) => id !== playerId)!.hand[0]! });

  it.each<{ readonly why: string; readonly wrong: Partial<Chooser>; readonly says: string }>([
    { why: "a bid there is not", wrong: { bid: () => 8 }, says: "SUBMIT_BID was refused: Bid must be an integer from 0 to 7. Received 8." },
    { why: "a tile of another", wrong: { move: tileOfAnother }, says: "SUBMIT_MOVE was refused: Move was rejected by core rules." },
    { why: "a number that is not on the tile", wrong: { move: (state, id) => ({ ...autoChooser.move(state, id), declaredNumber: 9 }) }, says: "SUBMIT_MOVE was refused:" },
    { why: "a chooser that fails", wrong: { move: () => Promise.reject(new Error("out of memory")) }, says: "out of memory" },
    { why: "a chooser that throws", wrong: { bid: () => { throw new Error("no such level"); } }, says: "no such level" }
  ])("$why, and nobody is asked after it", async ({ wrong, says }) => {
    let last: unknown;
    const watched = (chooser: Chooser): Chooser => heard(chooser, () => (last = chooser));
    const bad: Chooser = { ...autoChooser, ...wrong };
    await expect(playToEnd(GAME, [watched(autoChooser), watched(bad), watched(autoChooser), watched(autoChooser)])).rejects.toThrow(says);
    expect(last).toBe(bad);
  });

  it("a setup that is refused, before anybody is asked", async () => {
    await expect(playToEnd({ ...GAME, dealers: [4] }, inEachSeat(neverAsked))).rejects.toThrow("CREATE_GAME was refused: dealers must name one for each");
  });
});

describe("a game that is broken off", () => {
  const REASON = new Error("the server stops");
  afterEach(() => vi.unstubAllGlobals());

  it("does not begin when that was before it", async () => {
    await expect(playToEnd(GAME, inEachSeat(neverAsked), AbortSignal.abort(REASON))).rejects.toBe(REASON);
  });

  it("does not wait for the answer it has asked for, and asks for no other when that comes after all", async () => {
    const stop = new AbortController();
    let answer = (_bid: number): void => undefined;
    let questions = 0;
    const thinking = heard({ ...autoChooser, bid: () => new Promise<number>((resolve) => (answer = resolve)) }, () => (questions += 1));
    const game = playToEnd(GAME, inEachSeat(thinking), stop.signal);
    await expect.poll(() => questions).toBe(1);

    stop.abort(REASON);
    await expect(game).rejects.toBe(REASON);
    answer(3);
    await soon();
    await soon();
    expect(questions).toBe(1);
  });

  it.each(["Node", "a browser"])("hears of it between two answers of bots that never wait, in %s", async (where) => {
    if (where === "a browser") vi.stubGlobal("setImmediate", undefined);
    const stop = new AbortController();
    let questions = 0;
    const busy = heard(autoChooser, () => {
      questions += 1;
      // As a message of another process that is there already: it is heard only when nothing runs here.
      if (questions === 10) setImmediate(() => stop.abort(REASON));
    });
    await expect(playToEnd(GAME, inEachSeat(busy), stop.signal)).rejects.toBe(REASON);
    expect(questions).toBe(10);
  });

  it("is the usual game if it never happens, and leaves nothing behind on the signal", async () => {
    const { signal } = new AbortController();
    expect(await playToEnd(GAME, FOUR_BOTS, signal)).toStrictEqual(await playToEnd(GAME, FOUR_BOTS));
    await expect(playToEnd({ ...GAME, dealers: [] }, FOUR_BOTS, signal)).rejects.toThrow("CREATE_GAME was refused");
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });
});

const neverAsked: Chooser = {
  bid: () => { throw new Error("asked for a bid"); },
  move: () => { throw new Error("asked for a move"); }
};
