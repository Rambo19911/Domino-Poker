import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { Deal } from "@domino-poker/core/pyramid";
import { PYRAMID_CLEAR_COINS } from "@domino-poker/shared";
import { expect, test, type Browser, type Page } from "@playwright/test";

import { overlapsOf } from "./lobby-parts";
import { serverPort } from "./ports";
import { bestLine, click, dealOn, lineToDeadEnd, lineWithOneParkMore, play, tap, type Press } from "./pyramid-run";
import { startRelease, type ReleaseServer } from "./release-server";
import { PAGE_VERSION } from "./update-mocks";

// The Daily Pyramid from the lobby to its list, by presses and touches, against a real game
// server with SQLite of each test's own: a day has one list, and a server here has to stop.

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const SIZES = [COMPUTER, { width: 1920, height: 1080 }, PHONE, { width: 360, height: 640 }] as const;
type Size = (typeof SIZES)[number];
const isPhone = ({ width }: Size): boolean => width < 768;

test.setTimeout(90_000);

let server: ReleaseServer;
test.beforeEach(async () => {
  server = await startRelease();
  await server.become(PAGE_VERSION, {});
});
test.afterEach(() => server.stop());

interface Visitor {
  readonly page: Page;
  readonly press: Press;
}

/** Somebody's own browser, at the lobby. `token`: without one a guest. */
async function visit(browser: Browser, size: Size, token?: string): Promise<Visitor> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce", locale: "en-GB", hasTouch: isPhone(size), isMobile: isPhone(size) });
  await server.serve(context);
  if (token !== undefined) await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
  // The development server's own badge lies over a phone's Undo.
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none }" }))));
  const page = await context.newPage();
  await page.goto("/");
  return { page, press: isPhone(size) ? tap : click };
}

