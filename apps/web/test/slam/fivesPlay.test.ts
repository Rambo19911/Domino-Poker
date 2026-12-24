import { fives, NO_PASSES, type Seat, type Tile } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { classicMoment } from "../../lib/audio/tableMoment";
import { beforeVerdict } from "../../lib/classic/scene";
import { spStep, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { spScene } from "../../lib/classic/spView";
import type { FivesScene } from "../../lib/fives/scene";
import { classicLightning, strikeBetween } from "../../lib/slam/strike";
import { tableEvents } from "../../lib/slam/tableEvents";
import { classicPlay } from "../../lib/slam/tablePlay";
import { tile } from "../classic/fixtures";

/** What the sounds, the slams and Lightning follow at an All Fives table: the same as at Classic's, but its tiles lie in the order they came. */

type FivesMatch = SpMatch<fives.FivesState>;

/** The player's turn with these hands, 3-1 and then 1-5 at its right on the table: the ends 3 and 5. */
function midRound(hands: readonly [readonly Tile[], readonly Tile[], readonly Tile[], readonly Tile[]], more: Partial<fives.FivesState> = {}): FivesMatch {
  const laid = [
    { arm: null, near: 3, far: 1, seat: 2 },
    { arm: "right", near: 1, far: 5, seat: 3 }
  ] as const;
  const game: fives.FivesState = {
    rules: "fives",
    seed: "fixture",
    target: 150,
    totals: [0, 0, 0, 0],
    scoredAt: [0, 0, 0, 0],
    round: 1,
    turnId: 40,
    gains: [],
    phase: { kind: "playing", hands, laid, turn: 0, passesInRow: 0, lead: 2, passedOn: NO_PASSES },
    ...more
  };
  return { settings: { rules: "fives", level: "normal", target: 150, seed: "fixture" }, game, lastEnd: null, beat: { kind: "turn", picked: null }, revealed: [] };
}

const me = { name: "Marta", avatarUrl: null, title: null, loadout: { slam: "slam.frost" } };
const after = (match: FivesMatch, ...actions: SpAction[]): FivesScene => spScene(actions.reduce<FivesMatch>(spStep, match), me);
const tap = (side1: number, side2: number): SpAction => ({ type: "tap", tile: tile(side1, side2) });
const moment = (scene: FivesScene, result = false) => classicMoment(scene, { result, countdown: null, fromStart: true });
const OUT = { power: 1.25, shake: "strong", reach: "line" };

/** Whatever the player puts down, AI 1 has a tile for it. */
const free = () => midRound([[tile(5, 5), tile(0, 3), tile(5, 6)], [tile(3, 3), tile(0, 5), tile(5, 1)], [tile(4, 4)], [tile(0, 1)]]);

describe("how hard a tile comes down in All Fives", () => {
  it("is told by the same rule as in Classic, and the newest tile is the last of them, at whatever arm it lies", () => {
    expect(classicPlay(after(free(), tap(0, 3)))).toEqual({ effect: "slam.frost", moment: null, nth: 3, of: 3 });
    expect(classicPlay(after(free(), tap(5, 5)))?.moment).toEqual({ power: 0.4, shake: "none", reach: "beside" });
    const passing = after(midRound([[tile(0, 3), tile(5, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]]), tap(0, 3));
    expect(passing.view.passing).toBe(1);
    expect(classicPlay(passing)).toEqual({ effect: "slam.frost", moment: { power: 0.75, shake: "light", reach: "line" }, nth: 3, of: 3 });
  });

  it("is the hardest for the tile that wins the round, by going out or by reaching the target", () => {
    expect(classicPlay(after(midRound([[tile(5, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]]), tap(5, 6)))?.moment).toEqual(OUT);
    // 5-2 at the 5 leaves the ends 3 and 2: five points.
    const reached = after(midRound([[tile(5, 2), tile(6, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]], { totals: [145, 0, 0, 0] }), tap(5, 2));
    expect(reached.verdict?.kind).toBe("target");
    expect(classicPlay(reached)?.moment).toEqual(OUT);
  });

  it("is nothing on an empty table", () => {
    const { game } = free();
    if (game.phase.kind !== "playing") throw new Error("playing");
    expect(classicPlay(after({ ...free(), game: { ...game, phase: { ...game.phase, laid: [] } } }))).toBeNull();
  });
});

describe("the moments of an All Fives table", () => {
  it("count every tile, the first of round 1 too: nobody but a player lays one", () => {
    expect(moment(after(free()))).toMatchObject({ round: 1, tiles: 2, over: null, blocked: false });
    expect(tableEvents(moment(after(free())), moment(after(free(), tap(0, 3))))).toEqual(["play"]);
  });

  it("tell a round that a play ended at the target as one that somebody won, and a blocked one as blocked", () => {
    const reached = after(midRound([[tile(5, 2), tile(6, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]], { totals: [145, 0, 0, 0] }), tap(5, 2));
    expect(moment(reached)).toMatchObject({ over: null, blocked: false });
    expect(moment(reached, true)).toMatchObject({ over: "match", blocked: false });
    const passes = Array<SpAction>(4).fill({ type: "passShown" });
    const blocked = after(midRound([[tile(0, 3), tile(6, 6)], [tile(2, 2)], [tile(4, 4)], [tile(1, 6)]]), tap(0, 3), ...passes);
    expect(moment(blocked)).toMatchObject({ over: "round", blocked: true });
  });
});

describe("Lightning at an All Fives table", () => {
  const charged = (): FivesMatch => {
    const match = free();
    return { ...match, game: { ...match.game, lightning: { seed: "fixture:lightning", charges: [{ seat: 0 as Seat, fromRound: 1, tile: tile(0, 3) }], revealed: [] } } };
  };

  it("is known by the player's charged tile, and strikes from the tile laid last", () => {
    const [before, struck] = [after(charged()), after(charged(), tap(0, 3))];
    expect(classicLightning(before)).toMatchObject({ revealed: [], charged: tile(0, 3), newest: { seat: 3 } });
    expect(classicLightning(struck).newest).toEqual({ seat: 0, tile: tile(3, 0) });
    const strike = strikeBetween({ ...moment(before), lightning: classicLightning(before) }, { ...moment(struck), lightning: classicLightning(struck) });
    expect(strike).toMatchObject({ seat: 0, hit: struck.lightning.revealed[0] });
    expect(strike?.hit).toBeTruthy();
  });
});

describe("an All Fives table while the tile that ends the round is in the air", () => {
  it("tells nothing of the end: neither who won it, nor the points of the hands, nor the round's row", () => {
    const won = after(midRound([[tile(5, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]]), tap(5, 6));
    expect([won.verdict?.kind, won.totals, won.history.length, won.view.open]).toEqual(["out", [15, 0, 0, 0], 1, true]);
    const shown = beforeVerdict(won);
    expect([shown.verdict, shown.totals, shown.history.length, shown.view.open]).toEqual([null, [0, 0, 0, 0], 0, false]);
    expect(shown.view.laid).toHaveLength(3);
  });

  it("nor that the target is reached", () => {
    const reached = beforeVerdict(after(midRound([[tile(5, 2), tile(6, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]], { totals: [145, 0, 0, 0] }), tap(5, 2)));
    expect([reached.verdict, reached.totals]).toEqual([null, [145, 0, 0, 0]]);
  });
});
