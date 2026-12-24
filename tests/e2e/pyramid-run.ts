import { tileKey } from "@domino-poker/core";
import { moveText, parseMove, replay, solve, type Deal, type Move, type Pockets, type Position, type PyramidPosition } from "@domino-poker/core/pyramid";
import { readPyramidDeal } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";

// The Daily Pyramid's table as a player plays it: the tiles are read off the page, and every
// move is a press on what is seen there. No spec knows a seed.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** A mouse's press, or a finger's. */
export type Press = (part: Locator) => Promise<void>;
export const click: Press = (part) => part.click();
export const tap: Press = (part) => part.tap();

const tiles = (page: Page): Locator => page.locator(".pyrTile[aria-label]");
/** Every tile is in the pyramid once, so its two numbers say which one it is. */
const tileAt = (page: Page, deal: Deal, at: Position): Locator => page.locator(`.pyrTile[aria-label^="${tileKey(deal[at]!)},"]`);

/** The deal of a pyramid nobody has touched yet: its tiles stand in the page by their positions. */
export async function dealOn(page: Page): Promise<Deal> {
  await expect(tiles(page)).toHaveCount(28);
  const spoken = await tiles(page).evaluateAll((all) => all.map((tile) => tile.getAttribute("aria-label")!));
  return readPyramidDeal(spoken.map((words) => words.split(",")[0]!).join(" "));
}

/** The best way to clear it, as moves are written. */
export function bestLine(deal: Deal, pockets: Pockets): string[] {
  return solve(deal, pockets)!.line.map(moveText);
}

/** The best way made worse by one park: a tile waits in a pocket before it goes with the partner it had already. */
export function lineWithOneParkMore(deal: Deal, pockets: Pockets): string[] {
  const best = bestLine(deal, pockets);
  const longer = best.flatMap((text, nth) => {
    const move = parseMove(text);
    return move?.kind === "pair" ? [move.at, move.with].map((at) => [...best.slice(0, nth), moveText({ kind: "park", at }), ...best.slice(nth)]) : [];
  });
  const line = longer.find((moves) => replay(deal, pockets, moves).position.status === "cleared");
  if (line === undefined) throw new Error("no way with one park more");
  return line;
}

function movesFrom({ free, slots }: PyramidPosition): string[] {
  const usable = [...free, ...slots.filter((at) => at !== null)];
  return usable.flatMap((at) => [{ kind: "alone", at } as Move, { kind: "park", at } as Move, ...usable.map((other): Move => ({ kind: "pair", at, with: other }))]).map(moveText);
}

/** Moves after which no move is left. `null`: this deal, one of thousands, has none. */
export function lineToDeadEnd(deal: Deal, pockets: Pockets): string[] | null {
  const seen = new Set<string>();
  const from = (moves: string[]): string[] | null => {
    const { position } = replay(deal, pockets, moves);
    if (position.status === "stuck") return moves;
    const table = `${position.left} ${[...position.slots].sort()}`;
    if (seen.has(table)) return null;
    seen.add(table);
    for (const move of movesFrom(position)) {
      const next = [...moves, move];
      const end = replay(deal, pockets, next).error === null ? from(next) : null;
      if (end !== null) return end;
    }
    return null;
  };
  return from([]);
}

/** Plays the moves at the table, each until it is seen to be done. */
export async function play(page: Page, deal: Deal, moves: readonly string[], press: Press = click): Promise<void> {
  for (const move of moves.map((text) => parseMove(text)!)) {
    const tile = tileAt(page, deal, move.at);
    await press(tile);
    if (move.kind === "park") {
      await press(page.locator(".pyrPocket[data-ready]"));
      await expect(tile).toHaveAttribute("data-at", "pocket");
    } else {
      const partner = move.kind === "pair" ? tileAt(page, deal, move.with) : null;
      if (partner !== null) await press(partner);
      for (const gone of [tile, ...(partner === null ? [] : [partner])]) await expect(gone).toHaveCount(0);
    }
  }
}
