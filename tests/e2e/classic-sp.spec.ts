import { expect, test, type Locator, type Page } from "@playwright/test";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";

// A whole Classic Domino match against three Easy bots to 50, played by clicking as a
// player does, on a computer and on an upright phone. The match is dealt from a seed
// in the address, so it is the same match every run: the address opens the match's
// setup over the lobby, and the table comes when it is confirmed. A reload in the
// middle of a match finds the setup again, never an empty page. After the result the
// player plays again with the same choice, or goes back to the lobby. The page's clock is the test's,
// so the bots' pauses pass at once; the bots' moves still come from their Worker,
// which counts the moves it answered. A signed-in player's match has no seed in the
// address: the game server deals it, takes its plays, and finds the place the page shows.

test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

const SIZES = [
  { name: "computer", width: 1280, height: 720, phone: false },
  { name: "phone", width: 390, height: 844, phone: true }
] as const;

/** The moves the bots' Worker answered, read from inside the Worker. */
async function workerMoves(page: Page): Promise<number> {
  const counts = await Promise.all(
    page.workers().map((worker) =>
      worker.evaluate(() => (self as unknown as { classicMovesAnswered?: number }).classicMovesAnswered ?? 0)
    )
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

/** Every box on the table that must not cover another, as [name, box]. */
async function boxes(table: Locator): Promise<[string, { x: number; y: number; width: number; height: number }][]> {
  const found: [string, { x: number; y: number; width: number; height: number }][] = [];
  for (const selector of [".classicProfile", ".classicHandTile", ".classicPanel", ".classicPill", ".classicVerdict", ".classicLeave", ".classicRoundNo"]) {
    for (const one of await table.locator(selector).all()) {
      const box = await one.boundingBox();
      if (box !== null) found.push([selector, box]);
    }
  }
  return found;
}

function overlaps(list: [string, { x: number; y: number; width: number; height: number }][]): string[] {
  const out: string[] = [];
  list.forEach(([a, p], i) =>
    list.slice(i + 1).forEach(([b, q]) => {
      const x = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x);
      const y = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y);
      if (x > 0.5 && y > 0.5) out.push(`${a} × ${b}`);
    })
  );
  return out;
}

/** Plays the match on the table until its result shows, first tile first, and looks for boxes that cover one another. */
async function playToTheResult(page: Page, table: Locator): Promise<{ readonly rounds: number; readonly myTiles: number; readonly seenOverlaps: readonly string[] }> {
  const result = page.getByRole("dialog");
  let rounds = 0;
  let myTiles = 0;
  let seenOverlaps: string[] = [];
  for (let step = 0; step < 3000 && !(await result.isVisible()); step++) {
    const next = table.getByRole("button", { name: /^(Next round|See the result)$/u });
    const slot = table.getByRole("button", { name: "Place at the left end" });
    const mine = table.locator(".classicHandTile.can");
    if (await next.isVisible()) {
      rounds += 1;
      seenOverlaps = seenOverlaps.concat(overlaps(await boxes(table)));
      const last = (await next.textContent()) === "See the result";
      await next.click();
      // The last round's button stays on the table under the result, which opens a moment after the click.
      if (last) {
        // The winner is shown first, once the last tile has been seen.
        await page.clock.runFor(1100);
        await page.getByRole("button", { name: "Skip" }).click();
        await expect(result).toBeVisible();
      }
    } else if (await slot.isVisible()) {
      await slot.click();
    } else if ((await mine.count()) > 0) {
      if (myTiles % 5 === 0) seenOverlaps = seenOverlaps.concat(overlaps(await boxes(table)));
      myTiles += 1;
      await mine.first().click();
    } else {
      await page.clock.runFor(400);
    }
  }
  return { rounds, myTiles, seenOverlaps };
}

