import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";

// Classic Domino's open rooms with real browsers on the real server (its Classic on,
// on PostgreSQL): an owner on a computer creates a room; a player on a phone and a
// guest find it in their lists and sit; a watcher on a phone sees the table without
// any hand; a bot fills the last seat; the room counts down and the match is played
// to its end by clicking; the owner plays again; the guest leaves during the
// rematch's countdown; the owner closes the room, and the others are told why. No
// page is reloaded. And a room for coins: two people and two bots play it out, and
// what the result tells each of them they won is what the server's books then hold.
// And an owner who leaves the match: a bot plays their seat, the one who stays sees
// the match's result with no owner to wait for, and the room closes by itself (J14).
// A bot's circle at the table holds the robot of the rooms' list, clear of its name.
// And two people whose tiles are of different materials: the line shows each tile in what
// the one who played it chose, on both screens, to one who comes halfway and after a reload.
// Run with CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts).
//
// The server lets one address register five accounts an hour, for the whole run: these
// tests share three, and the owner who leaves plays with a guest for that reason.

test.skip(!CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CLASSIC_RUN_NOTE}, and E2E_DATABASE_URL for the server's rooms`);
test.setTimeout(12 * 60_000);

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
const COMPUTER = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const suffix = `${Date.now()}`.slice(-6);

interface Account {
  readonly name: string;
  readonly token: string;
}

/** The accounts made so far: a test that names one again plays with the same. */
const accounts = new Map<string, Account>();

async function account(request: import("@playwright/test").APIRequestContext, name: string): Promise<Account> {
  const known = accounts.get(name);
  if (known !== undefined) return known;
  const username = `${name}${suffix}`;
  const response = await request.post(`${serverOrigin}/auth/register`, {
    headers: newcomer(),
    data: { username, password: "Classic-e2e-1234", email: `${username}@example.com` }
  });
  expect(response.ok(), `register failed: ${response.status()} ${await response.text()}`).toBe(true);
  const made: Account = { name: username, token: ((await response.json()) as { token: string }).token };
  accounts.set(name, made);
  return made;
}

/** A browser of its own at a size, signed in or a guest, on the rooms' lobby; page errors fail the test. */
async function player(browser: Browser, size: { width: number; height: number }, token: string | null): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  if (token !== null) await context.addInitScript(([key, value]) => window.localStorage.setItem(key!, value!), [AUTH_TOKEN_STORAGE_KEY, token]);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/#classic-rooms");
  await expect(page.getByRole("heading", { name: "Classic Domino" })).toBeVisible();
  return page;
}

/** Plays the first tile that fits, at the first end offered, when it is this page's turn. */
async function playIfMyTurn(page: Page): Promise<void> {
  if ((await page.getByText("Your turn").count()) === 0) return;
  const tile = page.locator(".classicHand button:not([disabled])").first();
  if ((await tile.count()) === 0) return;
  await tile.click({ timeout: 2_000 }).catch(() => undefined);
  const end = page.getByRole("button", { name: /Place at the (left|right) end/ }).first();
  if ((await end.count()) > 0) await end.click({ timeout: 2_000 }).catch(() => undefined);
}

