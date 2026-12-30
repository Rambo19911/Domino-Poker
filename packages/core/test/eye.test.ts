import { describe, expect, it } from "vitest";

import {
  completeTrick,
  createNewGame,
  getFullSet,
  makeBid,
  mayOpen,
  openTile,
  playTile,
  tileKey,
  type DominoTile,
  type EyeAnswer,
  type EyeGame,
  type EyeState,
  type GameState
} from "../src";
import { SEATS, type Seat } from "../src/classic";
import { createSeededRng, type MultiplayerGameState } from "../src/multiplayer";
import { playDominoPoker } from "./lightning/games";

/** The rule of Crystal Eye by itself: a game and a pressed back in, a tile or a refusal out. */

/** Seats 0 and 1 are of one team, seat 2 of another, seat 3 plays without the Eye. */
const TEAMS: EyeState["teams"] = [0, 0, 1, null];

/** Seven tiles each, in the order of the set. Seat 0 bids first. */
const DEALT = createNewGame({ deck: getFullSet(), dealerIndex: 3 });

function table(coreState: GameState = DEALT, eye: Partial<EyeState> = {}): EyeGame {
  return { coreState, eye: { seed: "eye-secret", teams: TEAMS, opened: [], ...eye } };
}

const handOf = (game: GameState, seat: Seat): readonly DominoTile[] => game.players[seat]!.hand;

/** The key of the tile, or why there was none. */
const told = (answer: EyeAnswer): string => (answer.ok ? tileKey(answer.opened.tile) : answer.reason);

/** The tiles under all backs of `target`, back 0 first, each asked for as the first use of the round. */
function backs(state: EyeGame, seat: Seat, target: Seat): string[] {
  const tiles: string[] = [];
  for (let back = 0; back <= 7; back += 1) {
    const answer = openTile(state, seat, target, back);
    if (!answer.ok) return tiles;
    tiles.push(tileKey(answer.opened.tile));
  }
  throw new Error("more backs than a hand has tiles");
}

function used(state: EyeGame, seat: Seat, target: Seat, back: number): EyeGame {
  const answer = openTile(state, seat, target, back);
  if (!answer.ok) throw new Error(`seat ${seat} was refused: ${answer.reason}`);
  return { ...state, eye: answer.eye };
}

const withGame = (state: EyeGame, change: (game: GameState) => GameState): EyeGame => ({
  ...state,
  coreState: change(state.coreState)
});

const withHand = (game: GameState, seat: Seat, hand: readonly DominoTile[]): GameState => ({
  ...game,
  players: game.players.map((player, index) => (index === seat ? { ...player, hand } : player))
});

/** All four have bid; seat 3, the dealer, leads. */
const PLAYING = SEATS.reduce((game) => makeBid(game, 1), DEALT);

describe("when a player may use the Eye", () => {
  it("once in a round: the second time is refused, a mate still may, and the next round begins anew", () => {
    const once = used(table(), 0, 2, 3);
    expect(mayOpen(once, 0)).toBe(false);
    expect(told(openTile(once, 0, 2, 0))).toBe("used");
    expect(told(openTile(once, 0, 3, 0))).toBe("used");
    expect(mayOpen(withGame(once, (game) => makeBid(game, 1)), 1)).toBe(true);
    expect(mayOpen(withGame(once, (game) => ({ ...game, currentRound: 2 })), 0)).toBe(true);
  });

  it("before the own bid and in the own move, and not while another is to act", () => {
    expect(SEATS.map((seat) => mayOpen(table(), seat))).toEqual([true, false, false, false]);
    expect(told(openTile(table(), 1, 2, 0))).toBe("not_your_turn");
    const afterBid = table(makeBid(DEALT, 1));
    expect(SEATS.map((seat) => mayOpen(afterBid, seat))).toEqual([false, true, false, false]);
    expect(told(openTile(afterBid, 0, 2, 0))).toBe("not_your_turn");
    const led = table(playTile(PLAYING, { side1: 5, side2: 5 }).state);
    expect(SEATS.map((seat) => mayOpen(led, seat))).toEqual([true, false, false, false]);
  });

  it("not by the one who has just closed a trick that still lies there", () => {
    const plays = ["5-5", "0-5", "1-1", "3-5"].map((key) => getFullSet().find((tile) => tileKey(tile) === key)!);
    const lying = plays.reduce((game, tile) => playTile(game, tile).state, PLAYING);
    expect(lying.currentTrick).toHaveLength(4);
    expect(SEATS.map((seat) => mayOpen(table(lying), seat))).toEqual([false, false, false, false]);
    expect(told(openTile(table(lying), 2, 0, 0))).toBe("not_your_turn");
    const winner = completeTrick(lying).currentPlayerIndex as Seat;
    expect(mayOpen(table(completeTrick(lying)), winner)).toBe(true);
  });

  it("not when the round or the game has been played", () => {
    for (const phase of ["roundEnd", "gameEnd"] as const) {
      const over = table({ ...DEALT, phase });
      expect(mayOpen(over, 0)).toBe(false);
      expect(told(openTile(over, 0, 2, 0))).toBe("round_over");
    }
  });

  it("not without the Eye: a seat without it, and a game nobody has it in", () => {
    const seat3 = table({ ...DEALT, currentPlayerIndex: 3 });
    expect(mayOpen(seat3, 3)).toBe(false);
    expect(told(openTile(seat3, 3, 0, 0))).toBe("no_eye");
    expect(mayOpen({ coreState: DEALT }, 0)).toBe(false);
    expect(told(openTile({ coreState: DEALT }, 0, 2, 0))).toBe("no_eye");
  });
});

