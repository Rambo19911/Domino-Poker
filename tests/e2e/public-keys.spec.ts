import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE } from "./cup-mocks";
import { giveEachOther, lossyLine } from "./give-each-other";
import { serverOrigin } from "./ports";
import { pressUntil } from "./press-until";
import { reactToEachOther } from "./react-to-each-other";
import { takeTheCup } from "./the-cup";

// What a person is known by to others, with real browsers on the real server: Marta, with an
// uploaded picture, plays in each of the three games, and Ben looks at her there. He sees her
// picture; she finds her own row, her own table and her own numbers; and in nothing his page is
// sent, over HTTP or the socket, is an account id of anyone but himself.
// Run with CUP_E2E=1, CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts).

test.skip(!CUP_RUN || !CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CUP_RUN_NOTE}; ${CLASSIC_RUN_NOTE}; and E2E_DATABASE_URL for the server's side`);
test.setTimeout(180_000);

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
const COMPUTER = { width: 1366, height: 768 };
const suffix = `${Date.now()}`.slice(-6);

interface Account {
  readonly id: string;
  readonly publicKey: string;
  readonly name: string;
  readonly token: string;
}

/** An account written into the database, signed in: the server lets one address register five an hour, and other specs of a run need those. */
async function account(database: Client, request: APIRequestContext, name: string): Promise<Account> {
  const [id, token, username, now] = [randomUUID(), randomUUID(), `${name}${suffix}`, Date.now()];
  await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-01', $3, $3)", [id, username, now]);
  await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
  const response = await request.get(`${serverOrigin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.ok(), `me failed: ${response.status()} ${await response.text()}`).toBe(true);
  const { user } = (await response.json()) as { user: { id: string; publicKey: string } };
  return { id: user.id, publicKey: user.publicKey, name: username, token };
}

type LivePage = Page & { readonly line: Awaited<ReturnType<typeof lossyLine>> };

/** A browser of the account's own at an address. `sent` is given every answer and every frame it gets from the game server, as text. */
async function visit(browser: Browser, one: Account, path: string, sent: string[]): Promise<LivePage> {
  const context = await browser.newContext({ viewport: COMPUTER, reducedMotion: "reduce" });
  await context.addInitScript(([key, value]) => window.localStorage.setItem(key!, value!), [AUTH_TOKEN_STORAGE_KEY, one.token]);
  const page = await context.newPage();
  const line = await lossyLine(page, (frame) => sent.push(frame));
  page.on("response", async (response) => {
    if (!response.url().startsWith(serverOrigin) || !(response.headers()["content-type"] ?? "").includes("json")) return;
    sent.push(await response.text().catch(() => ""));
  });
  await page.goto(path);
  return Object.assign(page, { line });
}

/** The current cup as if it had started just now: nine people at three tables, the first and the fourth of them at table 1. */
async function startCup(database: Client, cupId: string, people: readonly string[]): Promise<void> {
  const seed = createHash("sha256").update("a cup of this test").digest("hex");
  const commit = createHash("sha256").update(Buffer.from(seed, "hex")).digest("hex");
  const now = Date.now();
  await database.query("BEGIN");
  await database.query("INSERT INTO cup_entries (cup_id, user_id, attempt, state, display_name) SELECT $1, id, 1, 'playing', username FROM users WHERE id = ANY($2)", [cupId, people]);
  await database.query("INSERT INTO cup_stages (cup_id, idx, rule, players, tables, lucky, rounds, state, started_at) VALUES ($1, 0, 'heats', 9, 3, 1, 7, 'running', $2), ($1, 1, 'final', 4, 1, 0, 40, 'pending', NULL)", [cupId, now + 5_000]);
  await database.query("INSERT INTO cup_tables (cup_id, stage_idx, table_no, state) SELECT $1, 0, no, 'seated' FROM generate_series(1, 3) AS no", [cupId]);
  for (let at = 0; at < 12; at += 1) {
    await database.query("INSERT INTO cup_seats (cup_id, stage_idx, table_no, seat, user_id) VALUES ($1, 0, $2, $3, $4)", [cupId, (at % 3) + 1, Math.floor(at / 3), people[at] ?? null]);
  }
  await database.query("UPDATE cups SET state = 'running', stage_idx = 0, field_size = 9, seed = $2, seed_commit = $3, starts_at = $4, rev = rev + 1 WHERE id = $1", [cupId, seed, commit, now]);
  await database.query("COMMIT");
}

test("a person's picture shows in every game by their public key, they find themselves by it, and no one is sent their account id", async ({ browser, request }) => {
  const database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
  const marta = await account(database, request, "marta");
  const ben = await account(database, request, "ben");
  const uploaded = await request.post(`${serverOrigin}/auth/avatar`, {
    headers: { authorization: `Bearer ${marta.token}`, "content-type": "image/webp" },
    data: readFileSync("apps/web/public/assets/shop/frame/amber-oak-192.webp")
  });
  expect(uploaded.ok(), `upload failed: ${uploaded.status()} ${await uploaded.text()}`).toBe(true);
  const others = Array.from({ length: 7 }, () => randomUUID());
  await database.query(
    "INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT id, 'p' || left(id, 8), 'p' || left(id, 8), 'x', 'avatar-05', 1, 1 FROM UNNEST($1::text[]) AS id",
    [others]
  );
  await database.query(
    "INSERT INTO classic_user_stats (user_id, games, place1, left_games, rated_games, rated_wins, last_rated_win_at, updated_at) VALUES ($1, 14, 6, 8, 12, 6, 1, 1), ($2, 5, 1, 4, 4, 1, 1, 1)",
    [marta.id, ben.id]
  );

  const toMarta: string[] = [];
  const toBen: string[] = [];
  /** Marta's picture, really loaded, in a part of a page. */
  const pictureIn = async (page: Page, part: string): Promise<void> => {
    const picture = page.locator(`${part} img[src*="/auth/avatar/${marta.publicKey}?v="]`).first();
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  };
  /** Each game in browsers of its own: Marta's first, then Ben's. */
  const inGame = async (path: string, play: (hers: LivePage, his: () => Promise<Page>) => Promise<void>): Promise<void> => {
    const opened = [await visit(browser, marta, path, toMarta)];
    await play(opened[0]!, async () => {
      const his = await visit(browser, ben, path, toBen);
      opened.push(his);
      return his;
    });
    for (const page of opened) await page.context().close();
  };

  await inGame("/", async (hers, his) => {
    const rooms = (page: Page) => page.getByRole("button", { name: "Multiplayer", exact: true }).first();
    const create = hers.getByRole("button", { name: /Create room/ }).first();
    await pressUntil(rooms(hers), create, 60_000);
    await create.click();
    await hers.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
    await pictureIn(hers, ".mpSeatGrid");
    const page = await his();
    const join = page.getByRole("button", { name: "Join", exact: true }).first();
    await pressUntil(rooms(page), join, 60_000);
    await join.click();
    await pictureIn(page, ".mpSeatGrid");
  });

  await inGame("/#classic-rooms", async (hers, his) => {
    await hers.getByRole("button", { name: "Create room" }).first().click();
    await hers.getByRole("button", { name: "Create", exact: true }).click();
    await expect(hers.getByText("Waiting for 3 more players")).toBeVisible();
    const page = await his();
    await pictureIn(page, ".classicRoomOwner");
    await page.getByRole("button", { name: "Back to lobby" }).click();
    await page.getByRole("button", { name: "Leaderboard" }).click();
    const board = page.getByRole("dialog", { name: "Classic Domino leaderboard" });
    await expect(board.getByRole("note"), "his own rated games, too few for the table").toContainText("4");
    await pictureIn(page, ".classicLeaderboard");
  });
  const asked = await request.get(`${serverOrigin}/classic/stats/${marta.publicKey}`, { headers: { authorization: `Bearer ${ben.token}` } });
  expect(asked.status(), "nobody else's statistics can be asked for").toBe(404);

  await startCup(database, await takeTheCup(database), [marta.id, ...others.slice(0, 2), ben.id, ...others.slice(2)]);
  await database.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, 20000, 1) ON CONFLICT (user_id) DO UPDATE SET balance = 20000", [marta.id]);
  await inGame("/#cup", async (hers, his) => {
    const page = await his();
    /** Her picture opens her card, and closing it leaves what is under it as it was. */
    const herCard = async (part: string): Promise<void> => {
      await page.locator(part).getByRole("button", { name: `Profile of ${marta.name}` }).filter({ visible: true }).first().click();
      const card = page.locator(".playerCardDialog");
      await expect(card.getByRole("heading", { name: marta.name })).toBeVisible();
      await expect(card.locator(".cardStats")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card).toHaveCount(0);
    };
    // Both are taken to the table they are seated at, and leave it for the cup's lists.
    await pictureIn(page, '[aria-label="Domino Poker game table"]');
    await herCard('[aria-label="Domino Poker game table"]');
    await giveEachOther(hers, page, { marta, ben, database, line: hers.line });
    await reactToEachOther(hers, page, marta.name);
    for (const [mine, one] of [[hers, marta], [page, ben]] as const) {
      await mine.getByRole("button", { name: "Exit" }).click();
      await mine.getByRole("dialog").getByRole("button", { name: "Challenge Lobby" }).click();
      await mine.getByRole("tab", { name: "Tables", exact: true }).click();
      await expect(mine.locator(".cupGridCard[data-mine]")).toHaveAttribute("aria-label", /^Table 1\. Your table/u);
      await mine.getByRole("tab", { name: "Players", exact: true }).click();
      await expect(mine.locator(".cupPerson[data-mine]")).toHaveCount(1);
      await expect(mine.locator(".cupPerson[data-mine]")).toContainText(one.name);
    }
    await pictureIn(page, ".cupPlayers");
    await herCard(".cupPlayers");
    await page.getByRole("tab", { name: "Tables", exact: true }).click();
    await page.locator(".cupGridCard[data-mine]").click();
    await herCard(".cupCard");
    await expect(page.locator(".cupCard:visible"), "the card closed, and not the panel under it").toHaveCount(1);
  });

  await database.end();

  for (const [who, sent] of [[ben, toBen], [marta, toMarta]] as const) {
    const all = sent.join("\n");
    for (const said of ["LOBBY_STATE", "CLASSIC_ROOMS", "CUP_PLAYERS_PAGE", marta.publicKey]) expect(all.includes(said), `${who.name} was sent ${said}`).toBe(true);
    for (const id of [marta.id, ben.id, ...others].filter((each) => each !== who.id)) {
      expect(all.includes(id), `an account id was sent to ${who.name}`).toBe(false);
    }
  }
});
