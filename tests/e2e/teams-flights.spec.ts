import { createHash, randomUUID } from "node:crypto";

import type { PublicKey } from "@domino-poker/shared";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { teamTexts } from "../../apps/web/lib/teams/texts";
import { LAPTOP } from "./decor-parts";
import { serverOrigin } from "./ports";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// What flies in the screen of a team, as two of its players see it, with the real server: coins into the safe and out of it,
// into the crystal and out of it, and the crown to a new leader. That it is over everything, in nobody's way and gone by itself, whatever happens meanwhile.

const database = process.env.E2E_DATABASE_URL;
const t = teamTexts("en");
const DAY = 24 * 3_600_000;

interface Player {
  readonly token: string;
  readonly key: PublicKey;
}

async function ask<Answer>(token: string, path: string, body?: object): Promise<Answer> {
  const response = await fetch(serverOrigin + path, { headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return response.json() as Promise<Answer>;
}

/** Anna leads and Ben is in the team; both have played for long enough to do all that can be done in one. */
async function found(coins: number): Promise<{ readonly teamId: string; readonly anna: Player; readonly ben: Player }> {
  const db = new Client({ connectionString: database! });
  await db.connect();
  const players: Player[] = [];
  for (const name of ["anna", "ben"]) {
    const [id, token, since, soon] = [randomUUID(), randomUUID(), Date.now() - 30 * DAY, Date.now() + DAY];
    const username = `${name}${id.slice(0, 6)}`;
    await db.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, since]);
    await db.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, since, soon]);
    await db.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, $3)", [id, coins, since]);
    await db.query(
      "INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, away) SELECT 'mp:' || gen_random_uuid() || ':' || $1, $1, 'mp', 1, 7, 7, 0, 0, $2::bigint + nth * 3600000, 0 FROM generate_series(1, 20) nth",
      [id, since]
    );
    players.push({ token, key: (await ask<{ user: { publicKey: PublicKey } }>(token, "/auth/me")).user.publicKey });
  }
  await db.end();
  const [anna, ben] = players as [Player, Player];
  const tag = randomUUID().replace(/[^a-f]/gu, "").padEnd(4, "K").slice(0, 4).toUpperCase();
  const { teamId } = await ask<{ teamId: string }>(anna.token, "/teams/create", { pressId: randomUUID(), name: `Owls ${tag} ${tag}`, tag, crest: "2-3-6-3-9-2-v1" });
  await ask(ben.token, "/teams/apply", { teamId });
  await ask(anna.token, "/teams/applications/answer", { teamId, player: ben.key, accept: true });
  return { teamId, anna, ben };
}

/** The books of the team's crystal, of the first level, as they are when only `player` has finished a game yesterday and somebody who has left since. */
async function paidYesterday(teamId: string, player: Player): Promise<void> {
  const db = new Client({ connectionString: database! });
  await db.connect();
  const noon = new Date(Date.now() - DAY).setUTCHours(12, 0, 0, 0);
  const day = new Date(noon).toISOString().slice(0, 10).replaceAll("-", "");
  await db.query("UPDATE team_members SET joined_at = $2 WHERE team_id = $1", [teamId, noon - 5 * DAY]);
  await db.query("INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, away) SELECT 'mp:' || gen_random_uuid() || ':' || id, id, 'mp', 1, 7, 7, 0, 0, $2::bigint, 0 FROM users WHERE id = (SELECT user_id FROM auth_tokens WHERE token_hash = $1)", [createHash("sha256").update(player.token).digest("hex"), noon]);
  await db.query("INSERT INTO team_days (team_id, day, active, level, income) VALUES ($1, $2, 2, 1, 5200)", [teamId, day]);
  await db.query("UPDATE teams SET bank = bank + 5200 WHERE id = $1", [teamId]);
  await db.end();
}

/** One flight, as it was seen: of each thing in it where it was at every picture the screen has shown. */
interface Seen {
  readonly ways: readonly (readonly { readonly x: number; readonly y: number }[])[];
  /** Where the way of each one ends. */
  readonly ends: readonly { readonly x: number; readonly y: number }[];
  readonly lasted: number;
}
declare global {
  interface Window {
    __flights: Seen[];
    /** Done in the middle of the next flight. */
    __midway?: (layer: Element) => void;
  }
}