/** An account's coins as the server's books have them. */
async function coinsOf(request: import("@playwright/test").APIRequestContext, token: string): Promise<number> {
  const response = await request.get(`${serverOrigin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.ok(), `me failed: ${response.status()}`).toBe(true);
  return ((await response.json()) as { balance: number }).balance;
}

const amount = (text: string | null | undefined): number => Number((text ?? "").replace(/\D/gu, ""));

/** What a page's result says of the coins: each named row's payout, what nobody was paid, and what it tells the player they won. */
async function moneyShown(page: Page): Promise<{ rows: Record<string, number>; burned: number; won: number }> {
  const result = page.locator(".classicResult");
  const rows = await result.locator(".finalScores > div").evaluateAll((all) => all.map((row) => [row.querySelector("dt")?.textContent ?? "", row.querySelector(".classicPaid .srOnly")?.textContent ?? ""] as const));
  const burned = result.getByText(/^Paid to no one: /);
  const won = result.getByText(/^You won [\d,]+ coins?\.$/);
  if ((await won.count()) === 0) await expect(result.getByText("You won no coins this time.")).toBeVisible();
  return {
    rows: Object.fromEntries(rows.map(([name, coins]) => [name, amount(coins)])),
    burned: (await burned.count()) === 0 ? 0 : amount((await burned.textContent())!.split(".")[0]),
    won: (await won.count()) === 0 ? 0 : amount(await won.textContent())
  };
}

test("two people play a room for coins: the result tells each what they were paid, and the books hold exactly that", async ({ browser, request }) => {
  const FEE = 100;
  const anna = await account(request, "anna");
  const ben = await account(request, "ben");
  const before = { anna: await coinsOf(request, anna.token), ben: await coinsOf(request, ben.token) };
  expect(Math.min(before.anna, before.ben), "both can pay the fee").toBeGreaterThanOrEqual(FEE);

  const owner = await player(browser, COMPUTER, anna.token);
  const phone = await player(browser, PHONE, ben.token);

  // The owner creates a room to 50 with a fee; the other sits; bots take the two seats left.
  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "50", exact: true }).click();
  await owner.getByLabel("Entry fee").fill(String(FEE));
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();
  await phone.getByRole("listitem", { name: `${anna.name}'s room` }).getByRole("button", { name: "Sit at seat 2" }).click();
  await expect(phone.getByRole("button", { name: "Leave room" })).toBeVisible();
  await owner.getByRole("button", { name: "Add a bot at seat 3" }).click();
  await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
  for (const page of [owner, phone]) await expect(page.getByText(/Starts in \d+/)).toBeVisible();

  // The question before leaving uses the phone's width, as every dialog of the game: it is no narrow column in the middle.
  await phone.getByRole("button", { name: "Leave room" }).click();
  const question = phone.getByRole("dialog", { name: "Leave the room?" });
  await expect.poll(async () => (await question.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(PHONE.width * 0.88);
  const box = (await question.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width - 8);
  await question.getByRole("button", { name: "Stay" }).click();
  await expect(question).toHaveCount(0);

  // The match, played by clicking, to its result on both screens.
  const deadline = Date.now() + 8 * 60_000;
  while ((await owner.locator(".classicResult").count()) === 0 || (await phone.locator(".classicResult").count()) === 0) {
    expect(Date.now(), "the match ended in time").toBeLessThan(deadline);
    for (const page of [owner, phone]) await playIfMyTurn(page);
    for (const page of [owner, phone]) {
      const see = page.getByRole("button", { name: "See the result" });
      if ((await see.count()) > 0) await see.click({ timeout: 2_000 }).catch(() => undefined);
    }
    await owner.waitForTimeout(300);
  }

  // Both are shown the same payouts, seat by seat; with what nobody was paid they are the pot of the two fees.
  const [annaSees, benSees] = [await moneyShown(owner), await moneyShown(phone)];
  expect(benSees.rows).toEqual(annaSees.rows);
  expect(benSees.burned).toBe(annaSees.burned);
  const paid = Object.values(annaSees.rows).reduce((sum, coins) => sum + coins, 0);
  expect(paid + annaSees.burned).toBe(2 * FEE);
  // Only the two people can have been paid, and each is told their own row's coins.
  expect(annaSees.rows[anna.name]! + annaSees.rows[ben.name]!).toBe(paid);
  expect(annaSees.won).toBe(annaSees.rows[anna.name]);
  expect(benSees.won).toBe(benSees.rows[ben.name]);
  // The pot's rule is told only when the whole pot was paid by it.
  await expect(owner.getByText(/^Entry fee: 100 coins each\./)).toHaveCount(annaSees.burned === 0 ? 1 : 0);

  // The books hold what the result said, and the result's balance line says what the books hold.
  const after = { anna: before.anna - FEE + annaSees.won, ben: before.ben - FEE + benSees.won };
  await expect.poll(() => coinsOf(request, anna.token)).toBe(after.anna);
  await expect.poll(() => coinsOf(request, ben.token)).toBe(after.ben);
  await expect(owner.locator(".classicResult").getByText(`Your coins now: ${after.anna.toLocaleString("en-GB")}`)).toBeVisible();
  await expect(phone.locator(".classicResult").getByText(`Your coins now: ${after.ben.toLocaleString("en-GB")}`)).toBeVisible();

  await owner.locator(".classicResult").getByRole("button", { name: "Close room" }).click();
  await expect(phone.getByText("The room was closed by its owner.")).toBeVisible();
});

test("four browsers fill a room, play it to the end, play again, leave and close it", async ({ browser, request }) => {
  const anna = await account(request, "anna");
  const ben = await account(request, "ben");

  const owner = await player(browser, COMPUTER, anna.token);
  const phone = await player(browser, PHONE, ben.token);
  const guest = await player(browser, COMPUTER, null);
  const watcher = await player(browser, PHONE, null);

  // The owner creates a free room to 50.
  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "50", exact: true }).click();
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();

  // It appears in the others' lists, live.
  const roomName = `${anna.name}'s room`;
  for (const page of [phone, guest, watcher]) await expect(page.getByRole("listitem", { name: roomName })).toBeVisible();

  // A player and a guest sit; the watcher watches.
  await phone.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Sit at seat 2" }).click();
  await expect(phone.getByRole("button", { name: "Leave room" })).toBeVisible();
  await expect(guest.getByRole("listitem", { name: roomName }).getByText(ben.name)).toBeVisible();
  await guest.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Sit at seat 3" }).click();
  await expect(guest.getByRole("button", { name: "Leave room" })).toBeVisible();
  await watcher.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Watch" }).click();
  await expect(watcher.getByText("You are watching")).toBeVisible();
  await expect(owner.getByText("Waiting for 1 more player")).toBeVisible();

  // The owner gives the last seat to a bot: the room counts down for everyone.
  await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
  for (const page of [owner, phone, guest, watcher]) await expect(page.getByText(/Starts in \d+/)).toBeVisible();

  // The match, played by clicking, to its result.
  const deadline = Date.now() + 8 * 60_000;
  let watcherChecked = false;
  while ((await owner.locator(".classicResult").count()) === 0) {
    expect(Date.now(), "the match ended in time").toBeLessThan(deadline);
    for (const page of [owner, phone, guest]) await playIfMyTurn(page);
    if (!watcherChecked && (await watcher.locator(".classicLine .classicTile").count()) > 0) {
      await expect(watcher.locator(".classicHand button")).toHaveCount(0);
      // The phone's chat is a sheet: opened, it lets a guest read only.
      await watcher.getByRole("button", { name: "Open the table chat" }).click();
      await expect(watcher.getByText("Guests can read the chat. Sign in to write.")).toBeVisible();
      await watcher.getByRole("button", { name: "Open the table chat" }).click();
      watcherChecked = true;
    }
    await owner.waitForTimeout(300);
  }
  expect(watcherChecked, "the watcher saw the table").toBe(true);
  await expect(owner.getByRole("heading", { name: "Match over" })).toBeVisible();
  for (const page of [phone, guest]) await expect(page.getByText(/Waiting for the owner: \d+ s/)).toBeVisible({ timeout: 20_000 });

  // The owner plays again; the guest leaves during the rematch's countdown and the room waits again.
  await owner.getByRole("button", { name: "Play again" }).click();
  await expect(owner.getByText(/Next match in \d+/)).toBeVisible();
  await guest.getByRole("button", { name: "Leave room" }).click();
  await guest.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
  await expect(guest.getByRole("listitem", { name: roomName })).toBeVisible();
  await expect(owner.getByText("Waiting for 1 more player")).toBeVisible();

  // The owner closes the room: the others are told why and are back in the lobby; the room is gone.
  await owner.getByRole("button", { name: "Close room" }).click();
  await owner.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
  for (const page of [phone, watcher]) {
    await expect(page.getByText("The room was closed by its owner.")).toBeVisible();
    await page.getByRole("button", { name: "OK" }).click();
    await expect(page.getByRole("button", { name: "Create room" }).first()).toBeVisible();
  }
  for (const page of [owner, phone, guest, watcher]) await expect(page.getByRole("listitem", { name: roomName })).toHaveCount(0);
});

