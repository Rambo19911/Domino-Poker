import type { DominoTile, RevealedTile } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { cupTableView } from "../../lib/cup/table/tableView";
import { classicLightning, stillHeld, roomLightning, strikeBetween, struckPlay, type LightningFrame } from "../../lib/slam/strike";
import { spScene } from "../../lib/classic/spView";
import { humanToPlay, placed, midRound, tile as pips, withCharge } from "../classic/fixtures";
import { publicFrame, seatFrame } from "../cup/table/messages";

/** Who struck whom, told by two moments of a table one after the other: the same rule for every game and mode. */

const tile = (side1: number, side2: number): DominoTile => ({ side1, side2 });
const PLAYED = tile(1, 3);
const open = (seat: 0 | 1 | 2 | 3, of: DominoTile): RevealedTile => ({ seat, tile: of });
/** A moment of round 2 with so many tiles down, the newest of them by seat 1. */
const at = (tiles: number, more: Partial<LightningFrame> = {}, round = 2) => ({ round, tiles, lightning: { revealed: [], newest: { seat: 1, tile: PLAYED }, ...more } });

describe("a strike of Lightning", () => {
  it("is a tile that was not open the moment before, by the player of the newest tile", () => {
    expect(strikeBetween(at(5), at(6, { revealed: [open(3, tile(6, 4))] }))).toEqual({ seat: 1, hit: open(3, tile(6, 4)) });
  });

  it("is told by the tile and not by how many are open: the play may take one off as it turns one up", () => {
    const before = at(5, { revealed: [open(1, PLAYED), open(2, tile(5, 5))] });
    const after = at(6, { revealed: [open(2, tile(5, 5)), open(3, tile(6, 4))] });
    expect(strikeBetween(before, after)).toEqual({ seat: 1, hit: open(3, tile(6, 4)) });
    expect(strikeBetween(before, at(6, { revealed: [open(2, tile(5, 5))] }))).toBeNull();
  });

  it("knows a tile whichever way round it is told", () => {
    expect(strikeBetween(at(5, { revealed: [open(3, tile(4, 6))] }), at(6, { revealed: [open(3, tile(6, 4))] }))).toBeNull();
  });

  it("with nothing left to turn up is known to who owns the charge, and to nobody else", () => {
    expect(strikeBetween(at(5, { charged: tile(3, 1) }), at(6))).toEqual({ seat: 1, hit: null });
    expect(strikeBetween(at(5), at(6))).toBeNull();
    // Another tile was played: the charge is still there.
    expect(strikeBetween(at(5, { charged: tile(6, 6) }), at(6, { charged: tile(6, 6) }))).toBeNull();
  });

  it("is none for who joins midway, after a gap and in another round: who struck is not known, only what is open", () => {
    const shown = { revealed: [open(3, tile(6, 4))] };
    expect(strikeBetween(at(4), at(6, shown))).toBeNull();
    expect(strikeBetween(at(6), at(6, shown))).toBeNull();
    expect(strikeBetween(at(0, {}, 1), at(1, shown, 2))).toBeNull();
  });
});

