import { createHash, randomUUID } from "node:crypto";

import { crystalBonus, REWARDS, STORE_CATALOG } from "@domino-poker/shared";
import { expect, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";
import { test } from "./strong-computer";

import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN } from "./cup-mocks";
import { serverOrigin } from "./ports";
import { NAMES, openRoomTable } from "./room-table";

// The emblem in the middle of a table: a trump, which is seen through, is read over each of them,
// and two people in one room of the real server see the same one until its host leaves.

/** A folder to also write pictures of the tables to. */
const shots = process.env.EMBLEM_SHOTS_DIR;
const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
/** Those that are sold, and those that are earned; the one that a crystal opens is the team's own crest, and has tests of its own. */
const EMBLEMS = [
  ...STORE_CATALOG.filter(({ kind, hidden }) => kind === "medallion" && hidden !== true),
  ...REWARDS.filter(({ kind, id }) => kind === "medallion" && crystalBonus(id) === undefined)
];

const MIDDLE = ".tableLogo, .mpmTableLogo, .classicEmblem";
/** This picture alone is there: none is still fading into it. */
async function middle(page: Page, file: string): Promise<void> {
  await expect(page.locator(`:is(${MIDDLE})[src$="/${file}.webp"]`)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(MIDDLE)).toHaveCount(1);
}

async function shoot(page: Page, name: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}.png` });
}

/** How uneven the table's middle makes the trump that lies on it: 0 where nothing of it is seen through the tile. */
async function stain(page: Page): Promise<number> {
  const box = (await page.locator(".trumpTile:not(button *)").first().boundingBox())!;
  const clip = { x: box.x + 3, y: box.y + 3, width: box.width - 6, height: box.height - 6 };
  const shoot = async () => (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
  const shown = await shoot();
  const hidden = await page.addStyleTag({ content: `:is(${MIDDLE}) { visibility: hidden }` });
  const bare = await shoot();
  await hidden.evaluate((style) => (style as HTMLElement).remove());
  return page.evaluate(async (pictures) => {
    const [one, other] = await Promise.all(
      pictures.map(async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      })
    );
    const changes = Array.from({ length: one!.length / 4 }, (_, at) => [0, 1, 2].reduce((sum, channel) => sum + one![at * 4 + channel]! - other![at * 4 + channel]!, 0) / 3);
    const mean = changes.reduce((sum, change) => sum + change, 0) / changes.length;
    return Math.sqrt(changes.reduce((sum, change) => sum + (change - mean) ** 2, 0) / changes.length);
  }, [shown, bare]);
}

for (const [name, size] of Object.entries({ computer: COMPUTER, phone: PHONE })) {
  test(`a trump is read over every emblem at least as well as over the game's own mark (${name})`, async ({ page }) => {
    // Many pictures, one after another.
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    const table = await openRoomTable(page, { done: 3, hand: [[5, 3], [4, 0]], trick: [[6, 5], [1, 1]], turn: 3 });
    const wear = (medallion?: string) => table.tell({ type: "ROOM_VIEW", room: { id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "IN_GAME", seatsFilled: 4, seatsTotal: 4, hostDisplayId: "Marta", createdAt: 0, expiresAt: Date.now() + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats: NAMES.map((displayId, index) => ({ index, kind: "human", displayId, isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, loadout: index === 0 ? { medallion } : {} })) } });
    await middle(page, "domino_poker_logo");
    const own = await stain(page);
    expect(own).toBeGreaterThan(0);
    for (const { id } of EMBLEMS) {
      wear(id);
      await middle(page, id.replace(/^(?:reward\.)?emblem\./u, ""));
      const worn = await stain(page);
      if (shots !== undefined) console.log(name, id, worn.toFixed(1), "own mark", own.toFixed(1));
      // A hundredth to spare: without a graphics card edges are smoothed a hair differently.
      expect.soft(worn, id).toBeLessThanOrEqual(own * 1.01);
    }
  });
}

