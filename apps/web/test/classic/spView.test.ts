import { describe, expect, it } from "vitest";

import { spStep, startSpMatch, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { places, playableTiles, spScene, tableView, verdict } from "../../lib/classic/spView";
import { landedScene } from "../../lib/classic/scene";
import { blocking, fivesToPlay, goingOut as aboutToGoOut, humanToPlay, midRound, placed, tile } from "./fixtures";

/** What the table shows of a match: the line, the hands, whose turn, the passes and the round's result. */

const play = (match: SpMatch, ...actions: SpAction[]) => actions.reduce(spStep, match);

const blocked = (ai1: readonly ReturnType<typeof tile>[]) =>
  play(
    midRound({
      hands: [[tile(0, 3), tile(6, 6)], ai1, [tile(4, 4), tile(4, 6)], [tile(1, 6), tile(2, 4)]],
      line: [placed(3, 1), placed(1, 5)],
      plays: ["left", "right"]
    }),
    { type: "tap", tile: tile(0, 3) }
  );
const shown = (match: SpMatch, passes: number) => play(match, ...Array<SpAction>(passes).fill({ type: "passShown" }));

const goingOut = (totals: readonly [number, number, number, number]) =>
  play(
    midRound({
      hands: [[tile(5, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]],
      line: [placed(3, 1), placed(1, 5)],
      plays: ["left", "right"],
      totals
    }),
    { type: "tap", tile: tile(5, 6) }
  );

describe("tableView", () => {
  it("shows the line, the round's first tile, the last one played, whose turn, and the open ends", () => {
    const view = tableView(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }));
    expect(view.line).toEqual([placed(3, 1), placed(1, 5), placed(5, 6, 0)]);
    expect(view.first).toBe(0);
    expect(view.last).toBe(2);
    expect(view.turn).toBe(1);
    expect(view.passing).toBeNull();
    expect(view.open).toBe(false);
    expect(view.ends).toEqual({ left: 3, right: 6 });
    expect(view.hands[0]).toEqual([tile(3, 5), tile(0, 3), tile(0, 0)]);
  });

  it("knows the first tile moved right when tiles went to the left, and lights a tile played at the left", () => {
    const view = tableView(play(humanToPlay(), { type: "tap", tile: tile(0, 3) }, { type: "passShown" }, { type: "passShown" }));
    expect(view.line[0]).toEqual(placed(0, 3, 0));
    expect(view.first).toBe(1);
    expect(view.last).toBe(0);
  });

  it("draws the round's first tile where the engine's line says it lies", () => {
    const match = humanToPlay();
    const phase = match.game.phase as Extract<SpMatch["game"]["phase"], { kind: "playing" }>;
    const moved: SpMatch = { ...match, game: { ...match.game, phase: { ...phase, line: { ...phase.line, first: 1 } } } };
    expect(tableView(moved).first).toBe(1);
  });

  it("draws an empty line before a round's first tile, with no ends and nothing lit", () => {
    const view = tableView(play(goingOut([0, 0, 0, 0]), { type: "next" }));
    expect(view).toMatchObject({ line: [], first: 0, last: null, ends: null, open: false, turn: 0 });
  });

  it("shows 'Pass' over each passing seat in turn, the hands still hidden while the passes are shown", () => {
    const passing = blocked([tile(2, 2)]);
    expect(tableView(passing)).toMatchObject({ passing: 1, turn: 1, open: false, last: 0, ends: { left: 0, right: 5 } });
    expect(tableView(passing).hands[1]).toEqual([tile(2, 2)]);
    expect(tableView(shown(passing, 3))).toMatchObject({ passing: 0, turn: 0, open: false });
  });

  it("opens every hand when the round's result is shown, with nothing lit and no ends", () => {
    const view = tableView(shown(blocked([tile(2, 2)]), 4));
    expect(view).toMatchObject({ open: true, turn: null, passing: null, last: null, ends: null });
    expect(view.line).toEqual([placed(0, 3, 0), placed(3, 1), placed(1, 5)]);
    expect(view.hands).toEqual([[tile(6, 6)], [tile(2, 2)], [tile(4, 4), tile(4, 6)], [tile(1, 6), tile(2, 4)]]);
  });
});