/** Writes down what flies. */
const watch = (): void => {
  window.__flights = [];
  /** Where its way ends: on a busy computer the last picture of it that was seen is some way before. */
  const endOf = (thing: Element) => (({ e, f }) => ({ x: e, y: f }))(new DOMMatrix(String((thing.getAnimations()[0]!.effect as KeyframeEffect).getKeyframes().at(-1)!.transform)));
  const middle = (thing: Element) => (({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(thing.getBoundingClientRect());
  new MutationObserver((changes) => {
    for (const layer of changes.flatMap(({ addedNodes }) => [...addedNodes]).filter((node): node is HTMLElement => node instanceof HTMLElement && node.className === "flights")) {
      const [things, began] = [[...layer.children], performance.now()];
      const ways: { x: number; y: number }[][] = things.map(() => []);
      const ends = things.map(endOf);
      let pictures = 0;
      const look = (): void => {
        if (!layer.isConnected) return void window.__flights.push({ ways, ends, lasted: performance.now() - began });
        things.forEach((thing, nth) => getComputedStyle(thing).opacity !== "0" && ways[nth]!.push(middle(thing)));
        if (ways.every((way) => way.length > 0) || (pictures += 1) > 15) {
          window.__midway?.(layer);
          delete window.__midway;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }
  }).observe(document, { childList: true, subtree: true });
};

const layer = (page: Page): Locator => page.locator(".teamsLayer");
const safe = (page: Page): Locator => layer(page).locator(".tmBank > .tmSafe");
const heart = (page: Page): Locator => layer(page).locator(".tmCrystal > .tmHeart");
const mate = (page: Page, name: RegExp): Locator => layer(page).locator(".tmMembers li", { hasText: name });
const sum = (page: Page): Locator => layer(page).locator(".tmBankSum");
const dialog = (page: Page): Locator => page.getByRole("dialog");

async function come(browser: Browser, { token }: Player, path: string, reducedMotion: "reduce" | "no-preference" = "no-preference"): Promise<Page> {
  const context = await browser.newContext({ viewport: LAPTOP, reducedMotion });
  await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
  await context.addInitScript(watch);
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

async function visit(browser: Browser, player: Player, reducedMotion?: "reduce"): Promise<Page> {
  const page = await come(browser, player, "/#teams", reducedMotion);
  await expect(sum(page)).toBeVisible();
  // It grows out of the lobby.
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline, effect }) => timeline === document.timeline && effect!.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)));
  return page;
}

const deposit = (page: Page, amount: string): Promise<void> => putIn(page, "deposit", amount);

/** Own coins, into the bank or the crystal. */
async function putIn(page: Page, where: "deposit" | "invest", amount: string): Promise<void> {
  await pressUntil(layer(page).getByRole("button", { name: t(where), exact: true }), dialog(page));
  await dialog(page).getByRole("textbox").fill(amount);
  // A press can be lost on a busy computer; one that is on its way is not taken twice.
  await expect(async () => {
    if (await dialog(page).isVisible()) await dialog(page).locator(".tmGo .uiButton").click({ timeout: 1_000 });
    await expect(dialog(page)).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

async function choose(page: Page, whom: RegExp, word: string): Promise<void> {
  await pressUntil(mate(page, whom).locator(".moreMenu button"), page.getByRole("menu"));
  await page.getByRole("menuitem", { name: word, exact: true }).click();
  await expect(dialog(page)).toBeVisible();
}

/** The flights that have ended since the last time this was asked, as soon as there are any. */
async function flown(page: Page): Promise<readonly Seen[]> {
  await expect.poll(() => page.evaluate(() => window.__flights.length)).toBeGreaterThan(0);
  return page.evaluate(() => window.__flights.splice(0));
}

/** All of a flight has come to this place, and in time. */
async function expectAt(seen: Seen, place: Locator): Promise<void> {
  const { x, y, width, height } = (await place.boundingBox())!;
  for (const last of seen.ends) {
    expect(Math.abs(last.x - x - width / 2), "beside the place").toBeLessThan(width / 2 + 30);
    expect(Math.abs(last.y - y - height / 2), "over or under it").toBeLessThan(height / 2 + 40);
  }
  expect(seen.lasted).toBeLessThan(1_500);
}

test.describe("what flies in the screen of a team", () => {
  test.skip(database === undefined, "a team costs more coins than an account has at first: E2E_DATABASE_URL is where they are given");
  test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

  test("is own coins into the safe, those of the bank to whoever gets them, and the crown to a new leader, once for each", async ({ browser }) => {
    test.setTimeout(90_000);
    const { anna, ben } = await found(20_000_000);
    const [annas, bens] = [await visit(browser, anna), await visit(browser, ben)];

    await deposit(annas, "900000");
    // It is the server's number at once, and does not wait for a coin.
    await expect(sum(annas)).toHaveText("900,000");
    const [into] = await flown(annas);
    expect(into!.ways.length).toBeGreaterThan(5);
    await expectAt(into!, safe(annas));
    await expect(sum(bens)).toHaveText("900,000");
    expect(await bens.evaluate(() => window.__flights), "nothing moves for what somebody else has put in").toEqual([]);

    await choose(annas, /^ben/u, t("giveCoins"));
    await dialog(annas).getByRole("button", { name: "500,000", exact: true }).click();
    await dialog(annas).getByRole("button", { name: t("doGive", { coins: 500_000 }) }).click();
    for (const page of [annas, bens]) {
      const seen = await flown(page);
      expect(seen).toHaveLength(1);
      await expectAt(seen[0]!, mate(page, /^ben/u).locator(".cupAvatar"));
    }

    await choose(annas, /^ben/u, t("makeLeader"));
    await dialog(annas).getByRole("button", { name: t("makeLeader"), exact: true }).click();
    for (const page of [annas, bens]) {
      const seen = await flown(page);
      expect(seen.map(({ ways }) => ways.length)).toEqual([1]);
      const crown = mate(page, /^ben/u).locator(".tmMate > img");
      await expect(crown).toHaveCSS("opacity", "1");
      await expectAt(seen[0]!, crown);
    }

    // They know it now.
    for (const page of [annas, bens]) {
      await page.reload();
      await expect(mate(page, /^ben/u).locator(".tmMate > img")).toBeVisible();
      await page.waitForTimeout(2_500);
      expect(await page.evaluate(() => window.__flights)).toEqual([]);
    }
  });

  test("is own coins into the crystal: both bars grow and the own row goes up; who only looks sees the bars and the row, and no coin", async ({ browser }) => {
    test.setTimeout(60_000);
    const { teamId, anna, ben } = await found(20_000_000);
    await ask(ben.token, "/teams/invest", { teamId, pressId: randomUUID(), amount: 100_000 });
    const [annas, bens] = [await visit(browser, anna), await visit(browser, ben)];
    const names = (page: Page): Locator => layer(page).locator(".tmMembers .tmMate");
    const bars = (page: Page): Promise<readonly number[]> => layer(page).locator(".tmBar > i").evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width));
    for (const page of [annas, bens]) await expect(names(page)).toHaveText([/^ben/u, /^anna/u]);

    await putIn(annas, "invest", "400000");
    const seen = await flown(annas);
    expect(seen).toHaveLength(1);
    await expectAt(seen[0]!, heart(annas));
    for (const page of [annas, bens]) {
      await expect(names(page)).toHaveText([/^anna/u, /^ben/u]);
      // Of the two rows, and that on the marble: half a million of the first level's one.
      await expect.poll(async () => (await bars(page)).map((part) => part.toFixed(2)).sort()).toEqual(["0.25", "0.50", "1.00"]);
    }
    expect(await bens.evaluate(() => window.__flights)).toEqual([]);

    // It takes the first level over the edge: its picture and its number are there, and the coins have flown as well.
    await putIn(annas, "invest", "600000");
    await expectAt((await flown(annas))[0]!, heart(annas));
    for (const page of [annas, bens]) await expect(page.getByRole("heading", { name: t("level", { level: 1 }), exact: true })).toBeVisible();
  });

  test("is what the crystal has paid for yesterday, once for each who opens Teams on that day, on whatever device", async ({ browser }) => {
    test.setTimeout(60_000);
    const { teamId, anna, ben } = await found(20_000_000);
    await ask(anna.token, "/teams/invest", { teamId, pressId: randomUUID(), amount: 1_000_000 });
    await paidYesterday(teamId, anna);
    // Anna has seen how it grew.
    await ask(anna.token, "/teams/seen", { teamId, level: 1 });
    const page = await visit(browser, anna);
    const paid = [t("crystalPaid", { coins: 5_200 }), t("yourGameAdded", { coins: 600 })];
    const seen = await flown(page);
    expect(seen).toHaveLength(1);
    await expectAt(seen[0]!, safe(page));
    const from = (await heart(page).boundingBox())!;
    const { x, y } = seen[0]!.ways[0]![0]!;
    expect(Math.hypot(x - from.x - from.width / 2, y - from.y - from.height / 2)).toBeLessThan(from.width);
    await expect(sum(page)).toHaveText("5,200");
    await expect(layer(page).locator(".tmPaid[data-told] > span")).toHaveText(paid);

    const secondDevice = await visit(browser, anna);
    await page.reload();
    for (const again of [secondDevice, page]) {
      await expect(sum(again)).toHaveText("5,200");
      await again.waitForTimeout(2_000);
      expect(await again.evaluate(() => window.__flights)).toEqual([]);
      await expect(layer(again).locator(".tmPaid")).toHaveCount(0);
    }

    // Ben sees it grow to its first level before the coins, has not played, and loads the page anew while those are in the air.
    const bens = await visit(browser, ben);
    const [film, told] = [layer(bens).locator(".tmCrystal > .liveFilm"), layer(bens).locator(".tmPaid[data-told] > span")];
    await expect(film).toBeVisible();
    await expect(sum(bens)).toHaveText("0");
    await expect(told).toHaveText([paid[0]!], { timeout: 15_000 });
    await expect(layer(bens).locator(".tmGrown")).toBeEmpty();
    await bens.reload();
    await expect(sum(bens)).toHaveText("5,200");
    await expect(bens.getByRole("heading", { name: t("level", { level: 1 }), exact: true })).toBeVisible();
    await bens.waitForTimeout(2_500);
    expect(await bens.evaluate(() => window.__flights)).toEqual([]);
    await expect(film).toHaveCount(0);
    expect(await ask(ben.token, "/teams/mine")).toMatchObject({ crystal: { knownLevel: 1, paid: { income: 5_200, own: 0, isSeen: true } } });
  });

  test("is what the leader gives, too, for a player in the lobby: out of the crest of the team into the purse", async ({ browser }) => {
    const { teamId, anna, ben } = await found(20_000_000);
    await ask(anna.token, "/teams/deposit", { teamId, pressId: randomUUID(), amount: 900_000 });
    const page = await come(browser, ben, "/");
    const [crest, purse] = [page.locator(".lobbyCrestRim .crestPicture > img"), page.locator(".lobbyProfileBalance")];
    await expect(crest).toHaveJSProperty("complete", true);
    await expect(purse).toHaveText("20,005,000");
    await page.waitForTimeout(500);
    await ask(anna.token, "/teams/give", { teamId, pressId: randomUUID(), player: ben.key, amount: 500_000 });
    await expect(purse).toHaveText("20,505,000");
    const [seen] = await flown(page);
    await expectAt(seen!, purse);
    const { x, y } = seen!.ways[0]![0]!;
    const from = (await crest.boundingBox())!;
    expect(Math.hypot(x - from.x - from.width / 2, y - from.y - from.height / 2)).toBeLessThan(from.width);
  });

  test("lies over everything and takes no press, and is gone at once with the screen or the page it flies over", async ({ browser }) => {
    const { anna } = await found(20_000_000);
    const page = await visit(browser, anna);
    /** Done in the middle of the next flight; what it gives back is told by `told`. */
    const midway = (happens: (flights: Element) => unknown): Promise<void> =>
      page.evaluate((what) => {
        window.__midway = (flights) => void (document.body.dataset.told = JSON.stringify((new Function("flights", `return (${what})(flights)`) as typeof happens)(flights)));
      }, String(happens));
    const told = async (): Promise<unknown> => JSON.parse((await page.evaluate(() => document.body.dataset.told)) ?? "null");

    await midway((flights) => {
      const coin = [...flights.children].find((one) => getComputedStyle(one).opacity !== "0") as HTMLElement;
      const { x, y, width, height } = coin.getBoundingClientRect();
      const onTop = (): Element => document.elementFromPoint(x + width / 2, y + height / 2)!;
      const isReached = !flights.contains(onTop());
      coin.style.pointerEvents = "auto";
      return { isReached, isOver: onTop() === coin };
    });
    await deposit(page, "1000");
    await flown(page);
    expect(await told(), "what a coin lies over is reached by a press").toEqual({ isReached: true, isOver: true });

    await midway((flights) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "hidden");
      return flights.isConnected;
    });
    await deposit(page, "2000");
    await flown(page);
    expect(await told(), "still there on a page nobody sees").toBe(false);
    await expect(sum(page)).toHaveText("3,000");

    await midway(() => document.querySelector<HTMLElement>(".teamsLayer .tmCorner button:last-child")!.click());
    await deposit(page, "3000");
    const [closed] = await flown(page);
    expect(closed!.lasted, "it goes with the screen").toBeLessThan(700);
    await expect(layer(page)).toHaveCount(0);
  });

  test("is not there for who wants less motion: the coins and the crown are simply where they belong", async ({ browser }) => {
    const { anna, ben } = await found(20_000_000);
    const page = await visit(browser, anna, "reduce");
    await deposit(page, "900000");
    await expect(sum(page)).toHaveText("900,000");
    await choose(page, /^ben/u, t("makeLeader"));
    await dialog(page).getByRole("button", { name: t("makeLeader"), exact: true }).click();
    await expect(mate(page, /^ben/u).locator(".tmMate > img")).toBeVisible();
    expect((await ask<{ role: string }>(ben.token, "/teams/mine")).role).toBe("leader");
    expect(await page.evaluate(() => window.__flights)).toEqual([]);
    await expect(page.locator(".flights")).toHaveCount(0);
  });
});