test.describe("two people in a room of the real server", () => {
  test.skip(!CUP_RUN || !CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, "run with CUP_E2E=1, CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts)");
  test.setTimeout(100_000);
  const suffix = `${Date.now()}`.slice(-6);
  let database: Client;
  let marta: { readonly name: string; readonly token: string };
  let ben: typeof marta;

  /** Written into the database, signed in, with an emblem bought and put on: the server lets one address register five an hour. */
  async function account(name: string, emblem: string): Promise<typeof marta> {
    const [id, token, username, now] = [randomUUID(), randomUUID(), `${name}${suffix}`, Date.now()];
    await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, now]);
    await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
    await database.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, -1, 'store_purchase', $3, 1)", [randomUUID(), id, emblem]);
    const answer = await fetch(`${serverOrigin}/store/loadout`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ loadout: { medallion: emblem } }) });
    expect(answer.status).toBe(200);
    return { name: username, token };
  }

  test.beforeAll(async () => {
    database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
    await database.connect();
    marta = await account("marta", "emblem.owl");
    ben = await account("ben", "emblem.compass");
  });
  test.afterAll(() => database.end());

  async function visit(browser: Browser, token: string, path: string, viewport: typeof COMPUTER): Promise<Page> {
    const context = await browser.newContext({ viewport, reducedMotion: "no-preference" });
    await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
    const page = await context.newPage();
    await page.goto(path);
    return page;
  }

  test("in Domino Poker both see the host's emblem; when the host leaves, the one who is the host now has theirs there", async ({ browser }) => {
    const [hers, his] = [await visit(browser, marta.token, "/", COMPUTER), await visit(browser, ben.token, "/", COMPUTER)];
    for (const page of [hers, his]) await page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first().click();
    await hers.getByRole("button", { name: /Create room/ }).first().click();
    // By its five rounds the room is told from those that other specs have left.
    await hers.getByRole("dialog").getByRole("spinbutton").first().fill("5");
    await hers.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
    await his.locator(".mpRoomRow", { has: his.locator(".mpRoomSeats", { hasText: /^\D+: 5$/u }) }).getByRole("button", { name: "Join", exact: true }).click();
    await his.getByRole("button", { name: "Choose seat" }).first().click();
    await expect(hers.locator(".mpSeatCard.isFilled")).toHaveCount(2);
    await hers.getByRole("button", { name: "Fill bots", exact: true }).click();
    await hers.getByRole("button", { name: "Start", exact: true }).click();
    for (const page of [hers, his]) await middle(page, "owl");
    await shoot(his, "real-poker-host");
    await hers.getByRole("button", { name: "Exit", exact: true }).click();
    await hers.getByRole("dialog").getByRole("button", { name: "Exit", exact: true }).click();
    await middle(his, "compass");
    await shoot(his, "real-poker-left");
    for (const page of [hers, his]) await page.context().close();
  });

  test("in Classic Domino both see the owner's emblem, and the game's own mark once the owner has left the match", async ({ browser }) => {
    const [hers, his] = [await visit(browser, marta.token, "/#classic-rooms", COMPUTER), await visit(browser, ben.token, "/#classic-rooms", PHONE)];
    await hers.getByRole("button", { name: "Create room" }).first().click();
    await hers.getByRole("button", { name: "Create", exact: true }).click();
    await his.locator(".classicRoomRow", { hasText: marta.name }).getByRole("button", { name: "Sit at seat 2" }).click();
    for (const page of [hers, his]) await middle(page, "owl");
    await hers.getByRole("button", { name: "Add a bot at seat 3" }).click();
    await hers.getByRole("button", { name: "Add a bot at seat 4" }).click();
    for (const page of [hers, his]) await expect(page.locator(".classicHandTile").first()).toBeVisible({ timeout: 30_000 });
    for (const page of [hers, his]) await middle(page, "owl");
    await shoot(his, "real-classic-owner");
    await hers.getByRole("button", { name: "Close room" }).click();
    await hers.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
    await middle(his, "classic-domino");
    await shoot(his, "real-classic-left");
    for (const page of [hers, his]) await page.context().close();
  });
});
