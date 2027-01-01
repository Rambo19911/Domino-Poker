import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import type { InvitedFriends, Parcels, PublicKey, social } from "@domino-poker/shared";
import { Client } from "pg";

import { friendTexts } from "../../apps/web/lib/friends/texts";
import { getAppStrings, locales, type Locale } from "../../apps/web/lib/i18n";
import { keyOf } from "../../apps/web/test/publicKey";
import { coveredBy, NOTHING } from "./covered";
import { FIVES_SERVER, FIVES_SERVER_NOTE, serveFrom, startServer, type Running } from "./fives-run";
import { friendsOf, giveLeague, leagueOf, wideWeek } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { THIS_RELEASE } from "./release-before";
import { mockSocial } from "./social-mocks";

// Two people with accounts, each in a browser of their own on the real server. They find each other by name and become
// friends; one waits at a table, the other opens Friends, sees where they are and is at that table with one press,
// or reads why not; and who waits calls the other one, wherever they are.

test.setTimeout(150_000);

test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const FEE = 200;

interface Account {
  readonly name: string;
  readonly token: string;
  readonly key: PublicKey;
}

async function asked<Answer>(token: string | null, path: string, body?: object, port = serverPort): Promise<Answer> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token === null ? newcomer() : { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return (await response.json()) as Answer;
}

async function account(name: string, port = serverPort): Promise<Account> {
  const username = `${name}${randomBytes(3).toString("hex")}`;
  const { token } = await asked<{ token: string }>(null, "/auth/register", { username, password: "Friends-e2e-1234", email: `${username}@example.test` }, port);
  const { user } = await asked<{ user: { publicKey: PublicKey } }>(token, "/auth/me", undefined, port);
  return { name: username, token, key: user.publicKey };
}

async function befriend(one: Account, other: Account, port = serverPort): Promise<void> {
  await asked(one.token, "/friends/ask", { player: other.key }, port);
  await asked(other.token, "/friends/answer", { player: one.key, accept: true }, port);
}

/** Anna, who waits somewhere, and Ben, who is her friend. */
async function twoFriends(port = serverPort): Promise<readonly [Account, Account]> {
  const [anna, ben] = await Promise.all([account("anna", port), account("ben", port)]);
  await befriend(anna, ben, port);
  return [anna, ben];
}

const coinsOf = async ({ token }: Account): Promise<number> => (await asked<{ balance: number }>(token, "/auth/me")).balance;

interface Visit {
  readonly size?: { readonly width: number; readonly height: number };
  readonly address?: string;
  /** The game server's port, where it is not the run's own. */
  readonly server?: number;
}

/** A browser of their own, a guest's if nobody is named; an error on its page fails the test. */
async function visit(browser: Browser, who: Account | null, { size = COMPUTER, address = "/", server }: Visit = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  if (server !== undefined) await serveFrom(context, server);
  if (who !== null) await context.addInitScript((token) => window.localStorage.setItem("domino-poker-auth-token", token), who.token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(address);
  return page;
}

const button = (within: Page | Locator, name: string | RegExp) => within.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) }).filter({ visible: true }).first();
const friendsWindow = (page: Page) => page.locator(".friendsDialog");
const row = (page: Page, { name }: Pick<Account, "name">) => friendsWindow(page).getByRole("listitem").filter({ hasText: name });
const joinOf = (page: Page, who: Pick<Account, "name">) => row(page, who).getByRole("button", { name: `Join ${who.name}`, exact: true });
/** What the player reads where there is no seat for them. */
const told = (page: Page) => page.locator(".mpInviteDialog").getByRole("alert");

async function openFriends(page: Page): Promise<void> {
  await pressUntil(friendsOf(page), friendsWindow(page), 60_000);
}

/** From here on the page hears nothing new of its friends: it still offers a table that is no more what it was. */
async function deafTo(page: Page): Promise<() => void> {
  let isDeaf = false;
  await page.routeWebSocket(/\/ws\/social$/u, (line) => {
    const server = line.connectToServer();
    server.onMessage((message) => (isDeaf ? undefined : line.send(message)));
  });
  await page.reload();
  return () => (isDeaf = true);
}