const branch = (page: Page) => page.locator("[data-pyramid-branch]:visible");
const layer = (page: Page) => page.locator(".pyramidLayer");
const today = (page: Page) => layer(page).locator(".pyrToday");
const table = (page: Page) => page.getByRole("main", { name: "Daily Pyramid" });
/** The day's own button in the layer: the lobby under it has a Play too. */
const way = (page: Page, name: string) => today(page).getByRole("button", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const end = (page: Page) => page.getByRole("dialog", { name: "Cleared!" });
const sum = (page: Page) => page.locator(".pyrSum");
const leave = (page: Page) => page.locator(".exitButton, .classicLeave[aria-label=Exit]");
/** A computer's corner names them as every table does. */
const rulesButton = (page: Page, size: Size) => button(page, isPhone(size) ? "How to play" : "Game rules");
/** The best of the day as it is read: place, name, parks. */
const list = (page: Page) => page.locator(".pyrList li").evaluateAll((rows) => rows.map((row) => [row.children[0]!, row.querySelector(".lbName")!, row.children[3]!].map((part) => part.textContent!.trim())));

/** From the lobby into the layer, once the server has said how the day stands. */
async function enter({ page, press }: Visitor): Promise<void> {
  await expect(async () => {
    if (!(await layer(page).isVisible())) await press(branch(page));
    await expect(layer(page)).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
  await expect(today(page).locator(".pyrPlay")).toBeEnabled();
}

/** Opens the day's pyramid and reads its tiles. */
async function openDay(visitor: Visitor): Promise<Deal> {
  await enter(visitor);
  await visitor.press(way(visitor.page, "Play"));
  await expect(table(visitor.page)).toBeVisible();
  return dealOn(visitor.page);
}

async function balanceOf(token: string): Promise<number> {
  const response = await fetch(`${server.origin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  return ((await response.json()) as { balance: number }).balance;
}

for (const size of [COMPUTER, PHONE]) {
  test(`a guest practises at ${size.width}x${size.height}: into a dead end, out of it, and to the end`, async ({ browser }) => {
    const visitor = await visit(browser, size);
    const { page, press } = visitor;
    await enter(visitor);
    await press(layer(page).getByRole("button", { name: /^Hard/ }));
    await expect(page.locator(".pyrPocket")).toHaveCount(1);

    // A rare deal has no dead end: then another one is asked for, as a player can.
    let deal = await dealOn(page);
    let dead = lineToDeadEnd(deal, 1);
    while (dead === null) {
      await press(button(page, "New pyramid"));
      deal = await dealOn(page);
      dead = lineToDeadEnd(deal, 1);
    }
    await play(page, deal, dead, press);
    await expect(sum(page)).toContainText("No move is left");
    await press(button(page, "Undo"));
    await expect(sum(page)).not.toContainText("No move is left");
    await press(button(page, "Start over"));
    await expect(button(page, "Undo")).toBeDisabled();
    expect(await dealOn(page), "the same pyramid, whole again").toEqual(deal);

    // The rules open and close over the game, and nothing of it is lost.
    await press(rulesButton(page, size));
    const rules = page.getByRole("dialog", { name: "How to play the Daily Pyramid" });
    await expect(rules).toContainText("The 6-6 and the 0-0 go alone.");
    await press(rules.getByRole("button", { name: "Close" }));
    await expect(rules).toHaveCount(0);

    await play(page, deal, bestLine(deal, 1), press);
    await expect(end(page)).toContainText("The minimum: nobody can use fewer parks.");
    await expect(end(page)).toContainText("2 undos");
    await expect(end(page)).not.toContainText(/\+|number|Log in/);
    // Nor do the rules open under it.
    if (isPhone(size)) await expect(rulesButton(page, size)).toBeDisabled();
    else await rulesButton(page, size).dispatchEvent("click");
    await expect(rules).toHaveCount(0);
    await press(end(page).getByRole("button", { name: "New pyramid" }));
    await expect(end(page)).toHaveCount(0);
    expect(await dealOn(page), "another pyramid").not.toEqual(deal);
    await press(leave(page));
    await expect(way(page, "Play")).toBeEnabled();
    await page.context().close();
  });
}

test("the day: left and gone on with, cleared, paid and first; with one park more, second", async ({ browser }) => {
  const [annas, bens] = [await server.register("anna"), await server.register("ben")];
  const before = await balanceOf(annas);

  const anna = await visit(browser, COMPUTER, annas);
  const { page } = anna;
  await enter(anna);
  await expect(today(page)).toContainText("The clock starts when you press Play and does not stop.");
  await expect(layer(page)).toContainText("Nobody has cleared it yet.");
  const deal = await openDay(anna);
  const line = bestLine(deal, 2);
  const parks = line.filter((move) => move.startsWith("p")).length;
  // Up to a moment with a tile in a pocket.
  const half = line.findIndex((move) => move.startsWith("p")) + 1;
  await play(page, deal, line.slice(0, half));
  const left = await page.locator(".pyrTile[aria-label]").count();
  await click(leave(page));
  await expect(way(page, "Continue")).toBeEnabled();
  await click(button(page, "Back to the lobby"));
  await expect(branch(page)).toHaveText("In play");

  // The page is loaded again: the moves are in this browser, the clock is at the server.
  await page.reload();
  await expect(branch(page)).toHaveText("In play");
  await enter(anna);
  await click(way(page, "Continue"));
  await expect(page.locator(".pyrTile[aria-label]")).toHaveCount(left);
  await expect(page.locator('.pyrTile[data-at="pocket"]')).toHaveCount(1);
  await play(page, deal, line.slice(half));
  await expect(end(page)).toContainText("The minimum: nobody can use fewer parks.");
  await expect(end(page)).toContainText(`+${PYRAMID_CLEAR_COINS.toLocaleString("en-GB")}`);
  await expect(end(page)).toContainText("number 1 today");
  expect(await list(page), "beside the window").toEqual([["1", "anna", `${parks}`]]);
  expect(await balanceOf(annas)).toBe(before + PYRAMID_CLEAR_COINS);
  await click(button(page, "Done"));
  await expect(today(page)).toContainText("You are number 1 today.");
  // Once more, for oneself: nothing of it is paid or listed.
  await click(way(page, "Play it again"));
  await play(page, await dealOn(page), line);
  await expect(end(page)).toContainText("The minimum");
  await expect(end(page)).not.toContainText(/number|\+/);
  expect(await balanceOf(annas)).toBe(before + PYRAMID_CLEAR_COINS);

  const ben = await visit(browser, PHONE, bens);
  expect(await openDay(ben), "the same tiles for everyone").toEqual(deal);
  await play(ben.page, deal, lineWithOneParkMore(deal, 2), tap);
  await expect(end(ben.page)).toContainText("1 over the minimum.");
  await expect(end(ben.page)).toContainText("number 2 today");
  await tap(button(ben.page, "Done"));
  await expect.poll(() => list(ben.page)).toEqual([["1", "anna", `${parks}`], ["2", "ben", `${parks + 1}`]]);

  // The longest words the plate can have, in every lobby.
  await tap(button(ben.page, "Back to the lobby"));
  for (const size of SIZES) {
    await ben.page.setViewportSize(size);
    await expect(branch(ben.page)).toHaveText(isPhone(size) ? "Cleared" : "Cleared, 1 over the minimum");
    await expect.poll(() => overlapsOf(ben.page), { message: `the lobby at ${size.width}x${size.height}` }).toEqual([]);
  }
  for (const visitor of [anna, ben]) await visitor.page.context().close();
});

test("the server stops before the end and comes back: the result is kept, saved and paid once", async ({ browser }) => {
  const token = await server.register("cora");
  const before = await balanceOf(token);
  const cora = await visit(browser, COMPUTER, token);
  const { page } = cora;
  const deal = await openDay(cora);
  const line = bestLine(deal, 2);
  await play(page, deal, line.slice(0, -1));

  // Nothing answers until the test says so, however fast the server is up again.
  let isDown = true;
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => (isDown ? route.abort("connectionrefused") : route.fallback())
  );
  const back = server.become(PAGE_VERSION, {});
  await play(page, deal, line.slice(-1));
  await expect(end(page)).toContainText("Not saved yet.");
  await expect(end(page)).not.toContainText("number");
  await back;
  isDown = false;
  await click(button(page, "Try again"));
  await expect(end(page)).toContainText("number 1 today");
  await expect(end(page)).not.toContainText("Not saved yet.");
  expect(await balanceOf(token)).toBe(before + PYRAMID_CLEAR_COINS);
  await click(button(page, "Done"));
  await page.reload();
  await expect(today(page)).toContainText("You are number 1 today.");
  expect(await balanceOf(token), "paid once").toBe(before + PYRAMID_CLEAR_COINS);
  await page.context().close();
});

test("the connection is cut in the middle of the day's tiles: practice and Play still work", async ({ browser }) => {
  const dora = await visit(browser, COMPUTER, await server.register("dora"));
  const { page } = dora;
  await enter(dora);
  // Passes the page's question on, and breaks off half way through the server's answer.
  const cutter = createServer((request, response) => {
    void fetch(`${server.origin}${request.url}`, { method: "POST", headers: { authorization: request.headers.authorization! }, body: "{}" })
      .then((answer) => answer.text())
      .then((words) => {
        response.writeHead(200, { "access-control-allow-origin": "*", "content-type": "application/json", "content-length": words.length });
        response.write(words.slice(0, words.length / 2), () => response.destroy());
      });
  });
  await new Promise<void>((resolve) => cutter.listen(0, "127.0.0.1", resolve));
  await page.route("**/daily/pyramid/open", (route) => route.continue({ url: `http://127.0.0.1:${(cutter.address() as AddressInfo).port}/daily/pyramid/open` }), { times: 1 });
  await click(way(page, "Play"));
  await expect(today(page).getByRole("alert")).toHaveText("Today's pyramid did not load.");
  cutter.close();

  await click(layer(page).getByRole("button", { name: /^Easy/ }));
  await expect(page.locator(".pyrPocket")).toHaveCount(3);
  await dealOn(page);
  await click(leave(page));
  // Her clock runs since the first try: the server had heard it.
  await click(way(page, "Continue"));
  await expect(page.locator(".pyrPocket")).toHaveCount(2);
  await dealOn(page);
  await page.context().close();
});

/** What stands on the table, each by what a player would call it. A pocket and the tile in it are one. */
const TABLE_PARTS = {
  tile: '.pyrTile:not([data-at="pocket"])',
  pocket: '.pyrPocket, .pyrTile[data-at="pocket"]',
  "word under the pockets": ".pyrPocketsName",
  sum: ".pyrSum > *",
  "Undo or Start over": ".pyrPhone > .pyrAct, .classicStage > .pyrAct",
  numbers: ".pyrPhone > .pyrFigures",
  heading: ".pyrTitle",
  "side panel": ".classicPanel",
  "corner button": ".safeControls button, .classicLeave",
  player: ".classicProfile"
};

/** No part of the table lies over another, and each is whole in the window. */
async function expectClear(page: Page, moment: string): Promise<void> {
  const where = `${page.viewportSize()!.width}x${page.viewportSize()!.height}, ${moment}`;
  expect(await overlapsOf(page, TABLE_PARTS), where).toEqual([]);
  const outside = await page.locator(Object.values(TABLE_PARTS).join(", ")).evaluateAll((parts) =>
    parts.flatMap((part) => {
      const { left, top, right, bottom } = part.getBoundingClientRect();
      return left < -0.5 || top < -0.5 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5 ? [part.className] : [];
    })
  );
  expect(outside, `${where}: out of the window`).toEqual([]);
}

test("no part of the table lies over another", async ({ browser }) => {
  const token = await server.register("emma");
  for (const size of SIZES) {
    const visitor = await visit(browser, size, token);
    const { page, press } = visitor;
    await enter(visitor);
    await press(layer(page).getByRole("button", { name: /^Easy/ }));
    await dealOn(page);
    await expectClear(page, "practice with three pockets");
    await press(leave(page));

    await press(today(page).locator(".pyrPlay:enabled"));
    const deal = await dealOn(page);
    await expectClear(page, "the day as dealt");
    // A clock never stops: a player may well come back after many hours.
    await page.clock.setFixedTime(Date.now() + 18 * 3_600_000);
    await expect(page.locator(".pyrFigures")).toContainText(/18:\d\d:\d\d/);
    await press(page.locator('button.pyrTile:not([data-alone])').first());
    await expect(sum(page)).toContainText("= 12");
    await expectClear(page, "a tile picked, after 18 hours");
    await page.locator("button.pyrTile[data-picked]").press("Escape");
    const dead = lineToDeadEnd(deal, 2);
    if (dead !== null) {
      await play(page, deal, dead, press);
      await expect(sum(page)).toContainText("No move is left");
      await expectClear(page, "a dead end");
    }
    await page.context().close();
  }
});