for (const size of SIZES) {
  test(`a whole Easy match to 50 on a ${size.name}, the bots thinking in their Worker`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.clock.install();
    await page.goto("/#classic=e2e-match-1");

    // The address of a match that is not on the table yet: its setup, over the lobby.
    const setup = page.getByRole("dialog", { name: "Classic Domino" });
    const start = async (): Promise<void> => {
      await expect(setup).toBeVisible();
      await expect(page.locator(".lobbyContent")).toBeVisible();
      await expect(page.locator(".classicScreen")).toHaveCount(0);
      await setup.getByRole("button", { name: "Easy" }).click();
      await setup.getByRole("button", { name: "50", exact: true }).click();
      await setup.getByRole("button", { name: "Play", exact: true }).click();
    };
    await start();

    // The table for this window, never the first frame of another.
    const table = page.locator(size.phone ? "main.classicScreen[data-phone]" : "main.classicScreen:not([data-phone])");
    await expect(table).toBeVisible();
    await expect(setup).toHaveCount(0);
    await expect(table.getByText("first to 50", { exact: true })).toHaveCount(1);

    // A reload in the middle of the match: the match lived in the page, so its setup is asked again.
    await page.reload();
    await start();
    await expect(table).toBeVisible();
    await expect(setup).toHaveCount(0);

    const result = page.getByRole("dialog");
    const { rounds, myTiles, seenOverlaps } = await playToTheResult(page, table);

    await expect(result.getByRole("heading", { name: "Game over" })).toBeVisible();
    const totals = await result.locator(".finalScores dd").allTextContents();
    expect(totals).toHaveLength(4);
    const numbers = totals.map(Number);
    expect(numbers[0]).toBeGreaterThanOrEqual(50);
    expect([...numbers].sort((a, b) => b - a)).toEqual(numbers);
    expect(rounds).toBeGreaterThan(0);
    expect(myTiles).toBeGreaterThan(0);
    expect(seenOverlaps).toEqual([]);
    expect(await workerMoves(page)).toBeGreaterThan(5);

    if (!size.phone) {
      // Play again: a new match with the same choice, on the table at once. Then out by the table's own way.
      await result.getByRole("button", { name: "Play again" }).click();
      await expect(result).toHaveCount(0);
      await expect(table.getByText("Round 1", { exact: true })).toHaveCount(1);
      await expect(table.getByText("first to 50", { exact: true })).toHaveCount(1);
      await expect(table.locator(".classicHandTile").nth(5)).toBeVisible();
      await table.getByRole("button", { name: "Exit" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Exit" }).click();
    } else {
      await result.getByRole("button", { name: "Back to lobby" }).click();
    }
    // Back to the lobby, with nothing over it: the address is the lobby's again.
    await expect(page.locator(".lobbyContent")).toBeVisible();
    await expect(page.locator(".classicScreen")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => window.location.hash)).toBe("");
    expect(errors).toEqual([]);
  });
}

test("a signed-in player's match is dealt by the server, which finds the place the page shows", async ({ page, request }) => {
  test.setTimeout(240_000);
  const username = `solo${Date.now().toString(36)}`;
  const registered = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "classic-sp-e2e-1", email: `${username}@example.test` } });
  expect(registered.ok()).toBe(true);
  const { token } = (await registered.json()) as { token: string };
  await page.addInitScript((value) => window.localStorage.setItem("domino-poker-auth-token", value), token);

  // The page's clock runs ahead, and the server takes no match that was over too soon: the
  // record is held until a player's own match with as many tiles would have ended.
  let startedAt = 0;
  await page.route("**/classic/solo/finish", async (route) => {
    const { plays } = route.request().postDataJSON() as { plays: string };
    const takes = Math.max(10_000, (plays.length / 3) * 700) + 500;
    await new Promise((resolve) => setTimeout(resolve, startedAt + takes - Date.now()));
    await route.continue();
  });
  const started = page.waitForResponse("**/classic/solo/start");
  const finished = page.waitForResponse("**/classic/solo/finish", { timeout: 220_000 });

  await page.clock.install();
  await page.goto("/#classic");
  const setup = page.getByRole("dialog", { name: "Classic Domino" });
  await setup.getByRole("button", { name: "Easy" }).click();
  await setup.getByRole("button", { name: "50", exact: true }).click();
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  expect((await started).status()).toBe(200);
  startedAt = Date.now();
  const table = page.locator("main.classicScreen");
  await expect(table).toBeVisible();
  await playToTheResult(page, table);

  const result = page.getByRole("dialog");
  const names = await result.locator(".finalScores dt").allTextContents();
  const answer = await finished;
  expect(answer.status()).toBe(200);
  expect(await answer.json()).toEqual({ place: names.indexOf(username) + 1 });

  // The next match is a new one of the server's.
  const again = page.waitForResponse("**/classic/solo/start");
  await result.getByRole("button", { name: "Play again" }).click();
  expect((await again).status()).toBe(200);
  await expect(result).toHaveCount(0);
  await expect(table.getByText("Round 1", { exact: true })).toHaveCount(1);
});