test.describe("by name", () => {
  const field = (page: Page) => friendsWindow(page).getByRole("textbox", { name: "Exact name of a player" });
  const sign = (page: Page, word: string, { name }: Account) => friendsWindow(page).getByRole("button", { name: `${word} ${name}`, exact: true });
  async function ask(page: Page, { name }: Account): Promise<void> {
    await field(page).fill(name);
    await field(page).press("Enter");
    await expect(friendsWindow(page).getByText(`${name} has been asked`)).toBeVisible();
  }

  /** Both read at the same time that they are friends now, and once that is said each has the other online on the list. */
  async function expectFriends(...both: readonly (readonly [page: Page, friend: Account])[]): Promise<void> {
    await Promise.all(both.map(([page, friend]) => expect(row(page, friend).filter({ hasText: `You and ${friend.name} are friends now` })).toBeVisible()));
    for (const [page, friend] of both) {
      await expect(row(page, friend)).toHaveCount(1, { timeout: 15_000 });
      await expect(row(page, friend).getByRole("img", { name: "Online", exact: true })).toBeVisible();
      await expect(friendsWindow(page)).toContainText("1 of 100 friends");
    }
  }

  test("two people find each other, become friends with one press each, and see each other online", async ({ browser }) => {
    const [anna, ben] = await Promise.all([account("anna"), account("ben")]);
    const annas = await visit(browser, anna);
    const bens = await visit(browser, ben, { size: PHONE });
    await Promise.all([openFriends(annas), openFriends(bens)]);
    await expect(friendsWindow(annas).getByText("No friends here yet")).toBeVisible();

    await ask(bens, anna);
    await expect(row(bens, anna)).toContainText("has not answered yet");
    // A phone's own keyboard takes the lower half of the screen.
    const [said, asked] = [await friendsWindow(bens).getByText(`${anna.name} has been asked`).boundingBox(), await row(bens, anna).boundingBox()];
    expect(Math.max(said!.y + said!.height, asked!.y + asked!.height)).toBeLessThan(PHONE.height / 2);

    await expect(row(annas, ben)).toContainText("wants to be your friend");
    await sign(annas, "Accept", ben).click();
    await expectFriends([annas, ben], [bens, anna]);
  });

  test("who is blocked goes from the list and is never told, and can be let back in", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const annas = await visit(browser, anna);
    const bens = await visit(browser, ben);
    await Promise.all([openFriends(annas), openFriends(bens)]);
    await friendsWindow(annas).getByRole("button", { name: `${ben.name}: more` }).click();
    await annas.getByRole("menuitem", { name: "Block" }).click();
    const question = annas.getByRole("dialog", { name: `Block ${ben.name}?` });
    await expect(question).toContainText("neither of you can write a letter to the other");
    await button(question, "Block").click();
    await expect(row(annas, ben)).toHaveCount(0);
    await expect(row(bens, anna)).toHaveCount(0);

    // As it is with anybody who has not answered.
    await ask(bens, anna);
    await expect(row(bens, anna)).toContainText("has not answered yet");
    await annas.reload();
    await openFriends(annas);
    await expect(friendsWindow(annas).getByText("0 of 100 friends")).toBeVisible();
    await expect(row(annas, ben)).toHaveCount(0);

    await friendsWindow(annas).getByRole("button", { name: "Friends: more" }).click();
    await annas.getByRole("menuitem", { name: "Blocked players" }).click();
    await annas.getByRole("button", { name: `Unblock ${ben.name}` }).click();
    await expect(annas.getByRole("dialog", { name: "Blocked players" })).toHaveCount(0);
    // What was asked meanwhile waits for an answer like any other.
    await expect(row(annas, ben)).toContainText("wants to be your friend");
    await sign(annas, "Accept", ben).click();
    await expectFriends([annas, ben], [bens, anna]);
  });
});