describe("playableTiles", () => {
  it("is the player's tiles that fit an end, on the player's turn", () => {
    expect(playableTiles(humanToPlay())).toEqual([tile(3, 5), tile(0, 3), tile(5, 6)]);
  });

  it("is every tile of the hand at the start of a round", () => {
    const next = play(goingOut([0, 0, 0, 0]), { type: "next" });
    const hand = tableView(next).hands[0];
    expect(playableTiles(next)).toEqual(hand);
    expect(hand).toHaveLength(7);
  });

  it("is nothing on a bot's turn, during a pass, or after the round", () => {
    expect(playableTiles(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }))).toEqual([]);
    expect(playableTiles(blocked([tile(2, 2)]))).toEqual([]);
    expect(playableTiles(goingOut([0, 0, 0, 0]))).toEqual([]);
  });
});

describe("verdict", () => {
  it("writes a player's going out as the other hands' pips added up, in seat order", () => {
    expect(verdict(goingOut([0, 0, 0, 0]))).toEqual({ kind: "out", winner: 0, gain: 13, pips: [0, 4, 8, 1], addends: [4, 8, 1] });
  });

  it("writes a blocked round's lowest hand and what it takes", () => {
    expect(verdict(shown(blocked([tile(2, 2)]), 4))).toEqual({
      kind: "blocked",
      winner: 1,
      gain: 43,
      pips: [12, 4, 18, 13],
      addends: [12, 18, 13]
    });
  });

  it("names the seats that share the lowest hand in a blocked round nobody won", () => {
    expect(verdict(shown(blocked([tile(2, 2), tile(2, 6)]), 4))).toEqual({
      kind: "blockedTie",
      pips: [12, 12, 18, 13],
      tied: [0, 1],
      lowest: 12
    });
  });

  it("is nothing while the round is played", () => {
    expect(verdict(humanToPlay())).toBeNull();
  });

  it("also writes the match's last round", () => {
    expect(verdict(goingOut([95, 0, 0, 0]))).toMatchObject({ kind: "out", winner: 0, gain: 13 });
  });
});

describe("places", () => {
  it("lists the places by the rules once the match's result is shown", () => {
    const last = goingOut([95, 20, 40, 20]);
    expect(places(last)).toBeNull();
    expect(places(play(last, { type: "next" }))).toEqual([
      { place: 1, seat: 0, total: 108 },
      { place: 2, seat: 2, total: 40 },
      { place: 3, seat: 1, total: 20 },
      { place: 4, seat: 3, total: 20 }
    ]);
  });

  it("is nothing before the match is over", () => {
    expect(places(humanToPlay())).toBeNull();
    expect(places(startSpMatch({ level: "easy", target: 50, seed: "p" }))).toBeNull();
  });
});

