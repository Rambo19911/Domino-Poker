// @vitest-environment happy-dom
import { dayDeal, moveText, solve } from "@domino-poker/core/pyramid";
import { parsePublicKey } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { forgetGame, savedGames, saveGame, tableFrom, type SavedGame } from "../../lib/pyramid/saved";
import { newTable, view } from "../../lib/pyramid/table";

const { deal } = dayDeal("day-a");
const ALL = solve(deal, 2)!.line.map(moveText);

const ME = parsePublicKey("a".repeat(32))!;
const OTHER = parsePublicKey("b".repeat(32))!;
const GUEST = null;
const MY_KEY = `domino-poker:pyramid:${ME}`;
const GUEST_KEY = "domino-poker:pyramid:guest";

const YESTERDAY = "20261223";
const TODAY = "20261224";
const NOTHING = { today: null, unsent: [] };

const open = (day: string): SavedGame => ({ day, moves: ["t21", "m22+24"], undos: 3 });
const cleared = (day: string): SavedGame => ({ day, moves: ALL, undos: 0 });

beforeEach(() => localStorage.clear());

describe("the day's game in this browser", () => {
  it("comes back as it was last saved", () => {
    saveGame(ME, { day: TODAY, moves: ["t21"], undos: 0 });
    saveGame(ME, open(TODAY));
    expect(savedGames(ME, TODAY)).toEqual({ today: open(TODAY), unsent: [] });
    expect(savedGames(ME, TODAY)).toEqual({ today: open(TODAY), unsent: [] });
  });

  it("is seen by its own player only", () => {
    saveGame(ME, open(TODAY));
    expect(localStorage.getItem(MY_KEY)).not.toBeNull();
    expect(savedGames(OTHER, TODAY)).toEqual(NOTHING);
    expect(savedGames(GUEST, TODAY)).toEqual(NOTHING);
  });

  it("holds a guest's own clock and result", () => {
    const game: SavedGame = { ...cleared(TODAY), startedAt: 1_000, result: { parks: 4, timeMs: 131_000 } };
    saveGame(GUEST, game);
    expect(localStorage.getItem(GUEST_KEY)).not.toBeNull();
    expect(savedGames(GUEST, TODAY)).toEqual({ today: game, unsent: [] });
  });

  it("is thrown away on another day", () => {
    saveGame(ME, open(YESTERDAY));
    saveGame(GUEST, cleared(YESTERDAY));
    expect(savedGames(ME, TODAY)).toEqual(NOTHING);
    expect(savedGames(GUEST, TODAY)).toEqual(NOTHING);
    expect(localStorage).toHaveLength(0);
  });

  it("stays when it is cleared, beside the next day's, until it is forgotten", () => {
    saveGame(ME, cleared(YESTERDAY));
    saveGame(ME, open(TODAY));
    expect(savedGames(ME, TODAY)).toEqual({ today: open(TODAY), unsent: [cleared(YESTERDAY)] });
    forgetGame(ME, YESTERDAY);
    expect(savedGames(ME, TODAY)).toEqual({ today: open(TODAY), unsent: [] });
    forgetGame(ME, TODAY);
    expect(localStorage).toHaveLength(0);
  });

  it("waits to be sent on its own day too", () => {
    saveGame(ME, cleared(TODAY));
    expect(savedGames(ME, TODAY)).toEqual({ today: cleared(TODAY), unsent: [cleared(TODAY)] });
  });

  it.each([[[]], [["not a move"]]])("is not cleared while one tile is left, whatever else is written: %j", (more) => {
    saveGame(ME, { ...cleared(YESTERDAY), moves: [...ALL.slice(0, -1), ...more] });
    expect(savedGames(ME, TODAY)).toEqual(NOTHING);
  });

  it.each(["", "{", "null", "{}", '[{"day":"20261224"}]', '[{"day":"today","moves":[],"undos":0}]', '[{"day":"20261224","moves":[],"undos":-1}]'])("is none where something else is written: %s", (text) => {
    localStorage.setItem(MY_KEY, text);
    expect(savedGames(ME, TODAY)).toEqual(NOTHING);
    saveGame(ME, open(TODAY));
    expect(savedGames(ME, TODAY).today).toEqual(open(TODAY));
  });
});

describe("the table of a saved game", () => {
  it("goes on where it was, with its undos, and nothing has just happened", () => {
    const table = tableFrom(deal, 2, open(TODAY));
    expect(table).toMatchObject({ moves: ["t21", "m22+24"], undos: 3 });
    expect(view(table).position.left).toHaveLength(25);
    expect(view(table).happened).toEqual([]);
  });

  it("is the full pyramid when nothing is saved, or a move is not allowed", () => {
    expect(tableFrom(deal, 2, null)).toEqual(newTable(deal, 2));
    expect(tableFrom(deal, 2, { ...open(TODAY), moves: ["t21", "m22+23"] })).toEqual(newTable(deal, 2));
  });
});