/**
 * Each bot's circle on the page's table: the name under it, and how far, in pixels,
 * the robot as drawn (its shapes and the disc behind them) is from the circle's
 * middle line, from the top of the name's line, and from the circle's edge.
 */
async function robots(page: Page): Promise<{ name: string; offCentre: number; aboveName: number; inside: number }[]> {
  return page.locator(".classicProfile:has(.cupSeatBot)").evaluateAll((seats) =>
    seats.map((seat) => {
      const circle = seat.querySelector(".playerProfile")!.getBoundingClientRect();
      const disc = seat.querySelector(".cupSeatBot")!;
      const drawn = [disc, ...disc.querySelectorAll("svg > *")].map((part) => part.getBoundingClientRect());
      const [left, right] = [Math.min(...drawn.map((part) => part.left)), Math.max(...drawn.map((part) => part.right))];
      const [top, bottom] = [Math.min(...drawn.map((part) => part.top)), Math.max(...drawn.map((part) => part.bottom))];
      const name = seat.querySelector(".profileName")!;
      const text = document.createRange();
      text.selectNodeContents(name);
      const middle = { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2 };
      const corners = [left, right].flatMap((x) => [top, bottom].map((y) => Math.hypot(x - middle.x, y - middle.y)));
      return {
        name: name.textContent ?? "",
        offCentre: Math.abs((left + right) / 2 - middle.x),
        aboveName: text.getBoundingClientRect().top - bottom,
        inside: circle.width / 2 - Math.max(...corners)
      };
    })
  );
}