test.describe("by the own link", () => {
  const invited = (page: Page) => friendsWindow(page).getByRole("list", { name: "Inviting friends" }).getByRole("listitem");

  test("who registers by it stands under it at once, and both see what is still to do", async ({ browser }) => {
    const anna = await account("anna");
    const annas = await visit(browser, anna);
    await openFriends(annas);
    await expect(friendsWindow(annas)).toContainText("0 of 3 friends who play");
    await expect(invited(annas)).toHaveCount(0);

    const { code } = await asked<{ code: string }>(anna.token, "/friends");
    const ben = await account("ben");
    await asked(ben.token, "/friends/claim", { code });
    await expect(invited(annas)).toContainText([new RegExp(`${ben.name}.*0 of 5 games.*0 of 3 days.*Online or league`, "su")]);

    const bens = await visit(browser, ben, { size: PHONE });
    await openFriends(bens);
    await expect(friendsWindow(bens)).toContainText(/Play, and\s*10,000\s*coins are yours\s*0 of 5 games\s*0 of 3 days\s*Online or league/u);
    await expect(invited(bens)).toHaveCount(0);

    await invited(annas).getByRole("button", { name: `Profile of ${ben.name}` }).press("Enter");
    const card = annas.getByRole("dialog", { name: ben.name });
    await expect(card).toBeVisible();
    await annas.keyboard.press("Escape");
    // Ben stands in the list of friends too: the keyboard is back at the row the card was opened from.
    await expect(invited(annas).getByRole("button", { name: `Profile of ${ben.name}` })).toBeFocused();
  });

  test("the three marks of a friend stand in one line, in every language", async ({ browser }) => {
    const [games, days] = [{ done: 5, games: 5 }, { done: 3, days: 3 }];
    const answer: InvitedFriends = { invited: [{ player: { u: keyOf("Joao"), name: "Joao", avatar: "avatar-01" }, games: 5, days: 3, online: true, state: "plays" }], played: 0, own: { games: 5, days: 3, online: true } };
    const page = await visit(browser, await account("anna"));
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/friends/invited", async (route) => route.fulfill({ response: await route.fetch(), json: answer }));
    await openFriends(page);
    const marks = friendsWindow(page).locator(".inviteMarks");
    await expect(marks).toHaveCount(2);
    const lines = () => marks.evaluateAll((all) => all.map((each) => new Set([...each.children].map((mark) => mark.getBoundingClientRect().top)).size));
    const broken: string[] = [];
    for (const { code } of locales) {
      const words = friendTexts(code as Locale);
      await marks.evaluateAll((all, texts) => all.forEach((each) => [...each.children].forEach((mark, nth) => (mark.querySelector("svg + span")!.textContent = texts[nth]!))), [words("gamesDone", games), words("daysDone", days), words("onlineDone")]);
      if ((await lines()).some((count) => count !== 1)) broken.push(code);
    }
    expect(broken).toEqual([]);
  });
});

const seats = (page: Page) => page.locator(".mpSeatGrid");

async function openTable(browser: Browser, owner: Account, { fee, isPrivate = false }: { readonly fee?: number; readonly isPrivate?: boolean } = {}): Promise<Page> {
  const page = await visit(browser, owner);
  await pressUntil(button(page, "Multiplayer"), button(page, /Create room/), 60_000);
  await button(page, /Create room/).click();
  const dialog = page.getByRole("dialog");
  if (isPrivate) await dialog.getByRole("radio", { name: /Private/ }).check();
  if (fee !== undefined) await dialog.getByLabel(/Entry fee/).fill(String(fee));
  await dialog.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.getByText("Seats: 1/4")).toBeVisible();
  return page;
}

