import { completeTrick, getFullSet, makeBid, playTile, startNextRound, tileKey, type GameState } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { describe, expect, it, vi } from "vitest";

import { safetyMove } from "../../lib/bot/liveness";
import { named, spLightning, startSpTable, stepSpTable, trickOnTable, type SpTable } from "../../lib/sp/spTable";

/** A game against the computer with Lightning beside it: the game is played as ever, and the rule is the core's. */

const start = (seed: number, owns: boolean, numberOfRounds = 2): SpTable => startSpTable({ numberOfRounds, playerName: "Marta", rng: mulberry32(seed) }, { lightning: owns, eye: false });

/** Every moment of a whole game in which each player plays the first tile allowed. */
function* played(table: SpTable): Generator<SpTable> {
  let now = table;
  const next = (game: GameState) => (now = stepSpTable(now, game));
  yield now;
  while (now.game.phase !== "gameEnd") {
    const { game } = now;
    if (game.phase === "bidding") yield next(makeBid(game, 2));
    else if (game.phase === "roundEnd") yield next(startNextRound(game, game.currentRound % 2 === 0 ? getFullSet() : [...getFullSet()].reverse()));
    else if (game.currentTrick.length === 4) yield next(completeTrick(game));
    else {
      const move = safetyMove(game.players[game.currentPlayerIndex]!, game)!;
      yield next(playTile(game, move.tile, move.declaredNumber).state);
    }
  }
}

describe("a game against the computer", () => {
  it("has the trick that is played on its table, and once the match is played the last one", () => {
    const moments = [...played(start(1, false))].map(({ game }) => game);
    const isPlayed = ({ currentRound, completedTricks }: GameState): boolean => currentRound === 2 && completedTricks.length === 7;
    const lastFull = moments.filter(({ currentTrick }) => currentTrick.length === 4).at(-1)!.currentTrick;
    expect(moments.filter(isPlayed).length).toBeGreaterThan(0);
    for (const game of moments) expect(trickOnTable(game)).toEqual(isPlayed(game) ? lastFull : game.currentTrick);
  });

  it("has one charge a game for the player who owns Lightning, always on a tile they hold", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const moments = [...played(start(seed, true))];
      const charges = moments.flatMap(({ game, lightning }) => {
        const charged = spLightning({ game, lightning }).charged;
        if (charged !== undefined) expect(game.players[0]!.hand.map(tileKey)).toContain(tileKey(charged));
        return charged === undefined ? [] : [`${game.currentRound} ${tileKey(charged)}`];
      });
      expect(new Set(charges).size).toBe(1);
    }
  });

  it("opens a tile of a bot as the charged one is played, until the bot plays it", () => {
    let opened = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const moments = [...played(start(seed, true))];
      moments.slice(1).forEach((after, nth) => {
        const [was, is] = [spLightning(moments[nth]!), spLightning(after)];
        const fresh = is.revealed.filter((one) => !was.revealed.some((before) => tileKey(before.tile) === tileKey(one.tile)));
        if (fresh.length > 0) {
          opened += 1;
          expect(tileKey(is.newest!.tile)).toBe(tileKey(was.charged!));
        }
        for (const { seat, tile } of is.revealed) {
          expect(seat).not.toBe(0);
          expect(after.game.players[seat]!.hand.map(tileKey)).toContain(tileKey(tile));
        }
      });
      expect(spLightning(moments.at(-1)!).revealed).toEqual([]);
    }
    expect(opened).toBeGreaterThan(3);
  });

  it("says that a tile was opened just now only until the next thing happens, and never of a charge that opened none", () => {
    let struck = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const moments = [...played(start(seed, true))];
      moments.slice(1).forEach((after, nth) => {
        const isOpened = spLightning(after).revealed.some((one) => !spLightning(moments[nth]!).revealed.some(({ tile }) => tileKey(tile) === tileKey(one.tile)));
        expect(after.hasJustStruck).toBe(isOpened);
        if (isOpened) struck += 1;
      });
    }
    expect(struck).toBeGreaterThan(3);
    const table = [...played(start(1, true))].find((one) => one.game.currentPlayerIndex === 0 && one.game.phase === "playing" && one.lightning!.charges[0]?.tile !== undefined && one.game.currentTrick.length < 4)!;
    const { game, lightning } = table;
    const move = safetyMove(game.players[0]!, game)!;
    const others = game.players.flatMap(({ hand }, seat) => (seat === 0 ? [] : hand.map((tile) => ({ seat: seat as 1 | 2 | 3, tile }))));
    const next = playTile(game, move.tile, move.declaredNumber).state;
    const charges = [{ seat: 0, fromRound: 1, tile: move.tile }] as const;
    const after = (revealed: typeof others) => stepSpTable({ ...table, lightning: { ...lightning!, charges, revealed } }, next).hasJustStruck;
    expect([after([]), after(others)]).toEqual([true, false]);
  });

  it("knows the newest tile on the table, also when its trick has just been taken", () => {
    const moments = [...played(start(5, true))];
    let last: string | null = null;
    moments.slice(1).forEach(({ game, lightning }, nth) => {
      const was = moments[nth]!.game;
      const left = was.players.flatMap(({ hand }, seat) => hand.filter((one) => !game.players[seat]!.hand.includes(one)).map((one) => `${seat} ${tileKey(one)}`));
      last = game.currentRound !== was.currentRound ? null : (left[0] ?? last);
      const { newest } = spLightning({ game, lightning });
      expect(newest && `${newest.seat} ${tileKey(newest.tile)}`).toBe(last);
    });
  });

  it("is the very same game without Lightning, and has none of it for who does not own it", () => {
    const [with_, without] = [[...played(start(7, true))], [...played(start(7, false))]];
    expect(with_.map(({ game }) => game)).toEqual(without.map(({ game }) => game));
    expect(without.every((table) => table.lightning === undefined)).toBe(true);
    expect(spLightning(without[20]!)).toMatchObject({ revealed: [], charged: undefined });
  });

  it("charges by the same chance that deals the tiles, and asks nothing of it for who has no Lightning", () => {
    expect(start(9, true)).toEqual(start(9, true));
    const seeds = [1, 2, 3, 4].map((seed) => start(seed, true).lightning?.seed);
    expect(new Set(seeds).size).toBe(4);
    const [mine, others] = [vi.fn(mulberry32(3)), vi.fn(mulberry32(3))];
    startSpTable({ rng: mine }, { lightning: true, eye: false });
    startSpTable({ rng: others }, { lightning: false, eye: false });
    expect(mine.mock.calls.length).toBeGreaterThan(others.mock.calls.length);
  });

  it("is left as it is by a move the game refuses", () => {
    const table = start(1, true);
    expect(stepSpTable(table, table.game)).toBe(table);
  });
});

it("a name that comes is the player's, and changes nothing else of the game: a bot that is thinking stays the very same", () => {
  const { game } = start(1, false);
  const told = named(game, ["Zane"]);
  expect(told).toEqual({ ...game, players: [{ ...game.players[0], name: "Zane" }, ...game.players.slice(1)] });
  expect(told.players.slice(1).every((bot, at) => bot === game.players[at + 1])).toBe(true);
  expect(named(game, ["Zane", "A", "W", "R"]).players.map(({ name }) => name)).toEqual(["Zane", "A", "W", "R"]);
});