/** The robots stand in the named circles: in the middle of each one's width, inside it, and above its name. */
async function expectRobots(page: Page, names: readonly string[]): Promise<void> {
  await expect(page.locator(".classicProfile .cupSeatBot svg")).toHaveCount(names.length);
  for (const mark of await page.locator(".classicProfile .cupSeatBot svg").all()) await expect(mark).toBeVisible();
  const seen = await robots(page);
  expect(seen.map((one) => one.name).sort()).toEqual([...names].sort());
  for (const one of seen) {
    expect(one.offCentre, `${one.name}: in the middle of the circle's width`).toBeLessThan(1);
    expect(one.aboveName, `${one.name}: above the name`).toBeGreaterThan(0);
    expect(one.inside, `${one.name}: inside the circle`).toBeGreaterThan(0);
  }
}

test("the owner leaves the match: a bot plays their seat, the one who stays sees the result, and the room closes by itself", async ({ browser, request }) => {
  const anna = await account(request, "erin");
  const owner = await player(browser, COMPUTER, anna.token);
  const phone = await player(browser, PHONE, null);
  const roomName = `${anna.name}'s room`;

  // A free room to 50: a guest sits, bots take the two seats left. Each bot's circle holds the robot; no person's does.
  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "50", exact: true }).click();
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();
  await owner.getByRole("button", { name: "Add a bot at seat 3" }).click();
  await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
  await expectRobots(owner, ["AI 3", "AI 4"]);
  await phone.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Watch" }).click();
  await expect(phone.getByText("You are watching")).toBeVisible();
  await expectRobots(phone, ["AI 3", "AI 4"]);
  await phone.getByRole("button", { name: "Sit at seat 2" }).click();
  for (const page of [owner, phone]) await expect(page.getByText(/Starts in \d+/)).toBeVisible();

  // The match begins; the owner leaves it. Their seat is a bot's now, with the robot, on the table of the one who stays.
  for (const page of [owner, phone]) await expect(page.locator(".classicLine .classicTile").first()).toBeVisible({ timeout: 30_000 });
  await expectRobots(phone, ["AI 3", "AI 4"]);
  await owner.getByRole("button", { name: "Close room" }).first().click();
  await owner.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
  await expect(owner.getByRole("button", { name: "Create room" }).first()).toBeVisible();
  await expect(phone.locator(".classicProfile .cupSeatBot svg")).toHaveCount(3);
  await expectRobots(phone, ["AI 1", "AI 3", "AI 4"]);

  // The guest plays on to the result: every place has a name, nobody is waited for, nothing can be played again.
  const deadline = Date.now() + 8 * 60_000;
  const result = phone.locator(".classicResult");
  while ((await result.count()) === 0) {
    expect(Date.now(), "the match ended in time").toBeLessThan(deadline);
    await playIfMyTurn(phone);
    const see = phone.getByRole("button", { name: "See the result" });
    if ((await see.count()) > 0) await see.click({ timeout: 2_000 }).catch(() => undefined);
    await phone.waitForTimeout(300);
  }
  await expect(phone.getByRole("heading", { name: "Match over" })).toBeVisible();
  await expect(result.getByText(/^The owner has left\. The room closes in \d+ s\.$/)).toBeVisible();
  const places = await result.getByRole("term").allTextContents();
  expect(places).toHaveLength(4);
  expect(places.filter((name) => name.trim() === "")).toEqual([]);
  expect(places.filter((name) => name.startsWith("AI ")).sort()).toEqual(["AI 1", "AI 3", "AI 4"]);
  await expect(result.getByText(/^Waiting for the owner/)).toHaveCount(0);
  await expect(phone.getByRole("button", { name: "Play again" })).toHaveCount(0);
  await expect(result.getByRole("button", { name: "Leave room" })).toBeVisible();

  // The room closes by itself within the time an owner would have had to choose, and nobody is told that its owner did; its owner can open another.
  await expect(phone.getByRole("button", { name: "Create room" }).first()).toBeVisible({ timeout: 40_000 });
  for (const page of [owner, phone]) await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(phone.getByRole("listitem", { name: roomName })).toHaveCount(0);
  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();
});