test.describe("a call to a table", () => {
  const notice = (page: Page) => page.locator('.callNotice[data-state="open"]');
  const answer = (page: Page, word: "Accept" | "Decline", { name }: Account) => notice(page).getByRole("button", { name: `${word} ${name}`, exact: true });
  const callOf = (host: Page, { name }: Account) => host.locator(".callFriends").getByRole("listitem").filter({ hasText: name }).getByRole("button");

  /** Whoever waits at the table calls a friend whose page hears it. */
  async function call(host: Page, friend: Account): Promise<void> {
    if (!(await host.locator(".shareDialog").isVisible())) await button(host, "Invite").click();
    await callOf(host, friend).click();
    await expect(callOf(host, friend)).toHaveText("Called");
  }

  for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`into a private room: one press there and one here, and both sit, on a ${where}`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const page = await visit(browser, ben, { size });
      const host = await openTable(browser, anna, { isPrivate: true });
      await call(host, ben);
      await expect(notice(page)).toContainText(anna.name);
      await answer(page, "Accept", anna).click();
      await expect(seats(page).getByText(anna.name)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText("Seats: 2/4")).toBeVisible();
      await expect(notice(page)).toHaveCount(0);
      // Who sits at a table is not called to it.
      await expect(callOf(host, ben)).toHaveCount(0);
    });

  test("is read while it is on its way, and is a plain word under the hand that has pressed it", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    await visit(browser, ben);
    const host = await openTable(browser, anna);
    let goOn = (): void => undefined;
    const held = new Promise<void>((resolve) => (goOn = resolve));
    await host.route((url) => Number(url.port) === serverPort && url.pathname === "/friends/call", async (route) => {
      await held;
      await route.continue();
    });
    await button(host, "Invite").click();
    const press = callOf(host, ben);
    const ground = () => press.evaluate((element) => getComputedStyle(element).backgroundColor);
    await expect(press).toBeVisible();
    const before = await ground();
    await press.click();
    await host.mouse.move(0, 0);
    // As long as this the line has to be slow before it is seen that the press is on its way.
    await expect(press).toHaveCSS("opacity", "0.5");
    expect(await ground()).toBe(before);
    await press.hover();
    goOn();
    await expect(press).toHaveText("Called");
    await expect.poll(ground).toBe("rgba(0, 0, 0, 0)");
  });

  test("goes when the match begins, the notice and the row in Friends alike", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const page = await visit(browser, ben);
    const host = await openTable(browser, anna, { isPrivate: true });
    await call(host, ben);
    await expect(notice(page)).toBeVisible();
    await openFriends(page);
    const calling = friendsWindow(page).locator(".friendsCalls");
    await expect(calling.getByRole("button", { name: `Join ${anna.name} calls you to a table`, exact: true })).toBeVisible();
    await expect(friendsWindow(page).getByRole("listitem").first()).toContainText("calls you to a table");
    await expect(notice(page), "the row says it").toBeHidden();
    await host.locator(".shareDialog").getByRole("button", { name: "Close" }).click();
    await button(host, "Fill bots").click();
    await button(host, "Start").click();
    await expect(calling).toHaveCount(0, { timeout: 30_000 });
    await friendsWindow(page).getByRole("button", { name: "Close" }).click();
    await expect(notice(page)).toHaveCount(0);
  });

  test("what a friend wants is read to its end on the narrowest phone, and no name lies under a sign, in every language", async ({ browser }) => {
    const [calls, asks] = [{ u: keyOf("Calls"), name: "Maximilian_Grosswald", avatar: "avatar-01" }, { u: keyOf("Asks"), name: "Another_Long_Name_20", avatar: "avatar-02" }];
    const page = await visit(browser, await account("anna"), { size: { width: 360, height: 740 } });
    const social = await mockSocial(page);
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/friends", async (route) => route.fulfill({ response: await route.fetch(), json: { friends: [calls], asked: [], asking: [asks], blocked: [], code: "K7QM2X" } }));
    await page.reload();
    await openFriends(page);
    await expect.poll(() => social.sent.length).toBeGreaterThan(0);
    social.tell({ type: "SOCIAL_CALL", player: calls, code: "ABCD2345", over: false });
    const [callRow, askRow] = [friendsWindow(page).locator(".callRow"), friendsWindow(page).locator(".friendsAsks .personRow")];
    await expect(callRow).toBeVisible();
    await expect(askRow).toBeVisible();
    const broken: string[] = [];
    for (const { code } of locales) {
      const words = friendTexts(code as Locale);
      await callRow.evaluate((row, [said, join]) => {
        row.querySelector("b")!.textContent = said!;
        row.querySelector(".uiButton")!.textContent = join!;
      }, [words("callsYou", { name: calls.name }), getAppStrings(code as Locale).mpJoin]);
      const { between, lines } = await callRow.evaluate((row, name) => {
        const said = row.querySelector("b")!.firstChild as Text;
        const range = document.createRange();
        range.selectNodeContents(said);
        const right = Math.max(...[...range.getClientRects()].map((line) => line.right));
        const start = said.data.indexOf(name);
        range.setStart(said, start);
        range.setEnd(said, start + name.length);
        return { between: row.querySelector(".yesNo svg")!.getBoundingClientRect().left - right, lines: range.getClientRects().length };
      }, calls.name);
      if (between < 2) broken.push(`${code}: the name is ${Math.round(-between)} px under the sign`);
      if (lines > 1) broken.push(`${code}: the name is broken`);
      const isCut = await askRow.locator("small > span").evaluate((line, said) => {
        line.textContent = said;
        return line.scrollWidth > line.clientWidth && getComputedStyle(line).overflowX !== "visible";
      }, words("wantsToBe"));
      if (isCut) broken.push(`${code}: ${words("wantsToBe")}`);
    }
    expect(broken).toEqual([]);
  });

  test("over a game against bots leaves that game alone until the player gives it up", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const page = await visit(browser, ben);
    const game = page.locator(".gameShell");
    await pressUntil(button(page, "Play"), game, 60_000);
    await expect(page.locator(".bidDialog")).toBeVisible({ timeout: 60_000 });
    const host = await openTable(browser, anna);
    await call(host, ben);
    await expect(notice(page)).toBeVisible();
    expect(await coveredBy(notice(page))).toEqual(NOTHING);
    await answer(page, "Accept", anna).click();
    const question = page.getByRole("dialog", { name: "Exit" });
    await expect(question).toBeVisible();
    await expect(game).toBeVisible();
    await question.getByRole("button", { name: "Exit" }).click();
    await expect(seats(page).getByText(anna.name)).toBeVisible({ timeout: 30_000 });
  });

  for (const [width, height] of [[1100, 800], [1366, 768], [1920, 1080], [390, 844]] as const)
    test(`covers nothing that is pressed at ${width}x${height}, with and without gifts that wait`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const carl = await account("carl");
      await befriend(anna, carl);
      const host = await openTable(browser, anna, { isPrivate: true });
      for (const [gifts, friend] of [[0, ben], [8, carl]] as const) {
        const page = await visit(browser, friend, { size: { width, height } });
        const waiting: Parcels = { parcels: Array.from({ length: gifts }, (_, nth) => ({ ref: `gift-${nth}`, kind: "club", coins: 25_000, item: null, why: { of: "bonusCame", name: `Friend_${nth}` } })) };
        await page.route((url) => Number(url.port) === serverPort && url.pathname === "/parcels", (route) => (route.request().method() === "GET" ? route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: waiting }) : route.fallback()));
        await giveLeague(page, wideWeek());
        await page.reload();
        await expect(leagueOf(page)).toHaveCount(1, { timeout: 60_000 });
        // Its line is open: it knows of Anna.
        await expect(friendsOf(page).locator(".friendsOnline")).toBeVisible({ timeout: 60_000 });
        if (gifts > 0) await expect(page.locator('.parcel[data-state="waiting"]').first()).toBeVisible();
        await call(host, friend);
        await expect(notice(page)).toBeVisible();
        await expect.poll(() => coveredBy(notice(page)), `${gifts} gifts`).toEqual(NOTHING);
        await pressUntil(button(page, "Multiplayer"), button(page, /Create room/), 20_000);
        expect(await coveredBy(notice(page)), "in the rooms").toEqual(NOTHING);
        await answer(page, "Decline", anna).click();
        await expect(notice(page)).toHaveCount(0);
        await page.context().close();
      }
    });
});