describe("the back that was pressed", () => {
  it("gives a tile of the seat it was pressed at, and is kept with who opened it", () => {
    const answer = openTile(table(), 0, 2, 4);
    if (!answer.ok) throw new Error(answer.reason);
    const { tile } = answer.opened;
    expect(handOf(DEALT, 2)).toContainEqual(tile);
    expect(answer.opened).toEqual({ round: 1, by: 0, target: 2, tile });
    expect(answer.eye).toEqual({ ...table().eye, opened: [answer.opened] });
  });

  it("has to be there: a number no back has, and the own hand, are refused", () => {
    for (const back of [-1, 7, 0.5, Number.NaN]) {
      expect(told(openTile(table(), 0, 2, back))).toBe("no_such_back");
    }
    expect(told(openTile(table(), 0, 0, 0))).toBe("no_such_back");
  });

  it("is never that of a tile already played", () => {
    const led = table(playTile(PLAYING, { side1: 5, side2: 5 }).state);
    const answers = [0, 1, 2, 3, 4, 5, 6].map((back) => told(openTile(led, 0, 3, back)));
    expect(answers).not.toContain("5-5");
    expect(answers.filter((answer) => answer === "no_such_back")).toHaveLength(1);
  });

  it("is not counted where Lightning or the own team has the tile open already", () => {
    const all = backs(table(), 0, 2);
    const struck = handOf(DEALT, 2).find((tile) => tileKey(tile) === all[1])!;
    const lightning = { seed: "s", charges: [], revealed: [{ seat: 2 as const, tile: struck }] };
    const mate = used(withGame(table(), (game) => ({ ...game, currentPlayerIndex: 1 })), 1, 2, 3);
    const state = { ...withGame(mate, () => DEALT), lightning };
    expect(backs(state, 0, 2)).toEqual(all.filter((_tile, back) => back !== 1 && back !== 3));
  });

  it("is counted and opened like any other where only strangers have the tile open", () => {
    const stranger = used(withGame(table(), (game) => ({ ...game, currentPlayerIndex: 2 })), 2, 3, 0);
    const state = withGame(stranger, () => DEALT);
    expect(backs(state, 0, 3)).toEqual(backs(table(), 0, 3));
    expect(tileKey(used(state, 0, 3, 0).eye!.opened[1]!.tile)).toBe(tileKey(stranger.eye!.opened[0]!.tile));
  });
});