describe("what a room and a cup table tell of Lightning", () => {
  const words = { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" } as const;
  const game = { phase: "playing", currentTrick: [{ playerIndex: 2, tile: PLAYED }], revealed: [open(3, tile(6, 4))] } as const;

  it("is the open tiles, the newest one played and the viewer's own charge", () => {
    const seen = seatFrame({ game: { ...game, revealed: [...game.revealed] } });
    const you = { ...seen, view: { ...seen.view, you: { ...seen.view.you, chargedTile: tile(5, 3) } } };
    expect(roomLightning(cupTableView(you, words))).toEqual({ revealed: [open(3, tile(6, 4))], charged: tile(5, 3), newest: { seat: 2, tile: PLAYED } });
  });

  it("is no charge for a watcher, and nothing at all at a table without it", () => {
    expect(roomLightning(cupTableView(publicFrame({ game: { ...game, revealed: [...game.revealed] } }), words)).charged).toBeUndefined();
    expect(roomLightning(cupTableView(publicFrame(), words))).toEqual({ revealed: [], charged: undefined, newest: null });
  });

  it("is the last tile of a trick that is already counted", () => {
    const trick = [0, 1, 2, 3].map((playerIndex) => ({ playerIndex, tile: tile(6, playerIndex) }));
    expect(roomLightning(cupTableView(seatFrame({ game: { phase: "playing", completedTricks: [trick], trickWinners: [0] } }), words)).newest).toEqual({ seat: 3, tile: tile(6, 3) });
  });
});

describe("what a table of Classic Domino tells of Lightning", () => {
  const me = { name: "Marta", avatarUrl: null, title: null };
  const hands = [[pips(5, 6)], [pips(2, 2)], [pips(4, 4)], [pips(0, 1)]] as const;
  const line = [placed(3, 1, 3), placed(1, 5, 1)];

  it("is the tile at the end that was played to, by the player who put it there", () => {
    expect(classicLightning(spScene(withCharge(midRound({ hands, line, plays: ["left", "right"] }), pips(5, 6)), me))).toEqual({ revealed: [], charged: pips(5, 6), newest: { seat: 1, tile: tile(1, 5) } });
    expect(classicLightning(spScene(midRound({ hands, line, plays: ["right", "left"] }), me)).newest).toEqual({ seat: 3, tile: tile(3, 1) });
  });

  it("knows of no newest tile where nobody saw it go down, or a server does not say whose it is", () => {
    expect(classicLightning(spScene({ ...midRound({ hands, line, plays: [] }), lastEnd: null }, me)).newest).toBeNull();
    expect(classicLightning(spScene(humanToPlay(), me))).toEqual({ revealed: [], charged: undefined, newest: null });
  });
});

it("of the open tiles, a round that is over leaves those still in their hands: none that was played, and none of another seat", () => {
  const [held, played] = [{ seat: 1, tile: pips(5, 5) }, { seat: 2, tile: pips(4, 4) }] as const;
  expect(stillHeld([held, played], [[], [pips(5, 5)], [], [pips(4, 4)]])).toEqual([held]);
});

describe("a charged tile comes down", () => {
  const play = { effect: "slam.gold-sparks", moment: null, nth: 2 };
  const hit = open(3, tile(6, 4));

  it("as Lightning, whatever its player wears, and never softer than a trump", () => {
    const [soft, hard] = [{ power: 0.4, shake: "none", reach: "trick" }, { power: 1.25, shake: "strong", reach: "table" }] as const;
    const trump = { power: 0.75, shake: "light", reach: "trickAndHand" };
    expect(struckPlay(play, { seat: 1, hit })).toEqual({ effect: "slam.lightning", moment: trump, nth: 2, hit: "4-6" });
    expect(struckPlay({ ...play, effect: undefined, moment: soft }, { seat: 1, hit }).moment).toEqual(trump);
    expect(struckPlay({ ...play, moment: hard }, { seat: 1, hit }).moment).toEqual(hard);
  });

  it("in a line, no softer than a tile that makes the next player pass: the whole line feels it", () => {
    const pass = { power: 0.75, shake: "light", reach: "line" };
    const double = { ...play, moment: { power: 0.4, shake: "none", reach: "beside" }, nth: 1, of: 9 } as const;
    expect(struckPlay(double, { seat: 1, hit })).toEqual({ effect: "slam.lightning", moment: pass, nth: 1, of: 9, hit: "4-6" });
    expect(struckPlay({ ...double, moment: null }, { seat: 1, hit }).moment).toEqual(pass);
  });

  it("strikes no tile when none was left to turn up", () => {
    expect(struckPlay(play, { seat: 1, hit: null })).toMatchObject({ effect: "slam.lightning", hit: undefined });
  });
});
