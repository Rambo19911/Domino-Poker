import { createHash, randomUUID } from "node:crypto";

import type { DominoTile, RevealedTile } from "@domino-poker/core";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { Client } from "pg";

import { publicFrame, reply, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";

// Lightning at the tables of Domino Poker, in every mode it is played in: the charged tile
// strikes, an arc goes to a tile of another player, and that tile turns over and stays open.
// On a computer and on a phone, where the tiles of the others are not drawn at all.
//
// LIGHTNING_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.LIGHTNING_SHOTS_DIR;
const LANGUAGES = shots === undefined ? ["en"] : ["en", "lv"];
const SIZES = [{ width: 1920, height: 1080 }, ...(shots === undefined ? [] : [{ width: 1366, height: 768 }]), { width: 390, height: 844 }];
type Size = (typeof SIZES)[number];
const isPhone = ({ width }: Size): boolean => width < 768;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

const openTiles = (page: Page) => page.locator(".revealedTile").evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("aria-label")));
const slamCanvas = (page: Page) => page.locator(".slamCanvas");

test.describe("on the page of the slams, whose clock stands still between the steps", () => {
  /** From the play to the strike, to the arc, and until the tile lies open. */
  const [STRIKE, ARC, OPEN] = [555, 1180, 1700];

  async function pass(page: Page, ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 25) await page.clock.runFor(Math.min(25, left));
  }

  async function open(page: Page, size: Size, { effect, tile, turnsUp = "Nobody", before = "None" }: { readonly effect: string; readonly tile: string; readonly turnsUp?: string; readonly before?: string }): Promise<void> {
    await page.setViewportSize(size);
    await page.clock.install({ time: 0 });
    await page.goto("/dev/slams?room=mp");
    await expect(page.locator(isPhone(size) ? ".mpmHandTile" : ".humanTileButton")).toHaveCount(7);
    await page.clock.pauseAt(60_000);
    for (const [label, value] of [["Effect", effect], ["Tile", tile], ["Turns up", turnsUp], ["Open before", before]] as const) await page.getByLabel(label).selectOption(value);
  }

  /** Where the middle of a tile is on the stage, in the stage's own pixels. */
  const middle = (page: Page, tile: string) =>
    page.locator(`[data-revealed="${tile}"]`).evaluate((element) => {
      const [stage, at] = [element.closest(".fixedStage, .mpmStage")!, element].map((one) => one!.getBoundingClientRect()) as [DOMRect, DOMRect];
      const zoom = stage.width / (element.closest(".mpmStage") === null ? 1920 : 1080);
      return [(at.x + at.width / 2 - stage.x) / zoom, (at.y + at.height / 2 - stage.y) / zoom].map(Math.round);
    });

  // The first beside the avatar, and the third: where the specification puts them, or the row of the hand does.
  for (const { seat, name, desk, phone } of [
    { seat: "Left", name: "Cids", desk: [152, 399 + 2 * 88], phone: [127, 838 - 2 * 146] },
    { seat: "Top", name: "Aleks77", desk: [818 - 2 * 89, 191], phone: [221 - 2 * 84, 527] },
    { seat: "Right", name: "Anna", desk: [1192, 688 - 2 * 88], phone: [953, 838 - 2 * 146] }
  ]) {
    for (const size of SIZES.filter(({ width }) => width !== 1366)) {
      test(`the arc turns up a third tile of the player at the ${seat.toLowerCase()}, at ${size.width} px`, async ({ page }) => {
        await open(page, size, { effect: "Emerald Wave", tile: "Trump", turnsUp: seat, before: "Two" });
        await expect(page.locator(".chargeMark")).toHaveCount(1);
        expect(await openTiles(page)).toEqual([`${name}: 3-3, seen by everyone`, `${name}: 4-0, seen by everyone`]);
        await page.getByRole("button", { name: "Slam", exact: true }).click();
        await pass(page, 100 + STRIKE - 60);
        expect((await openTiles(page)).length).toBe(2);
        await pass(page, 120);
        // It is told at once, and seen from the back until the arc is there.
        expect((await openTiles(page)).at(-1)).toBe(`${name}: 6-4, seen by everyone`);
        await expect(page.locator("[aria-live=polite]").filter({ hasText: "6-4" })).toHaveCount(1);
        const turned = page.locator('[data-revealed="4-6"]');
        await expect(turned).toHaveAttribute("data-turn", "back");
        await expect(turned.locator(".dominoTile")).toBeHidden();
        await pass(page, ARC - STRIKE - 60);
        const arc = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>(".slamCanvas")!;
          const at = canvas.getBoundingClientRect();
          const tile = document.querySelector('[data-revealed="4-6"]')!.getBoundingClientRect();
          const [x, y, density] = [tile.x + tile.width / 2 - at.x, tile.y + tile.height / 2 - at.y, canvas.width / at.width];
          const { data } = canvas.getContext("2d")!.getImageData((x - 12) * density, (y - 12) * density, 24 * density, 24 * density);
          return Math.max(...data.filter((_, nth) => nth % 4 === 3));
        });
        expect(arc, "the arc's end is on the tile").toBeGreaterThan(150);
        await pass(page, OPEN - ARC);
        await expect(turned).not.toHaveAttribute("data-turn");
        await expect(turned.locator(".dominoTile")).toBeVisible();
        await pass(page, 3000);
        const [x, y] = await middle(page, "4-6");
        const [wantedX, wantedY] = isPhone(size) ? phone : desk;
        expect(Math.hypot(x! - wantedX!, y! - wantedY!), `${x}, ${y}`).toBeLessThan(2);
        await expect(slamCanvas(page)).toBeHidden();
        await expect(page.locator(".revealedSides[style], .chargeMark")).toHaveCount(0);
      });
    }
  }

  for (const size of SIZES.filter(({ width }) => width !== 1366)) {
    test(`a tile of the player's own is struck in the hand and stays there, at ${size.width} px`, async ({ page }) => {
      await open(page, size, { effect: "Emerald Wave", tile: "Trump", turnsUp: "Own hand" });
      await page.getByRole("button", { name: "Slam", exact: true }).click();
      await pass(page, 5000);
      await expect(page.getByRole("button", { name: "Play 4-2, seen by everyone" })).toBeVisible();
      await expect(page.locator("[aria-live=polite]").filter({ hasText: "Your 4-2 was revealed" })).toHaveCount(1);
      const [ring, tile] = await page.locator('[data-revealed="2-4"]').evaluate((button) => {
        const [box, tile, light] = [button.getBoundingClientRect(), button.querySelector(".dominoTile")!.getBoundingClientRect(), getComputedStyle(button, "::before")];
        const zoom = box.width / (button as HTMLElement).offsetWidth;
        return [
          [box.x + Number.parseFloat(light.left) * zoom, box.y + Number.parseFloat(light.top) * zoom, box.right - Number.parseFloat(light.right) * zoom, box.bottom - Number.parseFloat(light.bottom) * zoom],
          [tile.x, tile.y, tile.right, tile.bottom]
        ];
      });
      // The light goes round the tile, as far from it on each side.
      const gaps = [tile![0]! - ring![0]!, tile![1]! - ring![1]!, ring![2]! - tile![2]!, ring![3]! - tile![3]!];
      expect(Math.min(...gaps)).toBeGreaterThan(1);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    });
  }

  for (const effect of ["Nebula Portal", "Phoenix Flame"]) {
    test(`${effect}: when the trick is taken what is in the air burns out, and does not vanish in one picture`, async ({ page }) => {
      await open(page, SIZES[0]!, { effect, tile: "Top trump" });
      await page.getByRole("button", { name: "Slam, and the trick is taken" }).click();
      await pass(page, 100 + 1475);
      await expect(page.locator(".playedTileWithLabel")).toHaveCount(4);
      await pass(page, 75);
      await expect(page.locator(".playedTileWithLabel")).toHaveCount(0);
      const drawn = () => slamCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data.filter((value, nth) => nth % 4 === 3 && value > 40).length * Number(canvas.style.opacity));
      expect(await drawn()).toBeGreaterThan(1_000);
      await expect(page.locator('.fixedStage[style*="translate"], .fixedStage [style*="translate:"]')).toHaveCount(0);
      const first = await drawn();
      await pass(page, 300);
      expect(await drawn()).toBeLessThan(first);
      await pass(page, 400);
      await expect(slamCanvas(page)).toBeHidden();
    });
  }
});

