import { randomBytes } from "node:crypto";

import { INVITE_COINS, type FriendLists, type SwitchKey } from "@domino-poker/shared";
import { expect, type Browser, type Page } from "@playwright/test";

import { friendsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// The one way new people come to the game by themselves: a stranger presses a friend's link, plays without an account,
// creates one, and is that friend's friend with a gift to open. All of it on the real server, each in their own browser.

test.setTimeout(240_000);
test.use({ contextOptions: { reducedMotion: "no-preference" } });

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
/** What every new account has. */
const START = 5_000;

async function asked<Answer>(path: string, token: string | null, body?: object): Promise<Answer> {
  const response = await fetch(`${serverOrigin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token === null ? newcomer() : { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return (await response.json()) as Answer;
}

const nameFor = (who: string): string => `${who}${randomBytes(3).toString("hex")}`;
const formOf = (username: string) => ({ username, password: "Personal-link-e2e-1", email: `${username}@example.test` });

interface Account {
  readonly name: string;
  readonly token: string;
  /** Of their own link. */
  readonly code: string;
}
async function account(who: string): Promise<Account> {
  const name = nameFor(who);
  const { token } = await asked<{ token: string }>("/auth/register", null, formOf(name));
  const { code } = await asked<FriendLists>("/friends", token);
  return { name, token, code: code! };
}

/** A browser of their own; an error on its page fails the test. */
async function visit(browser: Browser, { size = COMPUTER, token }: { readonly size?: { readonly width: number; readonly height: number }; readonly token?: string } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: size });
  if (token !== undefined) await context.addInitScript((kept) => window.localStorage.setItem("domino-poker-auth-token", kept), token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  return page;
}
test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

/** A press on a link in a message. */
async function pressLink(page: Page, address: string): Promise<void> {
  await page.goto("/robots.txt");
  await page.setContent(`<a href="${address}">Come and play</a>`);
  await page.getByRole("link").click();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) }).filter({ visible: true }).first();
/** The start of a game against bots: a phone's button says more. */
const play = (page: Page) => page.locator(".playButton:not(.multiplayerButton), .compactPlayButton").filter({ visible: true });
const signIn = (page: Page) => page.getByRole("dialog", { name: "Account" });
const linkWindow = (page: Page) => page.locator(".linkDialog");
const gift = (page: Page) => page.locator(".parcelPlace[data-place] > .parcel");
const purse = async (page: Page): Promise<number> => Number((await page.locator(".lobbyProfileBalance").getAttribute("aria-label"))!.replace(/\D/gu, ""));

/** Answers what the game asks until its last window is there: the result, with a button that leads out of the game. */
async function playToEnd(page: Page): Promise<void> {
  const end = page.locator(".finalScores");
  // A window over the table is answered before a tile under it.
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled, .summaryDialog:has(table) .primaryButton").first();
  const tile = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  await expect(async () => {
    if ((await end.count()) === 0) await ((await question.count()) > 0 ? question : tile).click({ timeout: 250 }).catch(() => undefined);
    expect(await end.count()).toBeGreaterThan(0);
  }).toPass({ timeout: 150_000, intervals: [100] });
}

/** The guest reads whom they came to and what waits, and creates the account there. */
async function register(page: Page, friend: Account): Promise<{ readonly name: string; readonly token: string }> {
  await expect(signIn(page)).toContainText(`Create an account to be friends with ${friend.name}`);
  await expect(signIn(page)).toContainText("A gift of 5,000 coins waits for you in the lobby");
  const { username, password, email } = formOf(nameFor("rita"));
  await signIn(page).getByRole("textbox", { name: "Username" }).fill(username);
  await signIn(page).locator("input[type=password]").fill(password);
  await signIn(page).getByRole("textbox", { name: "Email" }).fill(email);
  await page.keyboard.press("Enter");
  await expect(signIn(page)).toHaveCount(0);
  return { name: username, token: (await page.evaluate(() => localStorage.getItem("domino-poker-auth-token")))! };
}

/** One friend, the coins every new account has, and a gift that stirs: its coins are there once it has been opened. */
async function expectFriendAndGift(page: Page, friend: Account, { token }: { readonly token: string }): Promise<void> {
  await expect(linkWindow(page)).toContainText(`You and ${friend.name} are friends now`);
  await expect(linkWindow(page)).toContainText("A gift of 5,000 coins waits for you in the lobby");
  await linkWindow(page).getByRole("button", { name: "OK" }).click();
  await expect(linkWindow(page)).toHaveCount(0);
  expect((await asked<FriendLists>("/friends", token)).friends.map(({ name }) => name)).toEqual([friend.name]);
  const backFromMultiplayer = page.locator(".mpExitButton");
  if (await backFromMultiplayer.isVisible()) await backFromMultiplayer.click();

  await expect(gift(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(gift(page)).toBeEnabled({ timeout: 20_000 });
  await expect(gift(page)).toHaveAttribute("aria-label", `Open your reward: ${friend.name} invited you`);
  expect(await purse(page)).toBe(START);
  const drawn = () => gift(page).evaluate((box) => (box.querySelector("canvas") ?? (document.querySelector(".lobbyParcels canvas") as HTMLCanvasElement)).toDataURL());
  const atRest = await drawn();
  await expect.poll(async () => (await drawn()) === atRest, { timeout: 30_000, intervals: [50] }).toBe(false);

  await gift(page).click({ force: true });
  await expect(page.locator(".lobbyParcels [role=status]").filter({ hasText: /./u })).toHaveText(`+5,000. ${friend.name} invited you`, { timeout: 15_000 });
  await expect.poll(() => purse(page), { timeout: 20_000 }).toBe(START + INVITE_COINS.joined);
  expect((await asked<{ balance: number }>("/auth/me", token)).balance).toBe(START + INVITE_COINS.joined);
}

for (const [device, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
  test(`a stranger comes by a friend's own link, plays, and is that friend's friend with a gift, on a ${device}`, async ({ browser }) => {
    const joao = await account("joao");
    const page = await visit(browser, { size });
    await pressLink(page, `/i/${joao.code}`);
    await expect(play(page)).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // A game that is left is no game.
    await pressUntil(play(page), page.locator(".bidDialog"), 60_000);
    await page.locator(".bidDialog .bidButton").first().click();
    await button(page, "Exit").click();
    await page.locator(".exitDialog").getByRole("button", { name: "Exit" }).click();
    await expect(play(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    for (let rounds = 7; rounds > 1; rounds--) await button(page, "Decrease rounds").click();
    await play(page).click();
    await playToEnd(page);
    await expect(signIn(page)).toHaveCount(0);
    await page.locator(".summaryDialog .primaryButton").click();

    const rita = await register(page, joao);
    await expectFriendAndGift(page, joao, rita);

    // The page that is loaded again has nothing more to say.
    await page.reload();
    await expect(page.locator(".lobbyProfileBalance")).toBeVisible({ timeout: 40_000 });
    await friendsOf(page).click();
    await expect(page.locator(".friendsDialog").getByRole("listitem")).toContainText(joao.name);
    await expect(linkWindow(page)).toHaveCount(0);
  });

test("a stranger comes by the link to a friend's table, plays there, and is that friend's friend with a gift", async ({ browser }) => {
  const joao = await account("joao");
  const host = await visit(browser, { token: joao.token });
  await host.goto("/");
  await pressUntil(button(host, "Multiplayer"), button(host, /Create room/), 60_000);
  await button(host, /Create room/).click();
  const making = host.getByRole("dialog");
  await making.getByLabel("Rounds").fill("1");
  await making.getByRole("button", { name: "Create room", exact: true }).click();
  const code = await host.locator(".mpRoomCodePanel strong").innerText();

  const page = await visit(browser);
  await pressLink(page, `/j/${code}/${joao.code}`);
  await expect(host.getByText("Seats: 2/4")).toBeVisible({ timeout: 60_000 });
  await button(host, "Fill bots").click();
  await button(host, "Start").click();
  await Promise.all([playToEnd(host), playToEnd(page)]);
  await expect(signIn(page)).toHaveCount(0);
  await page.locator(".summaryDialog .primaryButton").click();

  const rita = await register(page, joao);
  await expectFriendAndGift(page, joao, rita);
});

test("who has an account is asked before anything happens, and reads what came of a yes", async ({ browser }) => {
  // Ana came by somebody else's link: by this one she can only ask.
  const [joao, other] = [await account("joao"), await account("other")];
  const ana = await account("ana");
  await asked("/friends/claim", ana.token, { code: other.code });
  const page = await visit(browser, { token: ana.token });
  await pressLink(page, `/i/${joao.code}`);
  await expect(linkWindow(page)).toContainText(`Add ${joao.name} as a friend?`, { timeout: 60_000 });
  const askers = async () => (await asked<FriendLists>("/friends", joao.token)).asking.map(({ name }) => name);
  expect(await askers()).toEqual([]);

  await linkWindow(page).getByRole("button", { name: "Cancel" }).click();
  await expect(linkWindow(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".lobbySlotsButton")).toBeVisible({ timeout: 40_000 });
  await expect(linkWindow(page)).toHaveCount(0);
  expect(await askers()).toEqual([]);

  await pressLink(page, `/i/${joao.code}`);
  await linkWindow(page).getByRole("button", { name: "Add friend" }).click({ timeout: 60_000 });
  await expect(linkWindow(page)).toContainText(`${joao.name} has been asked`);
  expect(await askers()).toEqual([ana.name]);
  await linkWindow(page).getByRole("button", { name: "OK" }).click();

  await pressLink(page, `/i/${ana.code}`);
  await expect(linkWindow(page)).toContainText("This is your own link", { timeout: 60_000 });
});

test("no coins are promised while the bonus is switched off", async ({ browser }) => {
  const joao = await account("joao");
  const page = await visit(browser);
  const off: readonly SwitchKey[] = ["inviteBonus"];
  await page.route((url) => Number(url.port) === serverPort && url.pathname === "/switches", (route) => route.fulfill({ json: { off }, headers: { "access-control-allow-origin": "*" } }));
  await pressLink(page, `/i/${joao.code}`);
  await pressUntil(friendsOf(page), signIn(page), 60_000);
  await expect(signIn(page)).toContainText(`Create an account to be friends with ${joao.name}`);
  await expect(signIn(page)).not.toContainText("5,000");
});
