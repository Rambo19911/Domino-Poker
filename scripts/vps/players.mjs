/* global localStorage, document -- inside page.evaluate */
// What players live through while a release is put on: real browsers on the fake VPS's real
// site (https, Caddy, systemd, PostgreSQL). The releases are 8.3 (say) and 8.4; the switch
// under the players is the updater's own, started as an emergency, so it counts down for
// the real two minutes.
//
//   two accounts    in a multiplayer match for coins: waits while they play, then the bar,
//                   the restart, the reason, and every coin back
//   an account      in a Classic match for coins with bots: the same
//   a guest         in the lobby on a phone: the bar, then one reload into the new version,
//                   and "What's new" with the release's own notes
//   a guest         in a single player game: goes on undisturbed, no reload
//
// Pictures go to .cache/vps-shots. PW_CHROMIUM_PATH names another browser than Playwright's.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

import { chromium, expect } from "@playwright/test";

import { installFlat, makeClone, turnIntoReleases, deploySecond } from "./full.mjs";
import { Vps, repoRoot, until } from "./vps.mjs";

const FEE = 500;
const SHOTS = `${repoRoot}/.cache/vps-shots`;
const COMPUTER = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

export async function players() {
  const vps = new Vps("upd-players");
  const say = (text) => console.log(`${new Date().toLocaleTimeString("lv")}  ${text}`);
  let browser;
  try {
    await vps.start();
    vps.writeEnv();
    const old = await installFlat(vps, say);
    await turnIntoReleases(vps, say, old);
    const next = await deploySecond(vps, say, makeClone(vps), old, []);
    vps.updater("rollback");
    await until(`${old} runs again`, () => vps.served() === old && vps.file("pending") === null, 120_000);
    mkdirSync(SHOTS, { recursive: true });
    browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH });
    await theUpdate({ vps, say, browser, old, next });
    console.log("The players' run holds.");
  } catch (error) {
    // What everybody saw when it went wrong.
    const pages = browser?.contexts().flatMap((context) => context.pages()) ?? [];
    await Promise.all(pages.map((page, index) => page.screenshot({ path: `${SHOTS}/failed-${index}.png` }).catch(() => undefined)));
    throw error;
  } finally {
    await browser?.close();
    if (process.env.KEEP !== "1") {
      vps.stop();
    }
  }
}

export async function theUpdate({ vps, say, browser, old, next }) {
  const open = opener(browser, vps.siteUrl);
  const anna = await open("anna", COMPUTER, { account: true });
  const ben = await open("ben", PHONE, { account: true });
  const carl = await open("carl", COMPUTER, { account: true });
  const guest = await open("guest", PHONE);
  const solo = await open("solo", COMPUTER);
  const everybody = [anna, ben, carl, guest, solo];
  const before = balances(vps);
  assert.equal(before.length, 3, `three accounts have coins: ${JSON.stringify(before)}`);

  await multiplayerMatch(anna, ben);
  await classicMatch(carl);
  await solo.page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(solo.page.locator(".gameShell")).toBeVisible();
  const paying = balances(vps);
  assert.deepEqual(paying.map(([name, coins]) => [name, coins + FEE]), before, "all three have paid the fee");
  say(`two tables for coins are played, each of the three has paid ${FEE}`);

  // An ordinary release waits, and nobody is told anything.
  vps.updater(`enqueue ${next}`);
  await until("the server lets it wait", () => vps.file("decision")?.phase === "quiet", 15_000);
  await anna.page.waitForTimeout(35_000);
  for (const { name, page } of everybody) assert.equal(await bar(page).count(), 0, `${name} sees no bar`);
  assert.equal(vps.served(), old);
  say(`${next} waits while they play, and no player is told of it`);

  // The same as an emergency: two minutes.
  vps.updater(`enqueue ${next} --emergency`);
  const began = Date.now();
  await Promise.all(everybody.map(({ page }) => expect(bar(page)).toContainText("Update in", { timeout: 45_000 })));
  say(`everybody sees the countdown within ${seconds(began)} s: "${await bar(guest.page).innerText()}"`);
  await shots(everybody, "1-countdown");
  assert.equal(await bar(solo.page).count(), 1);
  for (const { page, name } of everybody) assert.ok(await clearOfBar(page), `${name}: something lies under the bar`);

  for (const player of everybody) player.loads = 0;
  await until("the server restarts", () => vps.served() !== old, 150_000);
  say(`the server restarts ${seconds(began)} s after the emergency came`);
  await anna.page.waitForTimeout(300);
  await shots(everybody, "2-restart");
  await until(`${next} runs`, () => vps.served() === next, 60_000);
  await until("the updater is done", () => vps.file("result")?.outcome === "applied" && vps.file("switching") === null, 60_000);

  for (const { page, name } of [anna, ben]) {
    await expect(page.getByRole("dialog", { name: "Multiplayer" }), name).toContainText("cancelled", { timeout: 30_000 });
  }
  await expect(carl.page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await shots([anna, ben, carl], "3-told");
  say(`anna is told: "${await words(anna)}"; carl is told: "${await words(carl)}"`);

  assert.deepEqual(balances(vps), before, "every coin is back");
  assert.equal(vps.sh(`runuser -u postgres -- psql -tA domino -c "select count(*) from mp_entry_holds"`).stdout, "0");
  say("every coin is back, and no fee is held any more");

  await expect.poll(() => guest.loads, { timeout: 60_000 }).toBe(1);
  await expect(bar(guest.page)).toContainText(`Updated to ${next}`, { timeout: 15_000 });
  await shots([guest], "4-updated");
  await guest.page.getByRole("button", { name: "What's new" }).first().click();
  const news = guest.page.getByRole("dialog", { name: "What's new" });
  await expect(news.getByRole("heading", { name: next, exact: true })).toBeVisible();
  await expect(news.getByRole("listitem").first()).toBeVisible();
  await shots([guest], "4-whats-new");
  say(`"What's new" tells ${await news.getByRole("listitem").count()} things of ${next}`);
  await guest.page.keyboard.press("Escape");
  await anna.page.getByRole("dialog").getByRole("button", { name: "OK" }).click();
  await anna.page.locator(".mpLobbyHeaderActions button").last().click();
  await expect.poll(() => anna.loads, { timeout: 60_000 }).toBe(1);
  await guest.page.waitForTimeout(40_000);
  assert.deepEqual([guest.loads, anna.loads, solo.loads], [1, 1, 0], "the lobby is loaded again once, a game never");
  await expect(solo.page.locator(".gameShell")).toBeVisible();
  await shots(everybody, "5-after");
  say("the lobby was loaded again once, the single player game was not touched");
  assert.deepEqual(everybody.flatMap(({ errors }) => errors), [], "no page error");
}

const bar = (page) => page.locator(".updateBar");
const seconds = (since) => Math.round((Date.now() - since) / 1000);
const words = async ({ page }) => (await page.getByRole("dialog").first().innerText()).replace(/\s+/g, " ");

/** A browser of its own for each player. An account is made through the site itself. */
export function opener(browser, siteUrl) {
  return async (name, viewport, { account = false } = {}) => {
    const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true, reducedMotion: "reduce", locale: "en-GB" });
    const page = await context.newPage();
    const player = { name, page, loads: 0, errors: [] };
    page.on("pageerror", (error) => player.errors.push(`${name}: ${error.message}`));
    page.on("domcontentloaded", () => (player.loads += 1));
    await page.goto(siteUrl);
    if (account) {
      const status = await page.evaluate(async (username) => {
        const password = crypto.randomUUID();
        const headers = { "content-type": "application/json" };
        const answer = await fetch("/auth/register", { method: "POST", headers, body: JSON.stringify({ username, password, email: `${username}@example.com` }) });
        localStorage.setItem("domino-poker-auth-token", (await answer.json()).token);
        return answer.status;
      }, name);
      assert.ok(status < 300, `${name} could not register: ${status}`);
      await page.reload();
    }
    return player;
  };
}

