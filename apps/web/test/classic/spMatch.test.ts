import { describe, expect, it } from "vitest";

import { applyClassicCommand, chooseMove, CLASSIC_CONFIG, legalPlays, readRecord, type BotLevel, type ClassicState, type Seat } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

import { botTurn, HUMAN, pauseOf, playersTurn, spStep, startSpMatch, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { places, spScene } from "../../lib/classic/spView";
import { blocking, goingOut, humanToPlay, midRound, placed, tile } from "./fixtures";

/**
 * A single-player match in the browser: the player and three bots, the engine's
 * own passes shown one at a time, the round's result shown before the next round,
 * and the last round shown before the places.
 */

const lineOf = (match: SpMatch) => {
  const phase = match.game.phase;
  return (phase.kind === "playing" ? phase.line : phase.result.line).tiles;
};
const play = (match: SpMatch, ...actions: SpAction[]) => actions.reduce(spStep, match);
/** The finished rounds as the table's side panel lists them. */
const historyOf = (match: SpMatch) => spScene(match, { name: "Marta", avatarUrl: null, title: null }).history;

describe("startSpMatch", () => {
  it("starts round 1 with the 6-6 on the table, played by the engine for whoever holds it", () => {
    const match = startSpMatch({ level: "easy", target: 50, seed: "start" });
    expect(match.settings).toEqual({ level: "easy", target: 50, seed: "start" });
    expect(match.game.target).toBe(50);
    expect(match.game.round).toBe(1);
    expect(lineOf(match)).toEqual([placed(6, 6, 2)]);
    expect(match.game.phase).toMatchObject({ line: { first: 0 } });
    expect(match.lastEnd).toBe("left");
    expect(historyOf(match)).toEqual([]);
  });

  it("shows the seats after the 6-6 that cannot play passing, one at a time, before the turn", () => {
    // Seed "pass-at-start-1" (found by scanning): the seat after the 6-6's holder has no 6.
    const match = startSpMatch({ level: "easy", target: 100, seed: "pass-at-start-1" });
    const phase = match.game.phase;
    if (phase.kind !== "playing") throw new Error("playing");
    const passed = [];
    let seat = phase.lead;
    for (;;) {
      seat = ((seat + 1) % 4) as Seat;
      if (seat === phase.turn) break;
      passed.push(seat);
    }
    expect(passed.length).toBeGreaterThan(0);
    expect(match.beat).toEqual({ kind: "pass", seats: passed });
  });

  it("refuses a target the rules do not allow", () => {
    expect(() => startSpMatch({ level: "easy", target: 75, seed: "x" })).toThrow(/target/u);
  });
});

describe("spStep: the player's own turn", () => {
  it("plays a tile that fits one end there at once, and the turn moves on", () => {
    const match = play(humanToPlay(), { type: "tap", tile: tile(5, 6) });
    expect(lineOf(match)).toEqual([placed(3, 1), placed(1, 5), placed(5, 6, HUMAN)]);
    expect(match.lastEnd).toBe("right");
    // AI 1 has 2-6 for the 6 end.
    expect(match.game.phase).toMatchObject({ kind: "playing", turn: 1 });
    expect(match.beat).toEqual({ kind: "turn", picked: null });
  });

  it("plays a tile that fits only the left end at the left", () => {
    const match = play(humanToPlay(), { type: "tap", tile: tile(0, 3) });
    expect(lineOf(match)[0]).toEqual(placed(0, 3, HUMAN));
    expect(match.lastEnd).toBe("left");
  });

  it("asks for an end when the tile fits both, and a second tap puts it back", () => {
    const picked = play(humanToPlay(), { type: "tap", tile: tile(3, 5) });
    expect(picked.beat).toEqual({ kind: "turn", picked: tile(3, 5) });
    expect(lineOf(picked)).toHaveLength(2);
    expect(play(picked, { type: "tap", tile: tile(3, 5) }).beat).toEqual({ kind: "turn", picked: null });
  });

  it("plays a tile that fits both ends at once when both ends show the same number, where the clock's bot would put it", () => {
    const start = midRound({
      hands: [[tile(2, 6), tile(0, 1)], [tile(1, 1)], [tile(3, 3)], [tile(6, 6)]],
      line: [placed(2, 5), placed(5, 2)],
      plays: ["left", "right"]
    });
    const match = play(start, { type: "tap", tile: tile(2, 6) });
    expect(lineOf(match)).toEqual([placed(6, 2, HUMAN), placed(2, 5), placed(5, 2)]);
    expect(match.lastEnd).toBe("left");
    // One rule for the seat: the engine's own move for it (R13) lays the same line.
    const byClock = applyClassicCommand(start.game, { type: "TIMEOUT", seat: HUMAN, turnId: start.game.turnId });
    expect(lineOf(match)).toEqual(lineOf({ ...start, game: byClock.state }));
  });

  it("plays the picked tile at the end the player chooses", () => {
    const left = play(humanToPlay(), { type: "tap", tile: tile(3, 5) }, { type: "end", end: "left" });
    expect(lineOf(left)).toEqual([placed(5, 3, HUMAN), placed(3, 1), placed(1, 5)]);
    expect(left.lastEnd).toBe("left");
    const right = play(humanToPlay(), { type: "tap", tile: tile(3, 5) }, { type: "end", end: "right" });
    expect(lineOf(right)).toEqual([placed(3, 1), placed(1, 5), placed(5, 3, HUMAN)]);
  });

  it("plays another tile that fits one end even while one is picked", () => {
    const match = play(humanToPlay(), { type: "tap", tile: tile(3, 5) }, { type: "tap", tile: tile(5, 6) });
    expect(lineOf(match)).toEqual([placed(3, 1), placed(1, 5), placed(5, 6, HUMAN)]);
  });

  it("ignores a tile that fits no end, an end with nothing picked, and a tile not in the hand", () => {
    const start = humanToPlay();
    expect(play(start, { type: "tap", tile: tile(0, 0) })).toBe(start);
    expect(play(start, { type: "end", end: "left" })).toBe(start);
    expect(play(start, { type: "tap", tile: tile(2, 2) })).toBe(start);
  });

  it("lets the player start a new round with any tile", () => {
    const start = midRound({
      hands: [[tile(2, 5), tile(0, 4)], [tile(1, 1)], [tile(3, 3)], [tile(6, 6)]],
      line: [],
      plays: []
    });
    const match = play(start, { type: "tap", tile: tile(0, 4) });
    expect(lineOf(match)).toEqual([placed(0, 4, HUMAN)]);
    expect(match.lastEnd).toBe("left");
  });
});

describe("spStep: the bots' turns", () => {
  const botsTurn = () => play(humanToPlay(), { type: "tap", tile: tile(5, 6) });

  it("tells which bot is to play and what it sees, only on a bot's turn", () => {
    const match = botsTurn();
    const request = botTurn(match);
    expect(request).toMatchObject({ seat: 1, level: "normal", turnId: match.game.turnId });
    expect(request?.view.hand).toEqual([tile(2, 2), tile(2, 6)]);
    expect(request?.seed).toBe(`fixture:bot:${match.game.turnId}`);
    expect(botTurn(humanToPlay())).toBeNull();
  });

  it("plays the bot's move for the turn it was asked for", () => {
    const match = botsTurn();
    const moved = play(match, { type: "bot", turnId: match.game.turnId, play: { tile: tile(2, 6), end: "right" } });
    expect(lineOf(moved)).toEqual([placed(3, 1), placed(1, 5), placed(5, 6, HUMAN), placed(6, 2, 1)]);
  });

  it("drops a move for a turn that is over", () => {
    const match = botsTurn();
    expect(play(match, { type: "bot", turnId: match.game.turnId - 1, play: { tile: tile(2, 6), end: "right" } })).toBe(match);
  });

  it("drops a bot move on the player's own turn", () => {
    const match = humanToPlay();
    expect(play(match, { type: "bot", turnId: match.game.turnId, play: { tile: tile(3, 5), end: "left" } })).toBe(match);
  });

  it("lets the clock's bot play when a bot's move is refused, so the game goes on", () => {
    const match = botsTurn();
    const moved = play(match, { type: "bot", turnId: match.game.turnId, play: { tile: tile(2, 2), end: "left" } });
    expect(lineOf(moved)).toEqual([placed(3, 1), placed(1, 5), placed(5, 6, HUMAN), placed(6, 2, 1)]);
  });

  it("ignores the player's taps on a bot's turn", () => {
    const match = botsTurn();
    expect(play(match, { type: "tap", tile: tile(0, 3) })).toBe(match);
  });
});

describe("spStep: passes, the round's end and the match's end", () => {
  it("shows each seat that could not play passing, one after another, then the next turn", () => {
    // After 0-3 at the left the ends are 0 and 5: AI 1 and AI 2 have neither, AI 3 has 0-1.
    const passing = play(humanToPlay(), { type: "tap", tile: tile(0, 3) });
    expect(passing.beat).toEqual({ kind: "pass", seats: [1, 2] });
    expect(botTurn(passing)).toBeNull();
    const second = play(passing, { type: "passShown" });
    expect(second.beat).toEqual({ kind: "pass", seats: [2] });
    const turn = play(second, { type: "passShown" });
    expect(turn.beat).toEqual({ kind: "turn", picked: null });
    expect(botTurn(turn)?.seat).toBe(3);
    expect(play(turn, { type: "passShown" })).toBe(turn);
  });

  it("ignores the player's taps while the others' passes are shown, though the turn is already back", () => {
    // After the player's 5-6 the ends are 3 and 6: no bot can play, and the player can, with 3-4.
    const start = midRound({
      hands: [[tile(5, 6), tile(3, 4)], [tile(2, 2)], [tile(4, 4)], [tile(0, 0)]],
      line: [placed(3, 1), placed(1, 5)],
      plays: ["left", "right"]
    });
    const passing = play(start, { type: "tap", tile: tile(5, 6) });
    expect(passing.beat).toEqual({ kind: "pass", seats: [1, 2, 3] });
    expect(passing.game.phase).toMatchObject({ kind: "playing", turn: HUMAN });
    expect(playersTurn(passing)).toBeNull();
    expect(play(passing, { type: "tap", tile: tile(3, 4) })).toBe(passing);
    const mine = play(passing, ...Array<SpAction>(3).fill({ type: "passShown" }));
    expect(playersTurn(mine)).toBe(mine.game.phase);
    expect(lineOf(play(mine, { type: "tap", tile: tile(3, 4) }))).toEqual([placed(4, 3, HUMAN), placed(3, 1), placed(1, 5), placed(5, 6, HUMAN)]);
  });

  it("blocks the round after four passes: the passes first, then the result, and the history keeps it", () => {
    const passing = play(blocking([tile(2, 2)]), { type: "tap", tile: tile(0, 3) });
    expect(passing.beat).toEqual({ kind: "pass", seats: [1, 2, 3, 0] });
    const over = play(passing, ...Array<SpAction>(4).fill({ type: "passShown" }));
    expect(over.beat).toEqual({ kind: "roundEnd" });
    // AI 1 holds 4 pips, the lowest: it takes 12 + 18 + 13.
    expect(historyOf(over)).toEqual([{ round: 3, kind: "blocked", winner: 1, gain: 43 }]);
    expect(over.game.totals).toEqual([0, 43, 0, 0]);
  });

  it("keeps a blocked round with a shared lowest hand as a round nobody won", () => {
    const over = play(
      blocking([tile(2, 2), tile(2, 6)]),
      { type: "tap", tile: tile(0, 3) },
      ...Array<SpAction>(4).fill({ type: "passShown" })
    );
    expect(historyOf(over)).toEqual([{ round: 3, kind: "blockedTie" }]);
    expect(over.game.totals).toEqual([0, 0, 0, 0]);
  });

  it("shows the round's result when a player goes out, and starts the next round on 'next'", () => {
    const over = play(goingOut([10, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    expect(over.beat).toEqual({ kind: "roundEnd" });
    expect(historyOf(over)).toEqual([{ round: 3, kind: "out", winner: 0, gain: 13 }]);
    expect(play(over, { type: "passShown" })).toBe(over);
    const next = play(over, { type: "next" });
    expect(next.game.round).toBe(4);
    expect(next.lastEnd).toBeNull();
    expect(lineOf(next)).toEqual([]);
    // The winner starts the next round, with any tile.
    expect(next.game.phase).toMatchObject({ kind: "playing", turn: HUMAN });
    expect(next.beat).toEqual({ kind: "turn", picked: null });
    expect(historyOf(next)).toEqual(historyOf(over));
  });

  it("ends the match at the target: the last round first, then the places, and nothing after", () => {
    const last = play(goingOut([95, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    expect(last.beat).toEqual({ kind: "matchEnd", places: false });
    const places = play(last, { type: "next" });
    expect(places.beat).toEqual({ kind: "matchEnd", places: true });
    expect(play(places, { type: "next" })).toBe(places);
    expect(play(places, { type: "tap", tile: tile(5, 6) })).toBe(places);
  });

  it("does not start a round while the current one is played", () => {
    const match = humanToPlay();
    expect(play(match, { type: "next" })).toBe(match);
  });
});

describe("a whole match driven as the screen drives it", () => {
  for (const level of ["easy", "normal", "hard"] as const) {
    it(`reaches the target and ends with every round in the history (${level} bots)`, () => {
      const match = playedOut(level, `whole-${level}`);
      const game: ClassicState = match.game;
      expect(match.beat).toEqual({ kind: "matchEnd", places: true });
      expect(Math.max(...game.totals)).toBeGreaterThanOrEqual(50);
      expect(historyOf(match)).toHaveLength(game.round);
      const gained = historyOf(match).reduce((sum, round) => sum + (round.kind === "blockedTie" ? 0 : round.gain), 0);
      expect(gained).toBe(game.totals.reduce((a, b) => a + b, 0));
    });
  }

  it("keeps the plays of all four seats, from which the server reads the place the page shows", () => {
    const shown = ["record-1", "record-2", "record-3", "record-4", "record-5", "record-6"].map((seed) => {
      const match = playedOut("easy", seed);
      const place = places(match)!.find(({ seat }) => seat === HUMAN)!.place;
      expect(readRecord({ seed, target: 50 }, match.plays!)).toMatchObject({ ok: true, place });
      return place;
    });
    // Not one and the same place each time.
    expect(new Set(shown).size).toBeGreaterThan(1);
  });
});

/** A match to 50 played until its places are shown. */
function playedOut(level: BotLevel, seed: string): SpMatch {
  let match = startSpMatch({ level, target: 50, seed });
  const rng = createSeededRng("human");
  for (let steps = 0; steps < 2000 && !(match.beat.kind === "matchEnd" && match.beat.places); steps++) {
    match = spStep(match, nextAction(match, rng));
  }
  return match;
}

/** What the screen does next: the player taps a playable tile (the right end if asked), bots play, pauses end. */
function nextAction(match: SpMatch, rng: () => number): SpAction {
  const request = botTurn(match);
  if (request !== null) {
    return { type: "bot", turnId: request.turnId, play: chooseMove(request.view, request.level, createSeededRng(request.seed)) };
  }
  const { beat, game } = match;
  if (beat.kind === "pass") return { type: "passShown" };
  if (beat.kind !== "turn" || game.phase.kind !== "playing") return { type: "next" };
  if (beat.picked !== null) return { type: "end", end: "right" };
  const plays = legalPlays(game.phase.hands[HUMAN], game.phase.line);
  return { type: "tap", tile: plays[Math.floor(rng() * plays.length)]!.tile };
}

describe("pauseOf: what the table waits for before it goes on by itself", () => {
  it("shows each Pass for its pause, then the next seat", () => {
    expect(pauseOf(play(humanToPlay(), { type: "tap", tile: tile(0, 3) }))).toEqual({ ms: CLASSIC_CONFIG.passPauseMs, action: { type: "passShown" } });
  });

  it("shows a round's result for its pause, then the next round", () => {
    expect(pauseOf(play(goingOut([10, 0, 0, 0]), { type: "tap", tile: tile(5, 6) }))).toEqual({ ms: CLASSIC_CONFIG.roundPauseMs, action: { type: "next" } });
  });

  it("shows the last round's result for its pause, then the places, and waits on them", () => {
    const last = play(goingOut([95, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    expect(pauseOf(last)).toEqual({ ms: CLASSIC_CONFIG.roundPauseMs, action: { type: "next" } });
    expect(pauseOf(play(last, { type: "next" }))).toBeNull();
  });

  it("waits for nobody while someone is to play", () => {
    expect(pauseOf(humanToPlay())).toBeNull();
    expect(pauseOf(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }))).toBeNull();
  });
});