describe("spScene", () => {
  const me = { name: "Marta", avatarUrl: "/a.webp", title: "Rookie" };

  it("seats the player at the bottom as themselves, and the bots as AI 1–3, nobody on autopilot", () => {
    const scene = spScene(humanToPlay(), me);
    expect(scene.seats.map((look) => look.person.name)).toEqual(["Marta", "AI 1", "AI 2", "AI 3"]);
    expect(scene.seats[0].person).toBe(me);
    expect(scene.seats.some((look) => look.auto)).toBe(false);
    expect(scene.self).toBe(true);
  });

  it("is the player's turn with the tiles that fit, moved on by the player's word and with no clock", () => {
    const scene = spScene(humanToPlay(), me);
    expect(scene.hand.myTurn).toBe(true);
    expect(scene.hand.playable).toEqual(playableTiles(humanToPlay()));
    expect(scene.hand.picked).toBeNull();
    expect(scene.onward).toEqual({ kind: "button" });
    expect(scene.clock).toBeNull();
    expect(scene.lastRound).toBe(false);
    expect(spScene(play(humanToPlay(), { type: "tap", tile: tile(3, 5) }), me).hand.picked).toEqual(tile(3, 5));
  });

  it("is not the player's turn while a bot is to move", () => {
    expect(spScene(play(humanToPlay(), { type: "tap", tile: tile(5, 6) }), me).hand.myTurn).toBe(false);
  });

  it("lists the finished rounds as the engine keeps them: how each ended, who won it and what they gained", () => {
    const start = aboutToGoOut([0, 0, 0, 0]);
    const earlier = [
      { round: 1, kind: "blocked", seat: 2, gain: 17 },
      { round: 2, kind: "blockedTie", seat: null, gain: 0 }
    ] as const;
    const over = play({ ...start, game: { ...start.game, gains: earlier } }, { type: "tap", tile: tile(5, 6) });
    expect(spScene(over, me).history).toEqual([
      { round: 1, kind: "blocked", winner: 2, gain: 17 },
      { round: 2, kind: "blockedTie" },
      { round: 3, kind: "out", winner: 0, gain: 13 }
    ]);
  });

  it("tells nothing of a blocked round before its last pass has been shown, the match's last round and one nobody won too", () => {
    const told = (match: SpMatch) => [0, 3, 4].map((passes) => spScene(shown(match, passes), me)).map(({ totals, history, verdict: result }) => [totals, history.length, result?.kind]);
    expect(told(blocked([tile(2, 2)]))).toEqual([[[0, 0, 0, 0], 0, undefined], [[0, 0, 0, 0], 0, undefined], [[0, 43, 0, 0], 1, "blocked"]]);
    expect(told(blocked([tile(2, 2), tile(2, 6)]))).toEqual([[[0, 0, 0, 0], 0, undefined], [[0, 0, 0, 0], 0, undefined], [[0, 0, 0, 0], 1, "blockedTie"]]);
    const start = blocking([tile(2, 2)]);
    const last = play({ ...start, game: { ...start.game, totals: [0, 90, 0, 0] } }, { type: "tap", tile: tile(0, 3) });
    expect(told(last)).toEqual([[[0, 90, 0, 0], 0, undefined], [[0, 90, 0, 0], 0, undefined], [[0, 133, 0, 0], 1, "blocked"]]);
    expect(places(play(shown(last, 4), { type: "next" }))?.[0]).toEqual({ place: 1, seat: 1, total: 133 });
  });

  it("tells the points of the tile that blocks All Fives as it lies there, and those of the hands with the result", () => {
    const hands = [[tile(0, 3), tile(6, 6)], [tile(2, 2)], [tile(4, 4)], [tile(1, 6)]] as const;
    let match = spStep(fivesToPlay({ hands }), { type: "tap", tile: tile(0, 3) });
    const told = (down = true) => {
      const { totals, history, verdict: result } = landedScene(spScene(match, me), { down, lightning: { revealed: [] } });
      return [totals, history.length, result?.kind];
    };
    expect(told(false)).toEqual([[20, 0, 0, 0], 0, undefined]);
    for (let passes = 0; passes < 4; passes += 1, match = spStep(match, { type: "passShown" })) expect(told()).toEqual([[25, 0, 0, 0], 0, undefined]);
    // 12 + 8 + 7 in the hands: 25.
    expect(told()).toEqual([[25, 25, 0, 0], 1, "blocked"]);
  });

  it("knows the last round's result leads to the match's places", () => {
    const scene = spScene(goingOut([96, 0, 0, 0]), me);
    expect(scene.lastRound).toBe(true);
    expect(spScene(goingOut([0, 0, 0, 0]), me).lastRound).toBe(false);
  });
});
