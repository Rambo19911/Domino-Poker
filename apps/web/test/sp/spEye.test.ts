import { completeTrick, createNewGame, getFullSet, makeBid, mayOpen, playTile, startNextRound, tileKey, type GameState } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { mulberry32 } from "@domino-poker/engine";
import { describe, expect, it, vi } from "vitest";

import { safetyMove } from "../../lib/bot/liveness";
import { openEye, spEye, startSpTable, stepSpTable, tilesInView, type EyePress, type SpPowers, type SpTable } from "../../lib/sp/spTable";

/** Crystal Eye in a game against the computer: the rule is the core's, and the game beside it is played as ever. */

const SEEDS = [1, 2, 3, 4, 5, 6];
const BOTS = [1, 2, 3] as const;
const BACKS = [0, 1, 2, 3, 4, 5, 6];
const BOTH: SpPowers = { lightning: true, eye: true };
const EYE: SpPowers = { lightning: false, eye: true };
const LIGHTNING: SpPowers = { lightning: true, eye: false };
const NONE: SpPowers = { lightning: false, eye: false };

const start = (seed: number, powers: SpPowers, numberOfRounds = 3): SpTable => startSpTable({ numberOfRounds, playerName: "Marta", rng: mulberry32(seed) }, powers);

/** Every moment of a whole game in which each player plays the first tile allowed. `press`: what the player does with the Eye at each of them. */
function* played(table: SpTable, press: (now: SpTable) => EyePress | null = () => null): Generator<SpTable> {
  let now = table;
  for (;;) {
    yield now;
    const pressed = press(now);
    if (pressed !== null && openEye(now, pressed) !== now) yield (now = openEye(now, pressed));
    if (now.game.phase === "gameEnd") return;
    now = stepSpTable(now, next(now.game));
  }
}

function next(game: GameState): GameState {
  if (game.phase === "bidding") return makeBid(game, 2);
  if (game.phase === "roundEnd") return startNextRound(game, game.currentRound % 2 === 0 ? getFullSet() : [...getFullSet()].reverse());
  if (game.currentTrick.length === 4) return completeTrick(game);
  const move = safetyMove(game.players[game.currentPlayerIndex]!, game)!;
  return playTile(game, move.tile, move.declaredNumber).state;
}

/** Opens the third back of the bot on the left as soon as it may. */
const atOnce = (): EyePress => ({ seat: 1, back: 2 });
/** Waits for the third trick of each round, and then for the own turn. */
const later = ({ game }: SpTable): EyePress | null => (game.completedTricks.length >= 2 ? { seat: 3, back: 0 } : null);

const names = (tiles: readonly { readonly seat: number; readonly tile: Parameters<typeof tileKey>[0] }[] = []): string[] => tiles.map(({ seat, tile }) => `${seat} ${tileKey(tile)}`);
const handOf = ({ game }: SpTable, seat: number): string[] => game.players[seat]!.hand.map(tileKey);
const everyPress = BOTS.flatMap((seat) => BACKS.map((back) => ({ seat, back })));
const taken = (table: SpTable): EyePress[] => everyPress.filter((press) => openEye(table, press) !== table);