describe("the secret order of the backs", () => {
  const order = (seed: string, game: GameState = DEALT, target: Seat = 2): string[] => backs(table(game, { seed }), 0, target);
  const seeds = Array.from({ length: 20 }, (_unused, index) => `seed-${index}`);

  it("is the same for everybody, and stays while tiles are played", () => {
    const turnOf1 = table({ ...DEALT, currentPlayerIndex: 1 });
    expect(backs(turnOf1, 1, 2)).toEqual(backs(table(), 0, 2));
    const before = order("s");
    const left = withHand(DEALT, 2, handOf(DEALT, 2).filter((tile) => tileKey(tile) !== before[2]));
    expect(order("s", left)).toEqual(before.filter((_tile, back) => back !== 2));
  });

  it("is another one in every round, for every seat and with every seed", () => {
    const swapped = withHand(withHand(DEALT, 1, handOf(DEALT, 2)), 2, handOf(DEALT, 1));
    const same = (other: (seed: string) => string[]) =>
      seeds.filter((seed) => order(seed).join() === other(seed).join());
    expect(same((seed) => order(seed, { ...DEALT, currentRound: 2 }))).toEqual([]);
    expect(same((seed) => order(seed, swapped, 1))).toEqual([]);
    expect(new Set(seeds.map((seed) => order(seed).join())).size).toBe(seeds.length);
  });

  it("says nothing of the place in the hand", () => {
    const reversed = withHand(DEALT, 2, [...handOf(DEALT, 2)].reverse());
    expect(seeds.map((seed) => order(seed, reversed))).toEqual(seeds.map((seed) => order(seed)));
  });

  it("puts any two tiles under the first two backs equally often", () => {
    const share = 120;
    const pairs = new Map<string, number>();
    for (let index = 0; index < 42 * share; index += 1) {
      const state = table(DEALT, { seed: `even-${index}` });
      const pair = `${told(openTile(state, 0, 2, 0))} ${told(openTile(state, 0, 2, 1))}`;
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    expect(pairs.size).toBe(42);
    expect(Math.min(...pairs.values())).toBeGreaterThan(share * 0.6);
    expect(Math.max(...pairs.values())).toBeLessThan(share * 1.4);
  });
});

/**
 * Whole games with Lightning, in which whoever may opens a back now and then.
 * What each team knows is written down here by hand, not taken from the state.
 */
describe("in random rounds", () => {
  const GAMES = Array.from({ length: 12 }, (_unused, index) => `eye-game-${index}`);
  const ALL_SEATS = [...SEATS];

  interface Moment {
    readonly state: EyeGame;
    /** The tiles each seat has been shown in this round, by itself or by a mate. */
    readonly seen: readonly ReadonlySet<string>[];
    readonly hasUsed: ReadonlySet<Seat>;
  }

  const isMate = (one: Seat, other: Seat): boolean => TEAMS[one] !== null && TEAMS[one] === TEAMS[other];

  function momentsOf(seed: string): Moment[] {
    const { states } = playDominoPoker({
      seed,
      numberOfRounds: 3,
      humanSeatIndices: ALL_SEATS,
      lightning: { seed: `${seed}:lightning`, seats: ALL_SEATS }
    });
    const rng = createSeededRng(`eye:${seed}`);
    const below = (count: number): number => Math.floor(rng() * count);
    let eye: EyeState = { seed: `${seed}:eye`, teams: TEAMS, opened: [] };
    let round = 0;
    let seen = SEATS.map(() => new Set<string>());
    let hasUsed = new Set<Seat>();
    const moments: Moment[] = [];
    const add = (state: MultiplayerGameState): void => {
      moments.push({ state: { ...state, eye }, seen: seen.map((keys) => new Set(keys)), hasUsed: new Set(hasUsed) });
    };
    for (const state of states) {
      if (state.coreState.currentRound !== round) {
        round = state.coreState.currentRound;
        seen = SEATS.map(() => new Set<string>());
        hasUsed = new Set();
      }
      add(state);
      const seat = state.coreState.currentPlayerIndex as Seat;
      const answer = openTile({ ...state, eye }, seat, below(4) as Seat, below(7));
      if (below(4) !== 0 || !answer.ok) continue;
      eye = answer.eye;
      hasUsed.add(seat);
      SEATS.filter((other) => isMate(other, seat)).forEach((mate) => seen[mate]!.add(tileKey(answer.opened.tile)));
      add(state);
    }
    return moments;
  }

  const MOMENTS = GAMES.flatMap(momentsOf);

  const hiddenFrom = ({ state, seen }: Moment, seat: Seat, target: Seat): string[] => {
    const struck = state.lightning!.revealed.map(({ tile }) => tileKey(tile));
    return target === seat
      ? []
      : handOf(state.coreState, target).map(tileKey).filter((key) => !struck.includes(key) && !seen[seat]!.has(key));
  };

  it("the backs are the tiles still hidden from the team, each once: none of the own, none that was played", () => {
    let asked = 0;
    let marked = 0;
    for (const moment of MOMENTS) {
      const { state } = moment;
      const seat = state.coreState.currentPlayerIndex as Seat;
      if (!mayOpen(state, seat)) continue;
      for (const target of SEATS) {
        const found = backs(state, seat, target);
        expect([...found].sort()).toEqual(hiddenFrom(moment, seat, target).sort());
        asked += found.length;
        marked += state.eye!.opened.filter(
          (one) => one.round === state.coreState.currentRound && found.includes(tileKey(one.tile))
        ).length;
      }
    }
    expect(asked).toBeGreaterThan(1000);
    expect(marked).toBeGreaterThan(10);
  });

  it("the same seed and back give the same tile, however often they are asked for", () => {
    for (const { state } of MOMENTS.filter((_moment, index) => index % 7 === 0)) {
      const seat = state.coreState.currentPlayerIndex as Seat;
      for (const target of SEATS) {
        expect(openTile(structuredClone(state), seat, target, 1)).toEqual(openTile(state, seat, target, 1));
      }
    }
  });

  it("a seat may open when, and only when, it is to act, has not yet, and somebody hides a tile from it", () => {
    const seenAnswers = new Set<string>();
    for (const moment of MOMENTS) {
      const { coreState } = moment.state;
      for (const seat of SEATS) {
        const isToAct = ["bidding", "playing"].includes(coreState.phase) && coreState.currentPlayerIndex === seat;
        const canAsk = isToAct && TEAMS[seat] !== null && !moment.hasUsed.has(seat);
        const isLeft = SEATS.some((target) => hiddenFrom(moment, seat, target).length > 0);
        expect(mayOpen(moment.state, seat)).toBe(canAsk && isLeft);
        seenAnswers.add(`${canAsk} ${isLeft}`);
      }
    }
    expect(seenAnswers).toEqual(new Set(["true true", "false true", "false false", "true false"]));
  });
});
