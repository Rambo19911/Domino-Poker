import { DAILY_TASKS, INVITE_COINS, WEEKLY_TASKS, type Parcels, type WeeklyTask } from "@domino-poker/shared";
import { expect, type BrowserContext, type Page } from "@playwright/test";

import { startRelease, type ReleaseServer } from "./release-server";
import { test } from "./strong-computer";
import { PAGE_VERSION } from "./update-mocks";

// The rewards that wait in the lobby, each in a box of its own, against a real game server with SQLite of its own: a
// press on a box is the claim, and real coins are paid. What the purse shows is compared with what the server has in its books.

test.setTimeout(90_000);

/** What each player has won today and this week. */
const PLAYERS = {
  // Thirty rounds won against the bosses are the day's third task too.
  nora: { days: [1, 2], weeks: ["mp_finish_20", "boss30"] },
  ben: { days: [1, 2, 3, 4], weeks: [] },
  ann: { days: [1], weeks: ["mp_finish_20", "boss30"] },
  tom: { days: [1, 2], weeks: ["mp_finish_20"] },
  eva: { days: [1, 2, 3, 4], weeks: ["mp_finish_20", "sp_epic50_x2", "boss30", "boss50"] }
} as const satisfies Record<string, { readonly days: readonly number[]; readonly weeks: readonly string[] }>;
/** Leo came by Mia's link, and has won five games online on three days. */
type Name = keyof typeof PLAYERS | "mia" | "leo";

let server: ReleaseServer;
const tokens = {} as Record<Name, string>;

test.beforeAll(async () => {
  server = await startRelease();
  await server.become(PAGE_VERSION, {});
  for (const name of [...Object.keys(PLAYERS), "mia"] as Name[]) tokens[name] = await server.register(name);
  const { code } = await ask<{ code: string }>("mia", "/friends");
  tokens.leo = await server.register("leo");
  await ask("leo", "/friends/claim", { code });
  await writeGames();
  // The trophies so many wins bring besides are opened: these players are here for their tasks.
  for (const name of Object.keys(PLAYERS) as Name[]) {
    const { parcels } = await ask<Parcels>(name, "/parcels");
    for (const { ref } of parcels) await ask(name, "/parcels/open", { ref });
  }
});
test.afterAll(() => server.stop());

/** One finished game for each time a task asks for one. */
function gamesOf({ days, weeks }: (typeof PLAYERS)[keyof typeof PLAYERS]) {
  const epicEnough = 3_600_000;
  const ofDay = DAILY_TASKS.filter(({ order }) => (days as readonly number[]).includes(order)).map(({ difficulty, requiredRounds }) => ({ mode: "sp", difficulty, rounds: requiredRounds, variant: null, ms: epicEnough }));
  const ofWeek = (WEEKLY_TASKS as readonly WeeklyTask[])
    .filter(({ id }) => (weeks as readonly string[]).includes(id))
    .flatMap(({ kind, difficulty = null, exactRounds = 7, variant = null, threshold }) =>
      Array.from({ length: threshold }, () => (kind === "mp_finish" ? { mode: "mp", difficulty: null, rounds: 7, variant: null, ms: null } : { mode: "sp", difficulty, rounds: exactRounds, variant, ms: epicEnough }))
    );
  return [...ofDay, ...ofWeek];
}