export async function multiplayerMatch(owner, other) {
  await owner.page.getByRole("button", { name: "Multiplayer", exact: true }).first().click();
  await owner.page.getByRole("button", { name: /Create room/ }).first().click();
  const dialog = owner.page.getByRole("dialog");
  await dialog.getByLabel(/entry fee/i).fill(String(FEE));
  await dialog.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(owner.page.getByRole("button", { name: "Fill bots", exact: true })).toBeVisible();

  await other.page.getByRole("button", { name: "Multiplayer", exact: true }).last().click();
  await other.page.getByRole("button", { name: /join/i }).first().click();
  await other.page.getByRole("button", { name: "Choose seat" }).first().click();
  await expect(owner.page.getByText("ben").first()).toBeVisible();
  await owner.page.getByRole("button", { name: "Fill bots", exact: true }).click();
  await owner.page.getByRole("button", { name: "Start", exact: true }).click();
  await Promise.all([owner, other].map(({ page }) => expect(page.locator(".gameShell")).toBeVisible({ timeout: 40_000 })));
}

async function classicMatch({ page }) {
  await page.goto(`${new URL(page.url()).origin}/#classic-rooms`);
  await page.reload();
  await page.getByRole("button", { name: "Create room" }).first().click();
  await page.getByLabel("Entry fee").fill(String(FEE));
  await page.getByRole("button", { name: "Create", exact: true }).click();
  for (const seat of [2, 3, 4]) await page.getByRole("button", { name: `Add a bot at seat ${seat}` }).click();
  await expect(page.locator(".classicHandTile").first()).toBeVisible({ timeout: 40_000 });
}

/** What the books hold, by name. */
function balances(vps) {
  const { stdout } = vps.sh(`runuser -u postgres -- psql -tA -F ' ' domino -c "select u.username, b.balance from coin_balances b join users u on u.id = b.user_id order by 1"`);
  return stdout === "" ? [] : stdout.split("\n").map((line) => line.split(" ")).map(([name, coins]) => [name, Number(coins)]);
}

/** Whether no button that can be seen has its middle under the bar. */
function clearOfBar(page) {
  return page.evaluate(() => {
    const bottom = document.querySelector(".updateBar").getBoundingClientRect().bottom;
    return [...document.querySelectorAll("button")].every((button) => {
      const box = button.getBoundingClientRect();
      return box.width === 0 || box.bottom <= 0 || (box.top + box.bottom) / 2 >= bottom;
    });
  });
}

async function shots(who, step) {
  for (const { name, page } of who) await page.screenshot({ path: `${SHOTS}/${step}-${name}.png` });
}