/** What the cup's server sends of its tables; the page is taken to its own, or to the one it watches. */
async function openCup(page: Page, size: Size, language: string, frameOf: (table?: SeatFrameInput["key"]) => object, watches = false) {
  let socket: WebSocketRoute | null = null;
  const live = watches ? playedFrames({ field: 64, drawn: 1, done: 0 }, viewOf(STATES.watching.view).cup) : [];
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  await page.setViewportSize(size);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  await mockCup(page, watches ? STATES.watching : STATES.playing);
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { readonly type: string; readonly requestId?: string; readonly clientTime?: number; readonly topics?: readonly string[]; readonly table?: SeatFrameInput["key"] };
        if (message.type === "HELLO") {
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          if (!watches) send(frameOf());
        } else if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        else if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send(live.find((frame) => frame.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        else if (message.type === "CUP_TABLE_WATCH") {
          send(reply(message.requestId!));
          send(frameOf(message.table));
        }
      });
    }
  );
  await page.goto("/");
  return { send };
}

test.describe("at a table of the cup", () => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);

  const PLAYED: DominoTile = { side1: 5, side2: 2 };
  const at = (v: number, tricks: readonly DominoTile[], revealed: readonly RevealedTile[], more: Partial<SeatFrameInput> = {}): SeatFrameInput => ({
    v,
    seats: seatsOf({ 0: { bid: 2 }, 1: { bid: 1 }, 2: { bid: 3, handCount: 7 - tricks.length, loadout: { material: "mat.jade", back: "back.obsidian-hex" } }, 3: { bid: 0, loadout: { material: "mat.marble", back: "back.royal-velvet" } } }),
    game: {
      phase: "playing",
      currentPlayerIndex: (2 + tricks.length) % 4,
      trickLeaderIndex: 2,
      ...(tricks[0] === undefined ? {} : { leadTile: tricks[0], requiredNumber: tricks[0].side1 }),
      currentTrick: tricks.map((tile, nth) => ({ playerIndex: (2 + nth) % 4, tile, ...(nth === 0 ? { declaredNumber: tile.side1 } : {}) })),
      ...(revealed.length === 0 ? {} : { revealed: [...revealed] }),
      eventSeq: v
    },
    ...more
  });
  const OF_CIDS: RevealedTile = { seat: 3, tile: { side1: 6, side2: 4 } };
  const TWO_MORE: readonly RevealedTile[] = [{ seat: 3, tile: { side1: 5, side2: 5 } }, { seat: 3, tile: { side1: 4, side2: 2 } }];
  const charged = (input: SeatFrameInput) => {
    const frame = seatFrame(input);
    return { ...frame, view: { ...frame.view, you: { ...frame.view.you, chargedTile: { side1: 4, side2: 1 } } } };
  };

  for (const language of LANGUAGES) {
    for (const size of SIZES) {
      test(`a player sees the strike, and the tile stays open: ${size.width} px, ${language}`, async ({ page }) => {
        const { send } = await openCup(page, size, language, () => charged(at(10, [], [])));
        await expect(page.locator(".chargeMark")).toHaveCount(1);
        await shoot(page, `cup-charge-${language}`, size);
        send(charged(at(11, [PLAYED], [OF_CIDS])));
        await expect(page.locator(".mpmTrickTile, .playedTileWithLabel")).toHaveCount(1);
        await expect(slamCanvas(page)).toBeVisible();
        // Aleks77 wears no slam: it is Lightning all the same.
        await expect(page.locator('[data-revealed="4-6"][data-turn="back"]')).toHaveCount(1);
        await page.waitForTimeout(560);
        await shoot(page, `cup-strike-${language}`, size);
        await expect(page.locator('[data-revealed="4-6"]:not([data-turn]) .dominoTile')).toBeVisible();
        await expect(slamCanvas(page)).toBeHidden({ timeout: 10_000 });
        await shoot(page, `cup-open-${language}`, size);
        if (language === "en") expect(await openTiles(page)).toEqual(["Cids: 6-4, seen by everyone"]);
      });

      test(`who comes back in the middle of a round sees three open tiles, and no strike: ${size.width} px, ${language}`, async ({ page }) => {
        const { send } = await openCup(page, size, language, () => seatFrame(at(12, [PLAYED], [OF_CIDS, ...TWO_MORE, { seat: 0, tile: { side1: 5, side2: 3 } }])));
        await expect(page.locator(".revealedTile .dominoTile:visible")).toHaveCount(3);
        await expect(page.locator("[data-turn]")).toHaveCount(0);
        await page.waitForTimeout(1_200);
        await expect(slamCanvas(page)).toBeHidden();
        await expect(page.locator("[aria-live=polite]").filter({ hasText: "6-4" })).toHaveCount(0);
        await shoot(page, `cup-three-${language}`, size);
        // The next round: every tile is face down again.
        send(seatFrame({ v: 13, game: { currentRound: 2, eventSeq: 13 } }));
        await expect(page.locator(".revealedTile, [data-revealed]")).toHaveCount(0);
      });

      test(`a watcher sees every open tile, and nothing of who is charged: ${size.width} px, ${language}`, async ({ page }) => {
        const open: readonly RevealedTile[] = [{ seat: 0, tile: { side1: 5, side2: 5 } }, OF_CIDS];
        let key: SeatFrameInput["key"];
        const frame = (v: number, tricks: readonly DominoTile[], revealed: readonly RevealedTile[]) => publicFrame(at(v, tricks, revealed, key === undefined ? {} : { key }));
        const { send } = await openCup(page, size, language, (table) => ((key = table), frame(10, [], open)), true);
        await page.locator("[data-cup-branch]:visible").click();
        await page.locator(".cupArena").getByRole("tab").nth(1).click();
        await page.locator("button.cupGridCard").first().click();
        await page.locator("button.cupCard:visible").click();
        await expect(page.locator(".revealedTile .dominoTile:visible")).toHaveCount(2);
        await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(0);
        await expect(slamCanvas(page)).toBeHidden();
        send(frame(11, [PLAYED], [...open, { seat: 0, tile: { side1: 4, side2: 2 } }]));
        await expect(page.locator('[data-revealed="2-4"]:not([data-turn]) .dominoTile')).toBeVisible();
        await expect(slamCanvas(page)).toBeHidden({ timeout: 10_000 });
        await shoot(page, `cup-watcher-${language}`, size);
        // Only the words for a tile that everybody sees; the logo's file names and the rest say nothing of it.
        expect(await page.locator(".fixedStage, .mpmStage").evaluate((stage) => stage.outerHTML)).not.toMatch(/charge|lightning/iu);
      });
    }
  }
});