/** Starts the server again, and before it opens its database the games are in it, those online all rated: nobody plays 34 games in a test. */
async function writeGames(): Promise<void> {
  const ofLeo = [0, 0, 1, 1, 2].map((daysAgo) => ({ name: "leo", mode: "mp", difficulty: null, rounds: 7, variant: null, ms: null, daysAgo }));
  const games = [...Object.entries(PLAYERS).flatMap(([name, won]) => gamesOf(won).map((game) => ({ name, ...game, daysAgo: 0 }))), ...ofLeo];
  const code = `
    import { DatabaseSync } from "node:sqlite";
    const database = new DatabaseSync(process.env.DATABASE_URL);
    const write = database.prepare("INSERT INTO player_game_results (id, user_id, mode, difficulty, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, duration_ms, variant) VALUES (?, ?, ?, ?, 1, ?, ?, 0, 0, ?, ?, ?)");
    const rate = database.prepare("INSERT INTO match_user_outcomes (match_id, user_id, outcome, recorded_at) VALUES (?, ?, 'win', 1)");
    ${JSON.stringify(games)}.forEach(({ name, mode, difficulty, rounds, variant, ms, daysAgo }, nth) => {
      const { id } = database.prepare("SELECT id FROM users WHERE username = ?").get(name);
      write.run(mode + ":won-" + nth + ":" + id, id, mode, difficulty, rounds, rounds, Date.now() - daysAgo * 86_400_000, ms, variant);
      if (mode === "mp") rate.run("won-" + nth, id);
    });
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

/** With a body it is a POST. */
async function ask<Answer>(name: Name, path: string, body?: unknown): Promise<Answer> {
  const response = await fetch(`${server.origin}${path}`, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${tokens[name]}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as Answer;
}

/** The coins in the server's books. */
const books = async (name: Name): Promise<number> => (await ask<{ balance: number }>(name, "/auth/me")).balance;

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

const boxes = (page: Page) => page.locator(".parcelPlace[data-place] > .parcel");
/** The box at a place, from the buttons on. */
const at = (page: Page, place: number) => page.locator(`.parcelPlace[data-place="${place}"] > .parcel`);
/** What the boxes were earned with, from the buttons on. One whose pictures are not there yet cannot be seen or pressed, and does not count. */
const names = (page: Page): Promise<readonly string[]> => boxes(page).evaluateAll((all) => all.filter((one) => !(one as HTMLButtonElement).disabled).map((one) => one.getAttribute("aria-label")!.replace("Open your reward: ", "")).reverse());
const DAILY = "Daily task";
const WEEKLY = "Weekly task";
const BOSS = "Won in the Boss Arena";
const TROPHY = "New trophy";
const purse = async (page: Page): Promise<number> => Number((await page.locator(".lobbyProfileBalance").getAttribute("aria-label"))!.replace(/\D/gu, ""));
const told = (page: Page) => page.locator(".lobbyParcels [role=status]").filter({ hasText: /./u });

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(reducedMotion === "reduce" ? "with less motion" : "with motion", () => {
    test.use({ contextOptions: { reducedMotion } });
    const name: Name = reducedMotion === "reduce" ? "tom" : "nora";

    test("the boxes are opened in any order, and after each the purse has what the server has", async ({ context }) => {
      const page = await (await browserOf(context, name))();
      const start = await books(name);
      const steps = name === "nora" ? ([[3, WEEKLY, 40_000], [1, DAILY, 2_000], [0, DAILY, 4_000], [1, BOSS, 150_000], [0, DAILY, 8_000]] as const) : ([[1, DAILY, 2_000], [1, WEEKLY, 40_000], [0, DAILY, 4_000]] as const);
      await expect.poll(() => names(page), { timeout: 15_000 }).toEqual(name === "nora" ? [DAILY, DAILY, DAILY, WEEKLY, BOSS] : [DAILY, DAILY, WEEKLY]);
      expect(await purse(page)).toBe(start);
      let sum = start;
      for (const [nth, [place, why, coins]] of steps.entries()) {
        // Twice, as impatient people do.
        await at(page, place).dblclick({ force: true });
        sum += coins;
        await expect(told(page)).toHaveText(`+${coins.toLocaleString("en-GB")}. ${why}`, { timeout: 15_000 });
        await expect.poll(() => books(name)).toBe(sum);
        await expect.poll(() => purse(page), { timeout: 15_000 }).toBe(sum);
        await expect(boxes(page)).toHaveCount(steps.length - 1 - nth);
      }
      await page.reload();
      await expect.poll(() => purse(page), { timeout: 40_000 }).toBe(sum);
      await expect(boxes(page)).toHaveCount(0);
    });
  });
}

test.describe("as most people see them, with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("eight boxes pressed as fast as one can open one after another, and each pays its own once", async ({ context }) => {
    const page = await (await browserOf(context, "eva"))();
    const start = await books("eva");
    await expect.poll(() => names(page), { timeout: 15_000 }).toEqual([DAILY, DAILY, DAILY, DAILY, WEEKLY, WEEKLY, BOSS, BOSS]);
    const placed = await boxes(page).evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ x, width }) => [x + width / 2, 42] as const));
    // From the left: the first one is a casket, and the others lie under what it draws over the window.
    for (const [x, y] of placed) await page.mouse.click(x, y);
    const stages: number[] = [];
    await expect
      .poll(
        async () => {
          stages.push(await page.locator(".parcelLayer").count());
          return purse(page);
        },
        { timeout: 40_000, intervals: [50] }
      )
      .toBe(start + 720_000);
    expect(Math.max(...stages)).toBe(1);
    expect(await books("eva")).toBe(start + 720_000);
    await expect(boxes(page)).toHaveCount(0);
  });

  test("two tabs: what is opened in one is gone from the middle of the row in the other, and its coins are in both purses", async ({ context }) => {
    const open = await browserOf(context, "ann");
    const [one, other] = [await open(), await open()];
    const start = await books("ann");
    for (const page of [one, other]) await expect.poll(() => names(page), { timeout: 15_000 }).toEqual([DAILY, WEEKLY, BOSS]);
    await one.bringToFront();
    await at(one, 1).click({ force: true });
    await expect.poll(() => names(other), { timeout: 15_000 }).toEqual([DAILY, BOSS]);
    await expect.poll(() => purse(other)).toBe(start + 40_000);
    await expect.poll(() => purse(one), { timeout: 15_000 }).toBe(start + 40_000);
    // The others have closed up.
    await other.bringToFront();
    await expect.poll(() => boxes(other).evaluateAll((all) => Math.round(all[1]!.getBoundingClientRect().x - all[0]!.getBoundingClientRect().x))).toBe(66);

    // And both at the same moment.
    await expect.poll(() => names(one)).toEqual([DAILY, BOSS]);
    await Promise.all([one, other].map((page) => at(page, 1).evaluate((button) => (button as HTMLButtonElement).click())));
    for (const page of [one, other]) {
      await page.bringToFront();
      // The bosses' task brings a trophy besides, and one of the two pages has asked for it by now.
      await expect.poll(async () => (await names(page)).filter((name) => name !== TROPHY), { timeout: 20_000 }).toEqual([DAILY]);
      await expect.poll(() => purse(page)).toBe(start + 190_000);
    }
    expect(await books("ann")).toBe(start + 190_000);
  });
});

test.describe("what was earned while one was away", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("a friend's coins are in no purse before their boxes are opened, each says what for, and the trophy stays open until something is chosen", async ({ context }) => {
    const page = await (await browserOf(context, "leo"))();
    const start = await books("leo");
    await expect.poll(() => names(page), { timeout: 15_000 }).toEqual(["mia invited you", "You have played your first five games", TROPHY]);
    expect(await purse(page)).toBe(start);

    await at(page, 2).click({ force: true });
    await expect(told(page)).toHaveText("Win Streak. New trophy. Win 5 rated multiplayer games in a row", { timeout: 15_000 });
    const later = page.getByRole("button", { name: "Later" });
    await expect(later).toBeVisible();
    expect(await page.locator(".parcelWords img").evaluate((picture) => (picture as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // A press beside its buttons does not send it away.
    await page.mouse.click(300, 500);
    await page.waitForTimeout(1_000);
    await later.click();
    await expect(boxes(page)).toHaveCount(2, { timeout: 15_000 });

    let sum = start;
    for (const [coins, why] of [[INVITE_COINS.played, "You have played your first five games"], [INVITE_COINS.joined, "mia invited you"]] as const) {
      await boxes(page).first().click({ force: true });
      sum += coins;
      await expect(told(page)).toHaveText(`+${coins.toLocaleString("en-GB")}. ${why}`, { timeout: 15_000 });
      await expect.poll(() => purse(page), { timeout: 15_000 }).toBe(sum);
      expect(await books("leo")).toBe(sum);
    }
    await page.reload();
    await expect.poll(() => purse(page), { timeout: 40_000 }).toBe(sum);
    await expect(boxes(page)).toHaveCount(0);
  });

  test("the coins for a friend are paid once, though two tabs press at the same moment and one is closed", async ({ context }) => {
    const open = await browserOf(context, "mia");
    const [one, other] = [await open(), await open()];
    const start = await books("mia");
    for (const page of [one, other]) await expect.poll(() => names(page), { timeout: 15_000 }).toEqual(["leo plays thanks to you"]);
    await Promise.all([one, other].map((page) => at(page, 0).evaluate((button) => (button as HTMLButtonElement).click())));
    await expect.poll(() => books("mia"), { timeout: 15_000 }).toBe(start + INVITE_COINS.inviter);
    await one.close();
    await other.bringToFront();
    await expect(boxes(other)).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => purse(other), { timeout: 15_000 }).toBe(start + INVITE_COINS.inviter);
    const again = await open();
    await expect.poll(() => purse(again), { timeout: 15_000 }).toBe(start + INVITE_COINS.inviter);
    await expect(boxes(again)).toHaveCount(0);
  });
});

test("a page that is closed in the middle has lost nothing, and nothing is paid twice", async ({ context }) => {
  const open = await browserOf(context, "ben");
  const start = await books("ben");
  const first = await open();
  await expect.poll(() => names(first), { timeout: 15_000 }).toHaveLength(4);
  const asked = first.waitForRequest((request) => request.url().endsWith("/daily/tasks/claim"));
  await at(first, 2).click({ force: true });
  await at(first, 0).click({ force: true });
  await asked;
  await first.close();

  // What was not claimed any more waits.
  const again = await open();
  const paid = (await books("ben")) - start;
  const left = [0, 2_000, 6_000].indexOf(paid);
  expect(left).toBeGreaterThanOrEqual(0);
  await expect.poll(() => names(again), { timeout: 15_000 }).toHaveLength(4 - left);
  for (let nth = 0; nth < 4 - left; nth++) {
    await at(again, 0).click({ force: true });
    await expect(boxes(again)).toHaveCount(3 - left - nth, { timeout: 15_000 });
  }
  await expect.poll(() => purse(again), { timeout: 20_000 }).toBe(start + 30_000);
  expect(await books("ben")).toBe(start + 30_000);
});

test("the keyboard goes from box to box, and on to the next one after each it opens", async ({ page }) => {
  await server.serve(page.context());
  await page.context().addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), tokens.nora);
  // Nothing is claimed for good here: the other tests of this player count on it.
  let claims = 0;
  const done = 3;
  const day = () => DAILY_TASKS.map((task, nth) => ({ ...task, progress: nth < done ? 1 : 0, claimed: nth < claims, unlocked: nth <= claims, claimable: nth === claims && nth < done }));
  const board = () => ({ serverDay: "20261227", secondsUntilReset: 3_600, anyClaimable: claims < done, tasks: day() });
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
  await page.route("**/daily/tasks", (route) => route.fulfill({ headers, json: board() }));
  await page.route("**/weekly/tasks", (route) => route.fulfill({ status: 404, headers, json: {} }));
  // The trophy the other tests have brought this player.
  await page.route("**/parcels", (route) => route.fulfill({ headers, json: { parcels: [] } }));
  await page.route("**/daily/tasks/claim", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { rewardCoins } = DAILY_TASKS[claims]!;
    claims += 1;
    return route.fulfill({ headers, json: { awarded: rewardCoins, balance: 50_000 + claims, alreadyClaimed: false, state: board() } });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await expect.poll(() => names(page), { timeout: 40_000 }).toHaveLength(3);
  // The first thing on the page is the box farthest from the buttons; then the next, and the last beside the first button.
  await page.keyboard.press("Tab");
  for (const place of [2, 1, 0]) {
    await expect(at(page, place)).toBeFocused();
    await page.keyboard.press("Tab");
  }
  await expect(page.locator(".lobbyFriendsButton")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(at(page, 1)).toBeFocused();
  const [, middle] = await boxes(page).elementHandles();
  await page.keyboard.press("Enter");
  // Its button is gone; the one beside it is next, and is marked as the keyboard's.
  await expect(at(page, 0)).toBeFocused({ timeout: 10_000 });
  expect(await at(page, 0).evaluate((button) => button.matches(":focus-visible"))).toBe(true);
  await expect.poll(() => middle!.evaluate((button) => button.isConnected), { timeout: 10_000 }).toBe(false);
  await page.keyboard.press("Enter");
  await expect(boxes(page)).toHaveCount(1, { timeout: 10_000 });
  await expect(at(page, 0)).toBeFocused({ timeout: 10_000 });
  expect(claims).toBe(2);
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
  await expect(boxes(page).first()).toBeVisible({ timeout: 40_000 });
  await at(page, 0).click({ force: true });
  await expect(at(page, 0)).toHaveAttribute("data-state", "opening");
  await expect.poll(() => claims).toBe(1);
  await page.locator(".playButton:not(.multiplayerButton)").click();
  await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".parcel, .parcelLayer")).toHaveCount(0);
  await expect(page.locator(".humanTileButton")).toHaveCount(7);
});