test.describe("Domino Poker", () => {
  for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`one press leads to the friend's table, on a ${where}`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const page = await visit(browser, ben, { size });
      await openFriends(page);
      await expect(row(page, anna)).toContainText("Offline");
      const host = await openTable(browser, anna);
      await expect(row(page, anna)).toContainText("Domino Poker, 1 of 4");
      await joinOf(page, anna).click();
      await expect(seats(page).getByText(anna.name)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText("Seats: 2/4")).toBeVisible();
      await expect(seats(host).getByText(ben.name)).toBeVisible();
    });

  test("a friend in a private room is only said to be in one", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const page = await visit(browser, ben);
    await openFriends(page);
    const host = await openTable(browser, anna, { isPrivate: true });
    await button(host, "Fill bots").click();
    await button(host, "Start").click();
    await expect(row(page, anna)).toContainText("In a private room", { timeout: 30_000 });
    await expect(joinOf(page, anna)).toHaveCount(0);
  });

  test("a table with an entry fee is shown, and paid by the press on a seat of it", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const had = await coinsOf(ben);
    const host = await openTable(browser, anna, { fee: FEE });
    const page = await visit(browser, ben);
    await openFriends(page);
    await joinOf(page, anna).click();
    await expect(page.getByText(`Entry fee (gold): ${FEE}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(host.getByText("Seats: 1/4")).toBeVisible();
    expect(await coinsOf(ben)).toBe(had);
    await button(page, "Choose seat").click();
    await expect(host.getByText("Seats: 2/4")).toBeVisible();
    expect(await coinsOf(ben)).toBe(had - FEE);
  });

  test("who comes when the last seat is taken reads so, and may look for another table", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const host = await openTable(browser, anna);
    await button(host, "Invite").click();
    const link = await host.getByRole("textbox", { name: "Link to this table" }).inputValue();
    const page = await visit(browser, ben);
    const hearNoMore = await deafTo(page);
    await openFriends(page);
    await expect(joinOf(page, anna)).toBeVisible();
    hearNoMore();
    for (const taken of [2, 3, 4]) {
      await visit(browser, null, { address: new URL(link).pathname });
      await expect(host.getByText(`Seats: ${taken}/4`)).toBeVisible({ timeout: 60_000 });
    }
    await joinOf(page, anna).click();
    await expect(told(page)).toHaveText("This table is full.", { timeout: 30_000 });
    await button(page, "Open rooms").click();
    await expect(button(page, /Create room/)).toBeVisible();
  });

  test("who comes when the game has begun reads so", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const host = await openTable(browser, anna);
    const page = await visit(browser, ben);
    const hearNoMore = await deafTo(page);
    await openFriends(page);
    await expect(joinOf(page, anna)).toBeVisible();
    hearNoMore();
    await button(host, "Fill bots").click();
    await button(host, "Start").click();
    await expect(host.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
    await joinOf(page, anna).click();
    await expect(told(page)).toHaveText("The game at this table has already begun.", { timeout: 30_000 });
  });

  for (const fee of [0, FEE])
    test(`a table for ${fee} coins that is gone by the press leads on to a game with bots`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openTable(browser, anna, { fee });
      const page = await visit(browser, ben);
      const hearNoMore = await deafTo(page);
      await openFriends(page);
      await expect(joinOf(page, anna)).toBeVisible();
      hearNoMore();
      await button(host, "Delete room").click();
      await button(host.getByRole("dialog"), "Delete room").click();
      await expect(button(host, /Create room/)).toBeVisible();
      await joinOf(page, anna).click();
      await expect(told(page)).toHaveText("This table no longer exists.", { timeout: 30_000 });
      await button(page, "Play against bots").click();
      await expect(page.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
    });
});

for (const [game, address] of [["Classic Domino", "/#classic-rooms"], ["All Fives", "/#fives-rooms"]] as const)
  test.describe(game, () => {
    test.skip(!FIVES_SERVER, FIVES_SERVER_NOTE);
    const leave = (page: Page) => page.getByRole("button", { name: "Leave room" });

    async function openRoom(browser: Browser, owner: Account, fee: number, server?: number): Promise<Page> {
      const page = await visit(browser, owner, { address, ...(server === undefined ? {} : { server }) });
      await pressUntil(button(page, "Create room"), page.getByLabel("Entry fee"), 60_000);
      await page.getByLabel("Entry fee").fill(String(fee));
      await button(page, "Create").click();
      await expect(page.getByText("Waiting for 3 more players")).toBeVisible();
      return page;
    }

    test("one press leads to a seat in the friend's room", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openRoom(browser, anna, 0);
      const page = await visit(browser, ben);
      await openFriends(page);
      await expect(row(page, anna)).toContainText(`${game}, 1 of 4`);
      await joinOf(page, anna).click();
      await expect(leave(page)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText("Waiting for 2 more players")).toBeVisible();
    });

    test("a room with an entry fee is shown, and paid by the press on a seat of it", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const had = await coinsOf(ben);
      const host = await openRoom(browser, anna, FEE);
      const page = await visit(browser, ben, { size: PHONE });
      await openFriends(page);
      await joinOf(page, anna).click();
      const seat = button(page, "Sit at seat 2");
      await expect(seat).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(host.getByText("Waiting for 3 more players")).toBeVisible();
      expect(await coinsOf(ben)).toBe(had);
      await seat.click();
      await expect(leave(page)).toBeVisible();
      await expect.poll(() => coinsOf(ben)).toBe(had - FEE);
    });

    test("who comes when somebody took a seat gets another, and reads it when none is left or the room is gone", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openRoom(browser, anna, 0);
      const page = await visit(browser, ben);
      const hearNoMore = await deafTo(page);
      await openFriends(page);
      await expect(joinOf(page, anna)).toBeVisible();
      hearNoMore();
      for (const seat of [2, 3, 4]) await button(host, `Add a bot at seat ${seat}`).click();
      await joinOf(page, anna).click();
      await expect(told(page)).toHaveText(/This table is full\.|has already begun\./u, { timeout: 30_000 });
      await button(page, "Open rooms").click();
      await expect(button(page, "Create room")).toBeVisible();

      const [clara, dan] = await twoFriends();
      const second = await openRoom(browser, clara, 0);
      const late = await visit(browser, dan);
      const hearNothing = await deafTo(late);
      await openFriends(late);
      await expect(joinOf(late, clara)).toBeVisible();
      hearNothing();
      await button(second, "Close room").click();
      await second.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
      await expect(button(second, "Create room")).toBeVisible();
      await joinOf(late, clara).click();
      await expect(told(late)).toHaveText("This table no longer exists.", { timeout: 30_000 });
    });

    test("while an update comes no table is offered, and who was faster than that reads when games start again", async ({ browser }) => {
      const files = mkdtempSync(join(tmpdir(), "domino-friends-update-"));
      // The server that is started takes this process's environment.
      process.env.UPDATE_DIR = files;
      let server: Running | undefined;
      try {
        server = await startServer(THIS_RELEASE, await newDatabase());
        delete process.env.UPDATE_DIR;
        const { port } = server;
        const [anna, ben] = await twoFriends(port);
        await openRoom(browser, anna, 0, port);
        const [quick, slow] = [await visit(browser, ben, { server: port }), await visit(browser, ben, { server: port })];
        const hearNoMore = await deafTo(quick);
        for (const page of [quick, slow]) {
          await openFriends(page);
          await expect(joinOf(page, anna)).toBeVisible();
        }
        hearNoMore();
        writeFileSync(join(files, "pending.json"), JSON.stringify({ id: "next", version: "99.0", emergency: true, builtAt: Date.now(), firstPendingAt: Date.now() }));
        await expect(row(slow, anna)).toContainText(`${game}, 1 of 4`);
        await expect(joinOf(slow, anna)).toHaveCount(0, { timeout: 20_000 });
        await joinOf(quick, anna).click();
        await expect(told(quick)).toHaveText("New games start after the update.", { timeout: 30_000 });
      } finally {
        delete process.env.UPDATE_DIR;
        await server?.kill();
        rmSync(files, { recursive: true, force: true });
      }
    });
  });

test.describe("a hundred friends", () => {
  const people = Array.from({ length: 100 }, (_, nth): social.Person => {
    const name = `Friend_${String(nth + 1).padStart(3, "0")}`;
    return { u: keyOf(name), name, avatar: `avatar-${String((nth % 24) + 1).padStart(2, "0")}` };
  });
  const [last, shown] = [people[99]!, people[50]!];
  const comes = ({ u }: social.Person): social.ServerMessage => ({ type: "SOCIAL_PRESENCE", changes: [{ u, friend: true, online: true, place: null }] });

  async function listOf(browser: Browser, size: { readonly width: number; readonly height: number }) {
    const page = await visit(browser, await account("ben"), { size });
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/friends", async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...((await answer.json()) as object), friends: people } });
    });
    const line = await mockSocial(page);
    await page.reload();
    await openFriends(page);
    await expect(friendsWindow(page).getByRole("listitem")).toHaveCount(100);
    return { page, line };
  }

  for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`the row under the hand stays there while friends come online, on a ${where}`, async ({ browser }) => {
      const { page, line } = await listOf(browser, size);
      await row(page, shown).scrollIntoViewIfNeeded();
      const at = (await row(page, shown).boundingBox())!;
      await page.mouse.move(at.x + 60, at.y + at.height / 2);
      await page.mouse.down();
      line.tell(comes(last));
      await expect(row(page, last).getByRole("img", { name: "Online", exact: true })).toHaveCount(1);
      await page.waitForTimeout(1_500);
      expect((await row(page, shown).boundingBox())!.y).toBe(at.y);
      await page.mouse.up();
      await expect(page.getByRole("dialog", { name: shown.name })).toBeVisible();
      // The card asks for the lists too, and the test is over before that is answered.
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });

  test("the menu of a row at the foot of the list is whole in the window", async ({ browser }) => {
    const { page } = await listOf(browser, COMPUTER);
    const foot = await friendsWindow(page).locator(".friendsRows").evaluate((rows) => rows.getBoundingClientRect().bottom);
    const tops = await friendsWindow(page).getByRole("listitem").evaluateAll((all) => all.map((each) => each.getBoundingClientRect().bottom));
    const lowest = tops.filter((bottom) => bottom < foot - 20).length - 1;
    await friendsWindow(page).getByRole("listitem").nth(lowest).getByRole("button", { name: /: more$/u }).click();
    const [menu, room, more] = [(await page.getByRole("menu").boundingBox())!, (await friendsWindow(page).boundingBox())!, (await page.locator('[aria-expanded="true"]').boundingBox())!];
    expect(menu.y + menu.height).toBeLessThanOrEqual(more.y);
    expect(menu.y).toBeGreaterThan(room.y);
    await page.getByRole("menuitem", { name: "Remove" }).click({ trial: true });
  });

  test("the keyboard stays on its friend, in sight, when the list has another order", async ({ browser }) => {
    const { page, line } = await listOf(browser, COMPUTER);
    const opener = row(page, shown).getByRole("button").first();
    await friendsWindow(page).getByRole("button", { name: "Close" }).focus();
    for (let nth = 0; nth < 200 && !(await opener.evaluate((one) => one === document.activeElement)); nth += 1) await page.keyboard.press("Tab");
    await expect(opener).toBeFocused();
    line.tell(comes(shown));
    await expect(friendsWindow(page).getByRole("listitem").first()).toContainText(shown.name);
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport();
    line.tell({ type: "SOCIAL_PRESENCE", changes: [{ u: shown.u, friend: true, online: false, seenAt: null }] });
    await expect(friendsWindow(page).getByRole("listitem").nth(50)).toContainText(shown.name);
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport();
  });
});

/** A new database beside the run's own, which the run's server is on. */
async function newDatabase(): Promise<string> {
  const address = new URL(process.env.E2E_DATABASE_URL!);
  const client = new Client({ connectionString: address.href });
  await client.connect();
  const name = `friends_${randomBytes(4).toString("hex")}`;
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  address.pathname = `/${name}`;
  return address.href;
}