describe("Crystal Eye against the computer", () => {
  it("leaves the deal and Lightning's charge as they are, for the same seed", () => {
    for (const seed of SEEDS) {
      expect(start(seed, EYE).game).toEqual(start(seed, NONE).game);
      const [both, lightning] = [start(seed, BOTH), start(seed, LIGHTNING)];
      expect(both.eye).toBeDefined();
      expect({ ...both, eye: undefined }).toEqual(lightning);
    }
  });

  it("is not in the game of who has none: nothing to see, nothing to press, and nothing asked of the chance that deals", () => {
    for (const powers of [NONE, LIGHTNING]) {
      for (const now of played(start(4, powers))) {
        expect(now.eye).toBeUndefined();
        expect(spEye(now)).toEqual({});
        expect(taken(now)).toEqual([]);
        expect(tilesInView(now)).toEqual(now.lightning?.revealed ?? []);
      }
    }
    const asked = (begin: (rng: () => number) => unknown): number => {
      const rng = vi.fn(mulberry32(3));
      begin(rng);
      return rng.mock.calls.length;
    };
    const beyondTheDeal = (powers: SpPowers): number => asked((rng) => startSpTable({ rng }, powers)) - asked((rng) => createNewGame({ rng }));
    expect([NONE, LIGHTNING, EYE, BOTH].map(beyondTheDeal)).toEqual([0, 2, 2, 4]);
  });

  it("changes nothing of the game by a press: every tile, strike and point is the same", () => {
    /** All but what the round tells of the Eye. */
    const gameOf = ({ game, lightning, hasJustStruck, playedRounds }: SpTable) => ({ game, lightning, hasJustStruck, playedRounds: playedRounds.map(({ eyeTiles: _eyeTiles, ...round }) => round) });
    for (const seed of SEEDS) {
      const plain = [...played(start(seed, LIGHTNING))].map(gameOf);
      for (const press of [atOnce, later]) {
        const moments = [...played(start(seed, BOTH), press)];
        moments.slice(1).forEach((after, nth) => {
          const before = moments[nth]!;
          if (after.game === before.game) expect({ ...after, eye: before.eye, seenByEye: before.seenByEye }).toEqual(before);
        });
        const withoutPresses = moments.filter((now, nth) => nth === 0 || now.game !== moments[nth - 1]!.game);
        expect(moments.length - withoutPresses.length).toBe(3);
        expect(withoutPresses.map(gameOf)).toEqual(plain);
      }
    }
  });

  it("opens one tile a round, in the player's own turn alone, and says so by `ownEye` at every moment", () => {
    for (const seed of SEEDS) {
      const used = new Set<number>();
      const ready = { bidding: 0, playing: 0 };
      let last: SpTable | null = null;
      for (const now of played(start(seed, BOTH), later)) {
        if (last !== null && last.game === now.game) used.add(now.game.currentRound);
        last = now;
        const { phase, currentPlayerIndex, currentTrick, currentRound } = now.game;
        const isRunning = phase === "bidding" || phase === "playing";
        const isTurn = isRunning && currentPlayerIndex === 0 && currentTrick.length < 4;
        const expected = isRunning && used.has(currentRound) ? "spent" : isTurn ? "ready" : "waiting";
        expect(spEye(now).ownEye).toBe(expected);
        expect(taken(now).length > 0).toBe(expected === "ready");
        if (expected === "ready" && isRunning) ready[phase] += 1;
      }
      expect([...used]).toEqual([1, 2, 3]);
      expect([ready.bidding, ready.playing > 3]).toEqual([3, true]);
    }
  });

  it("is the player's alone: no bot could open a tile at any moment", () => {
    for (const { game, lightning, eye } of played(start(2, BOTH), later)) {
      expect(BOTS.filter((bot) => mayOpen({ coreState: game, lightning, eye }, bot))).toEqual([]);
    }
  });

  it("gives each back another tile of that bot, and has as many backs as the page draws", () => {
    let withOpen = 0;
    for (const seed of SEEDS) {
      for (const now of played(start(seed, BOTH), later)) {
        if (spEye(now).ownEye !== "ready") continue;
        const open = names(now.lightning!.revealed);
        withOpen += open.length;
        for (const seat of BOTS) {
          const found = BACKS.flatMap((back) => names(spEye(openEye(now, { seat, back })).eyeTiles));
          expect(found.sort()).toEqual(handOf(now, seat).map((tile) => `${seat} ${tile}`).filter((tile) => !open.includes(tile)).sort());
        }
      }
    }
    expect(withOpen).toBeGreaterThan(0);
    // The number of a back says nothing of the tile's place in the hand.
    const places = SEEDS.map((seed) => {
      const now = [...played(start(seed, EYE))].find((one) => spEye(one).ownEye === "ready")!;
      return handOf(now, 2).indexOf(tileKey(spEye(openEye(now, { seat: 2, back: 0 })).eyeTiles![0]!.tile));
    });
    expect(new Set(places).size).toBeGreaterThan(2);
  });

  it("refuses the player's own hand, and a back that is not there", () => {
    const now = [...played(start(1, EYE))].find((one) => spEye(one).ownEye === "ready")!;
    for (const press of [{ seat: 0 as Seat, back: 0 }, { seat: 1 as Seat, back: 7 }, { seat: 1 as Seat, back: -1 }]) expect(openEye(now, press)).toBe(now);
  });

  it("shows the opened tile until it is played, turned up by Lightning or the round is over, and counts it at its seat", () => {
    let turnedUp = 0;
    for (const seed of [...SEEDS, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
      let opened: { readonly round: number; readonly name: string } | null = null;
      let last: SpTable | null = null;
      for (const now of played(start(seed, BOTH), atOnce)) {
        const { eyeTiles, eyed, ownEyed } = spEye(now);
        expect(ownEyed).toBeUndefined();
        if (last !== null && last.game === now.game) opened = { round: now.game.currentRound, name: names(eyeTiles)[0]! };
        last = now;
        const isHeld = opened !== null && opened.round === now.game.currentRound && handOf(now, 1).includes(opened.name.slice(2));
        const isStruck = isHeld && names(now.lightning!.revealed).includes(opened!.name);
        if (isStruck) turnedUp += 1;
        expect(names(eyeTiles)).toEqual(isHeld && !isStruck ? [opened!.name] : []);
        expect(eyed).toEqual(isHeld && !isStruck ? [0, 1, 0, 0] : undefined);
      }
    }
    expect(turnedUp).toBeGreaterThan(0);
  });
});

describe("a round that is over", () => {
  it("tells which tile was opened in it, and when: before the bid, or after how many tiles", () => {
    for (const seed of SEEDS) {
      for (const press of [atOnce, later]) {
        const expected: unknown[] = [];
        let last: SpTable | null = null;
        for (const now of played(start(seed, BOTH), press)) {
          if (last !== null && last.game === now.game) {
            const { phase, completedTricks, currentTrick } = now.game;
            const [opened] = spEye(now).eyeTiles!;
            expected.push([{ ...opened!, after: phase === "bidding" ? null : completedTricks.length * 4 + currentTrick.length }]);
          }
          last = now;
        }
        expect(expected).toHaveLength(3);
        expect(last!.playedRounds.map(({ eyeTiles }) => eyeTiles)).toEqual(expected);
      }
    }
  });

  it("holds not a word of the Eye where it was not used, whoever has it", () => {
    for (const powers of [BOTH, EYE, LIGHTNING, NONE]) {
      const { playedRounds } = [...played(start(3, powers))].at(-1)!;
      expect(playedRounds.map((round) => Object.keys(round))).toEqual([1, 2, 3].map(() => ["round", "ownBid", "plays"]));
    }
    // In one round of three only.
    const once = [...played(start(3, EYE), (now) => (now.game.currentRound === 2 ? atOnce() : null))].at(-1)!;
    expect(once.playedRounds.map((round) => "eyeTiles" in round)).toEqual([false, true, false]);
  });
});

describe("what the player has seen", () => {
  it("is what Lightning turned up and what they opened, each once, from that moment on", () => {
    let together = 0;
    for (const seed of SEEDS) {
      for (const now of played(start(seed, BOTH), later)) {
        const seen = names(tilesInView(now));
        expect(new Set(seen).size).toBe(seen.length);
        expect(seen.sort()).toEqual([...names(now.lightning!.revealed), ...names(spEye(now).eyeTiles)].sort());
        if (now.lightning!.revealed.length > 0 && spEye(now).eyeTiles !== undefined) together += 1;
      }
    }
    expect(together).toBeGreaterThan(0);
  });
});