/** The account buys a material with coins it is given here, and chooses it. */
async function wearMaterial(request: import("@playwright/test").APIRequestContext, one: Account, material: string): Promise<void> {
  const database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
  const { rowCount } = await database.query("UPDATE coin_balances SET balance = balance + 2000000 WHERE user_id = (SELECT id FROM users WHERE username = $1)", [one.name]);
  await database.end();
  expect(rowCount).toBe(1);
  const headers = { authorization: `Bearer ${one.token}` };
  const bought = await request.post(`${serverOrigin}/store/buy`, { headers, data: { itemId: material } });
  expect(bought.ok(), `buy failed: ${bought.status()} ${await bought.text()}`).toBe(true);
  const worn = await request.put(`${serverOrigin}/store/loadout`, { headers, data: { loadout: { material } } });
  expect(worn.ok(), `wear failed: ${worn.status()} ${await worn.text()}`).toBe(true);
}

/** The tiles of a part of the page, smaller number first, each with what it is made of. */
const madeOf = (page: Page, selector: string): Promise<Record<string, string>> =>
  page.locator(`${selector} .classicTile`).evaluateAll((tiles) =>
    Object.fromEntries(tiles.map((tile) => [(tile as HTMLElement).dataset.tile!.split("-").sort().join("-"), (tile as HTMLElement).dataset.mat ?? "standard"]))
  );

