import { DAILY_TASKS, WEEKLY_TASKS, type WeeklyTask } from "@domino-poker/shared";
import { expect, type BrowserContext, type Page } from "@playwright/test";

import { startRelease, type ReleaseServer } from "./release-server";
import { test } from "./strong-computer";
import { PAGE_VERSION } from "./update-mocks";

// The rewards that wait in the lobby, against a real game server with SQLite of its own: a press on the box is the
// claim, and real coins are paid. What the purse shows is compared with what the server has in its books.

test.setTimeout(90_000);

/** What each player has won today and this week. */
const PLAYERS = {
  // Thirty rounds won against the bosses are the day's third task too.
  nora: { days: [1, 2], weeks: ["mp_finish_20", "boss30"] },
  ben: { days: [1, 2, 3, 4], weeks: [] },
  ann: { days: [1], weeks: ["mp_finish_20"] },
  tom: { days: [], weeks: ["sp_epic50_x2"] }
} as const satisfies Record<string, { readonly days: readonly number[]; readonly weeks: readonly string[] }>;
type Name = keyof typeof PLAYERS;

let server: ReleaseServer;
const tokens = {} as Record<Name, string>;

test.beforeAll(async () => {
  server = await startRelease();
  await server.become(PAGE_VERSION, {});
  for (const name of Object.keys(PLAYERS) as Name[]) tokens[name] = await server.register(name);
  await writeGames();
});
test.afterAll(() => server.stop());

/** One finished game for each time a task asks for one. */
function gamesOf({ days, weeks }: (typeof PLAYERS)[Name]) {
  const epicEnough = 3_600_000;
  const ofDay = DAILY_TASKS.filter(({ order }) => (days as readonly number[]).includes(order)).map(({ difficulty, requiredRounds }) => ({ mode: "sp", difficulty, rounds: requiredRounds, variant: null, ms: epicEnough }));
  const ofWeek = (WEEKLY_TASKS as readonly WeeklyTask[])
    .filter(({ id }) => (weeks as readonly string[]).includes(id))
    .flatMap(({ kind, difficulty = null, exactRounds = 7, variant = null, threshold }) =>
      Array.from({ length: threshold }, () => (kind === "mp_finish" ? { mode: "mp", difficulty: null, rounds: 7, variant: null, ms: null } : { mode: "sp", difficulty, rounds: exactRounds, variant, ms: epicEnough }))
    );
  return [...ofDay, ...ofWeek];
}

