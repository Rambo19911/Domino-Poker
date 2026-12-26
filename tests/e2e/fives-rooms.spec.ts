import { randomBytes } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { FIVES_SERVER, FIVES_SERVER_NOTE, playIfMyTurn, serveFrom, startPage, startServer, type Running } from "./fives-run";
import { newcomer } from "./newcomer";
import { serverPort } from "./ports";
import { releaseBefore, THIS_RELEASE } from "./release-before";

// The open rooms of All Fives with real browsers on the real server, on PostgreSQL: four
// people play a room for coins to its end and once more, and the server's books hold what
// the results said; a page that is still the release before's lists Classic Domino's rooms
// beside it and never hears of All Fives; and when the server goes back to the release
// before, on the database this one has written, the fees of the open rooms come back.

test.skip(!FIVES_SERVER, FIVES_SERVER_NOTE);
test.setTimeout(12 * 60_000);

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const FEE = 100;
/** What the four fees of a room pay the first two (70 and 30 of 100). */
const PAID = [280, 120, 0, 0] as const;

interface Account {
  readonly name: string;
  readonly token: string;
}

async function account(name: string, port = serverPort): Promise<Account> {
  const username = `${name}${randomBytes(3).toString("hex")}`;
  const response = await fetch(`http://127.0.0.1:${port}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", ...newcomer() },
    body: JSON.stringify({ username, password: "Fives-e2e-1234", email: `${username}@example.com` })
  });
  expect(response.ok, `register failed: ${response.status}`).toBe(true);
  return { name: username, token: ((await response.json()) as { token: string }).token };
}

/** What the server on this port answers the account. */
async function asked<Answer>({ token }: Account, path: string, port = serverPort): Promise<Answer> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return (await response.json()) as Answer;
}

const coinsOf = async (one: Account, port = serverPort): Promise<number> => (await asked<{ balance: number }>(one, "/auth/me", port)).balance;

interface Visit {
  readonly size?: { readonly width: number; readonly height: number };
  /** The page's address: the rooms of All Fives when none is given. */
  readonly address?: string;
  /** The game server's port, for a page that would look for it elsewhere. */
  readonly server?: number;
}

/** A browser of the account's own; page errors fail the test. */
async function visit(browser: Browser, { token }: Account, { size = COMPUTER, address = "/#fives-rooms", server }: Visit = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  if (server !== undefined) await serveFrom(context, server);
  await context.addInitScript((mine) => window.localStorage.setItem("domino-poker-auth-token", mine), token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(address);
  return page;
}

const room = (page: Page, owner: Account) => page.getByRole("listitem", { name: `${owner.name}'s room` });
const table = (page: Page) => page.getByRole("main", { name: "All Fives table" });
const result = (page: Page) => page.locator(".classicResult");
const createButton = (page: Page) => page.getByRole("button", { name: "Create room" }).first();

/** The account's page opens a room to 50 of the game it lists. */
async function open(page: Page, fee: number): Promise<void> {
  await createButton(page).click();
  await page.getByRole("button", { name: "50", exact: true }).click();
  await page.getByLabel("Entry fee").fill(String(fee));
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Waiting for 3 more players")).toBeVisible();
}

async function sit(page: Page, owner: Account, seat: number): Promise<void> {
  await room(page, owner).getByRole("button", { name: `Sit at seat ${seat}` }).click();
  await expect(page.getByRole("button", { name: "Leave room" })).toBeVisible();
}

async function close(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Close room" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
}

/** The four pages play by clicking, each in its turn, until every one of them shows the result. */
async function playToTheResult(pages: readonly Page[]): Promise<void> {
  await expect(async () => {
    for (const page of pages) {
      await playIfMyTurn(page);
      const see = page.getByRole("button", { name: "See the result" });
      if (await see.isVisible()) await see.click({ timeout: 2_000 }).catch(() => undefined);
    }
    for (const page of pages) expect(await result(page).count()).toBe(1);
  }).toPass({ timeout: 5 * 60_000, intervals: [200] });
}

/** The result's rows on a page, the winner first: a name, the coins it was paid, its points. */
const places = (page: Page): Promise<{ name: string; coins: number; points: number }[]> =>
  result(page)
    .locator(".finalScores > div")
    .evaluateAll((rows) =>
      rows.map((row) => ({
        name: row.querySelector("dt")!.textContent!,
        coins: Number((row.querySelector(".classicPaid .srOnly")?.textContent ?? "0").replace(/\D/gu, "")),
        points: Number(row.querySelector("dd:last-child")!.textContent)
      }))
    );

test("four people play a room for coins to its end and once more, and the books hold what the results said", async ({ browser }) => {
  const people = await Promise.all(["anna", "ben", "carl", "dora"].map((name) => account(name)));
  const [anna, ben, carl, dora] = people as [Account, Account, Account, Account];
  const coins = new Map(await Promise.all(people.map(async (one) => [one.name, await coinsOf(one)] as const)));

  const owner = await visit(browser, anna);
  const pages = [owner, await visit(browser, ben, { size: PHONE }), await visit(browser, carl), await visit(browser, dora, { size: PHONE })] as const;
  await open(owner, FEE);
  await sit(pages[1], anna, 2);
  await sit(pages[2], anna, 3);
  await sit(pages[3], anna, 4);

  for (const [count, countdown] of [/Starts in \d+/, /Next match in \d+/].entries()) {
    for (const page of pages) await expect(page.getByText(countdown)).toBeVisible();
    await playToTheResult(pages);

    const shown = await places(owner);
    expect(shown.map(({ name }) => name).sort()).toEqual(people.map(({ name }) => name).sort());
    expect(shown.map((one) => one.coins)).toEqual(PAID);
    expect(shown[0]!.points).toBeGreaterThanOrEqual(50);
    expect(shown.map(({ points }) => points)).toEqual(shown.map(({ points }) => points).sort((a, b) => b - a));
    for (const page of pages) expect(await places(page)).toEqual(shown);

    for (const [index, one] of people.entries()) {
      const now = coins.get(one.name)! - FEE + shown.find(({ name }) => name === one.name)!.coins;
      coins.set(one.name, now);
      await expect.poll(() => coinsOf(one)).toBe(now);
      await expect(result(pages[index]!).getByText(`Your coins now: ${now.toLocaleString("en-GB")}`)).toBeVisible();
      // A match of All Fives is counted there, and Classic Domino's numbers stay as they were.
      expect(await asked(one, "/classic/stats/me?rules=fives")).toMatchObject({ games: count + 1 });
      expect(await asked(one, "/classic/stats/me")).toMatchObject({ games: 0 });
    }
    if (count === 0) await owner.getByRole("button", { name: "Play again" }).click();
  }

  await result(owner).getByRole("button", { name: "Close room" }).click();
  for (const page of pages.slice(1)) {
    await expect(page.getByText("The room was closed by its owner.")).toBeVisible();
    await page.getByRole("button", { name: "OK" }).click();
    await expect(createButton(page)).toBeVisible();
    await expect(room(page, anna)).toHaveCount(0);
  }
});

test.describe("beside the release before", () => {
  let before: string;
  test.beforeAll(() => {
    test.setTimeout(20 * 60_000);
    before = releaseBefore();
  });

  test("its page keeps the list of rooms while the same player plays All Fives in another tab", async ({ browser }) => {
    const [anna, ben, kate] = await Promise.all([account("anna"), account("ben"), account("kate")]);
    const web = await startPage(before);
    try {
      const old = await visit(browser, ben, { address: `http://127.0.0.1:${web.port}/`, server: serverPort });
      // The coin was left on a game this page does not have.
      await old.evaluate(() => window.localStorage.setItem("domino-poker-game", "fives"));
      // Everything the server tells it from now on.
      const heard: string[] = [];
      old.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => heard.push(String(payload))));
      await old.reload();
      await expect(old.locator(".modeWheel .gameCoin")).toHaveAttribute("data-game", "poker");
      await old.goto(`http://127.0.0.1:${web.port}/#classic-rooms`);
      await expect(createButton(old)).toBeEnabled();

      const owner = await visit(browser, anna);
      const mine = await visit(browser, ben);
      await open(owner, 0);
      await sit(mine, anna, 2);
      await owner.getByRole("button", { name: "Add a bot at seat 3" }).click();
      await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
      const laid = () => table(mine).locator(".classicLine .classicTile").count();
      await expect(async () => {
        for (const page of [owner, mine]) await playIfMyTurn(page);
        expect(await laid()).toBeGreaterThan(5);
      }).toPass({ timeout: 90_000, intervals: [200] });

      // A room of Classic Domino comes into its list and changes there; All Fives' does not, nor is its table shown.
      const classic = await visit(browser, kate, { address: "/#classic-rooms" });
      await open(classic, 0);
      await expect(room(old, kate)).toBeVisible();
      await expect(room(old, kate).locator('[data-kind="bot"]')).toHaveCount(0);
      await classic.getByRole("button", { name: "Add a bot at seat 4" }).click();
      await expect(room(old, kate).locator('[data-kind="bot"]')).toHaveCount(1);
      // Other specs of the run may have rooms in this list too.
      await expect(room(old, anna)).toHaveCount(0);
      expect(heard.filter((frame) => frame.includes("CLASSIC_ROOMS")).length).toBeGreaterThan(1);
      expect(heard.filter((frame) => frame.includes("fives") || frame.includes(anna.name))).toEqual([]);

      // Once the player has left All Fives, the old page takes a seat in the other room.
      await mine.getByRole("button", { name: "Leave room" }).click();
      await mine.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
      await expect(createButton(mine)).toBeVisible();
      await sit(old, kate, 2);
      await expect(classic.getByText("Waiting for 1 more player")).toBeVisible();
      await close(owner);
      await close(classic);
    } finally {
      await web.kill();
    }
  });

  test("the server goes back to it, and forward again: the fees of the open rooms come back", async ({ browser }) => {
    const database = await newDatabase();
    let server: Running = await startServer(THIS_RELEASE, database);
    const { port } = server;
    try {
      const [anna, ben, carl] = await Promise.all([account("anna", port), account("ben", port), account("carl", port)]);
      const people = [anna, ben, carl];
      const coins = () => Promise.all(people.map((one) => coinsOf(one, port)));
      const had = await coins();
      const paid = had.map((one) => one - FEE);

      // Two rooms with fees: one in the middle of its match, one that still waits.
      const [owner, second, waiting] = [await visit(browser, anna, { server: port }), await visit(browser, ben, { server: port }), await visit(browser, carl, { server: port })];
      await open(owner, FEE);
      await sit(second, anna, 2);
      await owner.getByRole("button", { name: "Add a bot at seat 3" }).click();
      await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
      await expect(table(second).locator(".classicLine .classicTile").first()).toBeVisible({ timeout: 60_000 });
      await open(waiting, FEE);
      // The room is there a moment before its fee is taken.
      await expect.poll(coins).toEqual(paid);

      await server.kill();
      server = await startServer(before, database, port);
      await expect.poll(coins, { timeout: 30_000 }).toEqual(had);
      // The pages are still this release's: they are told that their room is gone, and what they open there is All Fives.
      for (const page of [owner, second, waiting]) {
        await expect(page.getByText("That room is gone.")).toBeVisible({ timeout: 60_000 });
        await page.getByRole("button", { name: "OK" }).click();
      }
      await open(waiting, FEE);
      await expect(room(owner, carl)).toBeVisible();
      await expect.poll(coins).toEqual([had[0], had[1], paid[2]]);

      await server.kill();
      server = await startServer(THIS_RELEASE, database, port);
      await expect.poll(coins, { timeout: 30_000 }).toEqual(had);
    } finally {
      await server.kill();
    }
  });
});

/** A new database beside the run's own, which the run's server is on. */
async function newDatabase(): Promise<string> {
  const address = new URL(process.env.E2E_DATABASE_URL!);
  const client = new Client({ connectionString: address.href });
  await client.connect();
  const name = `rollback_${randomBytes(4).toString("hex")}`;
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  address.pathname = `/${name}`;
  return address.href;
}