test("two people with tiles of different materials see each tile of the line in what its player chose, and so does one who comes halfway", async ({ browser, request }) => {
  const anna = await account(request, "anna");
  const ben = await account(request, "ben");
  // Two that no bot of a room has, whose tiles are of these or of nothing: a bot's tile is then never taken for theirs.
  const BOTS_OWN = ["obsidian", "jade", "standard"];
  await wearMaterial(request, anna, "mat.walnut");
  await wearMaterial(request, ben, "mat.marble");
  const owner = await player(browser, COMPUTER, anna.token);
  const phone = await player(browser, PHONE, ben.token);
  const roomName = `${anna.name}'s room`;

  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();
  // The second person is at the room's third seat: the table is turned for them.
  await phone.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Sit at seat 3" }).click();
  await expect(phone.getByRole("button", { name: "Leave room" })).toBeVisible();
  await owner.getByRole("button", { name: "Add a bot at seat 2" }).click();
  await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
  await expect(owner.locator(".classicLine .classicTile").first()).toBeVisible({ timeout: 30_000 });

  // The hands as they are dealt, each in its owner's material. 6-6 is laid by itself: by the one who then holds six.
  const hands = { walnut: await madeOf(owner, ".classicHand"), marble: await madeOf(phone, ".classicHand") };
  for (const [material, hand] of Object.entries(hands)) {
    expect(Object.keys(hand).length).toBeGreaterThanOrEqual(6);
    expect(new Set(Object.values(hand))).toEqual(new Set([material]));
  }
  const opener = Object.entries(hands).find(([, hand]) => Object.keys(hand).length === 6)?.[0];
  /** Whose hand a tile was dealt to, by what it is made of; undefined for one of a bot's. */
  const chosenFor = (tile: string) => (tile === "6-6" ? opener : tile in hands.walnut ? "walnut" : tile in hands.marble ? "marble" : undefined);

  // On until the line has tiles of both and of the bots, or the first round is over.
  const deadline = Date.now() + 3 * 60_000;
  const lineOf = (page: Page) => madeOf(page, ".classicLine");
  let line: Record<string, string> = {};
  while (Object.keys(line).length < 9 && (await owner.locator(".classicVerdict").count()) === 0) {
    expect(Date.now(), "the line grew in time").toBeLessThan(deadline);
    for (const page of [owner, phone]) await playIfMyTurn(page);
    await owner.waitForTimeout(300);
    line = await lineOf(owner);
  }
  /** A person's tile is what they chose; a bot's one of the bots' own, and the same for everyone who sees it. */
  const right = (seen: Record<string, string>) => {
    for (const [tile, material] of Object.entries(seen)) {
      const chosen = chosenFor(tile);
      if (chosen === undefined) expect(BOTS_OWN, `${tile}, a bot's`).toContain(material);
      else expect(material, tile).toBe(chosen);
      if (tile in line) expect(material, `${tile}, as the owner sees it`).toBe(line[tile]);
    }
  };
  const made = Object.values(line);
  for (const material of ["walnut", "marble"]) expect(made).toContain(material);
  const bots = new Set(made.filter((material) => BOTS_OWN.includes(material)));
  expect(bots.size, "the bots' tiles are in the line, of one look for each of the two").toBeGreaterThanOrEqual(1);
  expect(bots.size).toBeLessThanOrEqual(2);
  right(line);
  right(await lineOf(phone));

  // One who comes only now, and one who loads the page anew, are told the same.
  const watcher = await player(browser, PHONE, null);
  await watcher.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Watch" }).click();
  await phone.reload();
  for (const page of [watcher, phone]) {
    await expect.poll(async () => Object.keys(await lineOf(page)).length).toBeGreaterThanOrEqual(9);
    const seen = await lineOf(page);
    right(seen);
    expect(Object.keys(seen)).toEqual(expect.arrayContaining(Object.keys(line)));
  }
  const shots = process.env.CLASSIC_TILE_SHOTS_DIR;
  if (shots !== undefined) for (const [name, page] of Object.entries({ owner, phone, watcher })) await page.screenshot({ path: `${shots}/real-${name}.png` });

  await owner.getByRole("button", { name: "Close room" }).first().click();
  await owner.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
});