/** Answers whatever the table asks of the player, with the charged tile as soon as it may be played. */
async function playOn(page: Page, until: () => Promise<boolean>): Promise<void> {
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const tile = page.locator(":is(.humanTileButton, .mpmHandTile).valid");
  const ofCharge = tile.filter({ has: page.locator(".chargeMark") });
  await expect(async () => {
    const next = (await question.count()) > 0 ? question : (await ofCharge.count()) > 0 ? ofCharge.first() : tile.first();
    if (!(await until())) await next.click({ timeout: 300 }).catch(() => undefined);
    expect(await until()).toBe(true);
  }).toPass({ timeout: 80_000, intervals: [150] });
}

const TOKEN_KEY = "domino-poker-auth-token";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };

test.describe("against the computer", () => {
  /** Every tile is dealt by it, and the charge is chosen by it: with this one the player leads the first trick, and holds the charge. */
  const CHANCE = 0.98;

  async function start(page: Page, size: Size, language: string, owned: readonly string[]): Promise<void> {
    await page.setViewportSize(size);
    await page.addInitScript((key) => localStorage.setItem(key, "lightning-e2e"), TOKEN_KEY);
    const answers: Readonly<Record<string, unknown>> = {
      "/auth/me": { user: { id: "lightning-e2e", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language },
      "/store/owned": { owned },
      "/store/loadout": { loadout: {}, public: {}, saved: true }
    };
    await page.route((url) => Number(url.port) === serverPort, (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, body: JSON.stringify(answer ?? {}) });
    });
    const known = page.waitForResponse((response) => response.url().endsWith("/store/owned") && response.request().method() === "GET");
    await page.goto("/");
    await known;
    await expect(page.locator(".lobbyProfile").first()).toContainText("Marta");
    // Not from the page's start: React names its own things by chance too.
    await page.evaluate((chance) => void (Math.random = () => chance), CHANCE);
    await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
    await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(7);
  }

  for (const language of LANGUAGES) {
    for (const size of SIZES) {
      test(`the owner's charged tile opens a tile of a bot: ${size.width} px, ${language}`, async ({ page }) => {
        test.setTimeout(100_000);
        await start(page, size, language, ["slam.lightning"]);
        await expect(page.locator(".chargeMark")).toHaveCount(1);
        await playOn(page, async () => (await page.locator(".chargeMark").count()) === 0);
        await expect(page.locator(".revealedTile")).toHaveCount(1);
        await expect(page.locator(".revealedTile:not([data-turn]) .dominoTile")).toBeVisible();
        await shoot(page, `sp-open-${language}`, size);
        if (language === "en") expect((await openTiles(page))[0]).toMatch(/^AI [123]: \d-\d, seen by everyone$/u);
      });
    }
  }

  test("there is no charge for who does not own it", async ({ page }) => {
    await start(page, SIZES[0]!, "en", ["slam.phoenix"]);
    await playOn(page, async () => (await page.locator(".playedTileWithLabel").count()) > 0);
    await page.waitForTimeout(2_000);
    await expect(page.locator(".chargeMark, .revealedTile")).toHaveCount(0);
  });
});