/** Starts the server again, and before it opens its database the games are in it: nobody plays 34 games in a test. */
async function writeGames(): Promise<void> {
  const games = Object.entries(PLAYERS).flatMap(([name, won]) => gamesOf(won).map((game) => ({ name, ...game })));
  const code = `
    import { DatabaseSync } from "node:sqlite";
    const database = new DatabaseSync(process.env.DATABASE_URL);
    const write = database.prepare("INSERT INTO player_game_results (id, user_id, mode, difficulty, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, duration_ms, variant) VALUES (?, (SELECT id FROM users WHERE username = ?), ?, ?, 1, ?, ?, 0, 0, ?, ?, ?)");
    ${JSON.stringify(games)}.forEach(({ name, mode, difficulty, rounds, variant, ms }, nth) => write.run("won-" + nth, name, mode, difficulty, rounds, rounds, Date.now(), ms, variant));
    database.close();`;
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${before ?? ""} --import data:text/javascript,${encodeURIComponent(code)}`;
  try {
    await server.become(PAGE_VERSION, {});
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
  }
}

/** The coins in the server's books. */
async function books(name: Name): Promise<number> {
  const response = await fetch(`${server.origin}/auth/me`, { headers: { authorization: `Bearer ${tokens[name]}` } });
  return ((await response.json()) as { balance: number }).balance;
}

/** Somebody's own browser; every tab of it is at the lobby. */
async function browserOf(context: BrowserContext, name: Name): Promise<() => Promise<Page>> {
  await server.serve(context);
  await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), tokens[name]);
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none }" }))));
  return async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    await expect(page.locator(".lobbyProfileBalance")).toBeVisible({ timeout: 40_000 });
    return page;
  };
}

const box = (page: Page) => page.locator(".parcel");
const boxNamed = (page: Page, why: string) => page.getByRole("button", { name: `Open your reward: ${why}`, exact: true });
const purse = async (page: Page): Promise<number> => Number((await page.locator(".lobbyProfileBalance").getAttribute("aria-label"))!.replace(/\D/gu, ""));
const told = (page: Page) => page.locator(".lobbyParcel [role=status]");

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(reducedMotion === "reduce" ? "with less motion" : "with motion", () => {
    test.use({ contextOptions: { reducedMotion } });
    const name: Name = reducedMotion === "reduce" ? "tom" : "nora";

    test("one box after another is opened, and after each the purse has what the server has", async ({ context }) => {
      const page = await (await browserOf(context, name))();
      const steps = name === "nora" ? ([["3 daily tasks", 14_000], ["Weekly task", 40_000], ["Won in the Boss Arena", 150_000]] as const) : ([["Weekly task", 100_000]] as const);
      const start = await books(name);
      expect(await purse(page)).toBe(start);
      let sum = start;
      for (const [nth, [why, coins]] of steps.entries()) {
        await expect(boxNamed(page, why)).toBeVisible({ timeout: 15_000 });
        await expect(box(page)).toHaveText(nth === steps.length - 1 ? "" : `+${steps.length - 1 - nth}`);
        // Twice, as impatient people do.
        await box(page).dblclick({ force: true });
        sum += coins;
        await expect(told(page)).toHaveText(`+${coins.toLocaleString("en-GB")}. ${why}`, { timeout: 15_000 });
        await expect.poll(() => books(name)).toBe(sum);
        await expect.poll(() => purse(page), { timeout: 15_000 }).toBe(sum);
      }
      await expect(box(page)).toHaveCount(0);
      await page.reload();
      await expect.poll(() => purse(page), { timeout: 40_000 }).toBe(sum);
      await expect(box(page)).toHaveCount(0);
    });
  });
}

test("two tabs: what is opened in one is gone in the other, and its coins are in both purses", async ({ context }) => {
  const open = await browserOf(context, "ann");
  const [one, other] = [await open(), await open()];
  const start = await books("ann");
  await expect(boxNamed(other, "Daily task")).toBeVisible({ timeout: 15_000 });
  await expect(boxNamed(one, "Daily task")).toBeVisible({ timeout: 15_000 });
  await one.bringToFront();
  await box(one).click({ force: true });
  await expect(boxNamed(other, "Weekly task")).toBeAttached({ timeout: 15_000 });
  await expect.poll(() => purse(other)).toBe(start + 2_000);
  await expect.poll(() => purse(one), { timeout: 15_000 }).toBe(start + 2_000);

  // And both at the same moment.
  await expect(boxNamed(one, "Weekly task")).toBeVisible({ timeout: 15_000 });
  await Promise.all([one, other].map((page) => box(page).evaluate((button) => (button as HTMLButtonElement).click())));
  for (const page of [one, other]) {
    await page.bringToFront();
    await expect(box(page)).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => purse(page)).toBe(start + 42_000);
  }
  expect(await books("ann")).toBe(start + 42_000);
});

test("a page that is closed in the middle has lost nothing, and nothing is paid twice", async ({ context }) => {
  const open = await browserOf(context, "ben");
  const start = await books("ben");
  const first = await open();
  await expect(boxNamed(first, "4 daily tasks")).toBeVisible({ timeout: 15_000 });
  const asked = first.waitForRequest((request) => request.url().endsWith("/daily/tasks/claim"));
  await box(first).click({ force: true });
  await asked;
  await first.close();

  const again = await open();
  const waiting = box(again);
  // What was not claimed any more waits, and is in the box.
  if ((await books("ben")) < start + 30_000) {
    await expect(waiting).toBeVisible({ timeout: 15_000 });
    await waiting.click({ force: true });
  }
  await expect.poll(() => purse(again), { timeout: 20_000 }).toBe(start + 30_000);
  expect(await books("ben")).toBe(start + 30_000);
  await expect(waiting).toHaveCount(0);
});

test("at a table there is none, and a box that is on its way does no harm to the game", async ({ page }) => {
  // The claim never gets an answer.
  let claims = 0;
  await server.serve(page.context());
  await page.context().addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), tokens.nora);
  await page.route("**/daily/tasks", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { serverDay: "20261227", secondsUntilReset: 3_600, anyClaimable: true, tasks: DAILY_TASKS.map((task, nth) => ({ ...task, progress: nth === 0 ? 1 : 0, claimed: false, unlocked: nth === 0, claimable: nth === 0 })) }
    })
  );
  await page.route("**/daily/tasks/claim", (route) => (route.request().method() === "OPTIONS" ? route.fallback() : void (claims += 1)));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await expect(boxNamed(page, "Daily task")).toBeVisible({ timeout: 40_000 });
  await box(page).click({ force: true });
  await expect(box(page)).toHaveAttribute("data-state", "opening");
  await expect.poll(() => claims).toBe(1);
  await page.locator(".playButton:not(.multiplayerButton)").click();
  await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".parcel, .parcelLayer")).toHaveCount(0);
  await expect(page.locator(".humanTileButton")).toHaveCount(7);
});
