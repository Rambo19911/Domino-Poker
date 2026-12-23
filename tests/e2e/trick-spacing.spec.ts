import { expect, type Page, test } from "@playwright/test";
import { serverPort } from "./ports";

// The tiles played to the centre of the desktop table stand in one row, each
// under the name of the player who played it. The gaps between the tiles must be
// the same however long those names are: a long name used to widen its own slot,
// so the tile beside it stood further away (the owner saw it in a cup, where the
// filler accounts are called "fill-2027-w12-01").
//
// Single player draws the same row with the same styles as the multiplayer and
// cup tables (`.playedWrap`, `.playedTileWithLabel`), and its human player is
// named after the signed-in account. The account is given the name the owner saw
// and then the longest name an account can have (20 characters), and the game is
// played until a trick with that name in it has all four tiles. Every step of
// every trick seen on the way, 1 to 4 tiles, is measured.

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
const NAMES = ["fill-2027-w12-01", "WWWWWWWWWWWWWWWWWWWW"] as const;
const SHOTS = process.env.TRICK_SHOTS_DIR;

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
type Row = { readonly names: readonly string[]; readonly tiles: readonly Box[]; readonly chips: readonly Box[]; readonly table: Box; readonly info: Box | null; readonly declared: boolean };

for (const longName of NAMES) test(`the played tiles stand at equal gaps beside a player called ${longName}`, async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, longName);
  await page.goto("/");
  await page.locator(".playButton:not(.multiplayerButton)").click();

  const bidDialog = page.getByRole("dialog", { name: /How many tricks/i });
  await bidDialog.getByRole("button", { name: "0", exact: true }).click();
  await expect(bidDialog).toBeHidden();

  const seen: Row[] = [];
  let last = "";
  const deadline = Date.now() + 150_000;
  // Played on until the long name has stood in a full trick, and also in a trick
  // whose lead tile carries its declared number, under the lead label: the
  // tallest the row gets.
  const full = (row: Row) => row.tiles.length === 4 && row.names.includes(longName);
  const tallest = (row: Row) => row.declared && row.info !== null && row.names.includes(longName);
  while (!(seen.some(full) && seen.some(tallest))) {
    expect(Date.now(), "a full trick with the long name in it, and one under a declared number").toBeLessThan(deadline);
    const row = await readRow(page);
    const key = row.names.join("|");
    if (row.tiles.length > 0 && key !== last) {
      seen.push(row);
      if (SHOTS !== undefined) await page.locator(".table").screenshot({ path: `${SHOTS}/${longName.slice(0, 4)}-${seen.length}-${row.tiles.length}.png` });
    }
    last = key;
    await playOn(page);
    await page.waitForTimeout(40);
  }

  expect(seen.some((row) => row.tiles.length >= 2 && row.names.includes(longName)), "the long name beside another tile").toBe(true);
  for (const row of seen) {
    const label = `${row.tiles.length} tiles: ${row.names.join(", ")}`;
    const gaps = row.tiles.slice(1).map((tile, index) => tile.x - (row.tiles[index]!.x + row.tiles[index]!.width));
    for (const gap of gaps) expect(Math.abs(gap - gaps[0]!), `${label}: gaps ${gaps.map((g) => g.toFixed(1)).join(", ")}`).toBeLessThanOrEqual(1);
    for (const tile of row.tiles) expect(Math.abs(tile.y - row.tiles[0]!.y), `${label}: the tiles stand in one line`).toBeLessThanOrEqual(1);
    const first = row.tiles[0]!;
    const end = row.tiles[row.tiles.length - 1]!;
    const middle = (first.x + end.x + end.width) / 2;
    expect(Math.abs(middle - (row.table.x + row.table.width / 2)), `${label}: the row is centred on the table`).toBeLessThanOrEqual(1);
    for (const [index, chip] of row.chips.entries()) {
      const next = row.chips[index + 1];
      if (next !== undefined) expect(chip.x + chip.width, `${label}: name chips ${index + 1} and ${index + 2} do not touch`).toBeLessThan(next.x);
      expect(chip.x, `${label}: name chip ${index + 1} inside the table`).toBeGreaterThanOrEqual(row.table.x);
      expect(chip.x + chip.width, `${label}: name chip ${index + 1} inside the table`).toBeLessThanOrEqual(row.table.x + row.table.width);
      if (row.info !== null) expect(overlaps(chip, row.info), `${label}: name chip ${index + 1} clear of the lead label`).toBe(false);
    }
  }

  // Within one trick the row stays where it is when the next tile, whatever its name, joins it.
  for (const [index, row] of seen.entries()) {
    const before = seen[index - 1];
    if (before !== undefined && row.tiles.length === before.tiles.length + 1) {
      expect(Math.abs(row.tiles[0]!.y - before.tiles[0]!.y), `${row.names.join(", ")}: the row did not move`).toBeLessThanOrEqual(1);
    }
  }
});

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The account the game names its human player after, answered as the server would. */
async function signInAs(page: Page, username: string): Promise<void> {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key as string, value as string), [AUTH_TOKEN_STORAGE_KEY, "trick-e2e-token"]);
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname === "/auth/me",
    (route) =>
      route.fulfill({
        status: route.request().method() === "OPTIONS" ? 204 : 200,
        contentType: "application/json",
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "GET, PATCH, OPTIONS"
        },
        body: JSON.stringify({ user: { id: "trick-e2e", publicKey: "x", username, avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 0 })
      })
  );
}

async function readRow(page: Page): Promise<Row> {
  return page.evaluate(async () => {
    const box = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    // A tile slides in when it is played: measured where it comes to rest, the one played while another was waited for too.
    const slotsNow = () => [...document.querySelectorAll(".table .playedTileWithLabel")];
    const moving = () => slotsNow().flatMap((slot) => slot.getAnimations({ subtree: true })).filter((animation) => animation.playState !== "finished");
    for (let still = moving(); still.length > 0; still = moving()) await Promise.all(still.map((animation) => animation.finished.catch(() => undefined)));
    const slots = slotsNow();
    return {
      names: slots.map((slot) => slot.querySelector(".playedName")?.textContent ?? ""),
      tiles: slots.map((slot) => box(slot.querySelector(".dominoTile")!)),
      chips: slots.map((slot) => box(slot.querySelector(".playedName")!)),
      table: box(document.querySelector(".table")!),
      declared: document.querySelector(".table .declaredNumber") !== null,
      info: document.querySelector(".table .trickInfo") === null ? null : box(document.querySelector(".table .trickInfo")!)
    };
  });
}

/** Answers whatever the game asks: a round without such a trick is followed by the next. */
async function playOn(page: Page): Promise<void> {
  const next = page.getByRole("button", { name: "Continue", exact: true });
  if (await next.isVisible().catch(() => false)) {
    await next.click();
    return;
  }
  const bidDialog = page.getByRole("dialog", { name: /How many tricks/i });
  if (await bidDialog.isVisible().catch(() => false)) {
    // The last to bid may not have every number to choose from.
    await bidDialog.locator("button:not([disabled])").first().click();
    return;
  }
  const numberDialog = page.getByRole("dialog", { name: /Select number/i });
  if (await numberDialog.isVisible().catch(() => false)) {
    await numberDialog.getByRole("button").first().click();
    return;
  }
  const tile = page.locator('button[aria-label^="Play "]:not([disabled])').first();
  if (await tile.isVisible().catch(() => false)) await tile.click({ timeout: 1_000 }).catch(() => undefined);
}