test("in a room of the real server the owner's charged tile opens a tile, and only the owner is told of the charge", async ({ browser }) => {
  test.skip(!CUP_RUN || process.env.E2E_DATABASE_URL === undefined, `${CUP_RUN_NOTE}, and E2E_DATABASE_URL for an account that owns it`);
  test.setTimeout(150_000);
  const database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
  const account = async (name: string): Promise<string> => {
    const [id, token, now] = [randomUUID(), randomUUID(), Date.now()];
    const username = `${name}${String(now).slice(-6)}`;
    await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-01', $3, $3)", [id, username, now]);
    await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
    if (name === "owner") await database.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, -1, 'store_purchase', 'slam.lightning', $3)", [randomUUID(), id, now]);
    return token;
  };
  const visit = async (token: string, size: Size, sent: string[]): Promise<Page> => {
    const context = await browser.newContext({ viewport: size, reducedMotion: "no-preference" });
    await context.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [TOKEN_KEY, token]);
    const page = await context.newPage();
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => void sent.push(String(payload))));
    await page.goto("/");
    await page.getByRole("button", { name: "Multiplayer", exact: true }).first().click();
    return page;
  };
  const [toOwner, toGuest]: [string[], string[]] = [[], []];
  const owner = await visit(await account("owner"), { width: 1366, height: 768 }, toOwner);
  await owner.getByRole("button", { name: /Create room/ }).first().click();
  const dialog = owner.getByRole("dialog");
  // The charge comes in one of the rounds: here there is one.
  await dialog.getByRole("spinbutton").first().fill("1");
  await dialog.getByRole("button", { name: "Create room", exact: true }).click();
  const guest = await visit(await account("guest"), { width: 390, height: 844 }, toGuest);
  await database.end();
  await guest.getByRole("button", { name: "Join", exact: true }).first().click();
  await guest.getByRole("button", { name: "Choose seat" }).first().click();
  await expect(owner.locator(".mpSeatGrid")).toContainText("guest");
  await owner.getByRole("button", { name: "Fill bots", exact: true }).click();
  await owner.getByRole("button", { name: "Start", exact: true }).click();
  await expect(owner.locator(".chargeMark")).toHaveCount(1, { timeout: 30_000 });
  await expect(guest.locator(".mpmHandTile")).toHaveCount(7);
  await expect(guest.locator(".chargeMark")).toHaveCount(0);

  let done = false;
  const guestPlays = playOn(guest, async () => done);
  await playOn(owner, async () => (await owner.locator(".chargeMark").count()) === 0);
  const seen = async (page: Page) => (await page.locator("[data-revealed]").count()) === 1;
  await expect.poll(() => seen(owner)).toBe(true);
  await expect.poll(() => seen(guest)).toBe(true);
  done = true;
  await guestPlays;
  expect(toOwner.some((frame) => frame.includes("chargedTile"))).toBe(true);
  expect(toGuest.filter((frame) => frame.includes("chargedTile"))).toEqual([]);
  for (const page of [owner, guest]) await page.context().close();
});
