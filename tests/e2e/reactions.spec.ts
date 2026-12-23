import type { PlacedTile, Seat } from "@domino-poker/core/classic";
import { STICKER_PACKS, type classic, type ReactionId } from "@domino-poker/shared";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { fullLine } from "../../apps/web/test/classic/lines";
import { human, listFrame, playingTable, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { reply, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { keyOf } from "../../apps/web/test/publicKey";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { openRoomTable } from "./room-table";

// Reactions at the tables of all three online games, whose server is the test: where the bubbles,
// the button and the menu stand at each size, measured against all that a player must see; and
// that the game goes on under them. On the real server they are in reactions-live.spec.ts.
//
// REACTION_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.REACTION_SHOTS_DIR;
const TOKEN_KEY = "domino-poker-auth-token";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
const LANGUAGES = shots === undefined ? ["en"] : ["en", "lv"];
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
];
type Size = (typeof SIZES)[number];

/** What the account at the page has bought, and what the server says it is. */
const OWNED = ["stickers.respect"];
const ANSWERS = {
  "/auth/me": { user: { id: "e2e", publicKey: keyOf("e2e"), username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 5_000 },
  "/store/owned": { owned: OWNED },
  "/store/loadout": { loadout: {}, public: {}, saved: true }
};

interface OpenTable {
  /** The server says that a seat has reacted. */
  readonly react: (seat: number, id: ReactionId) => void;
  readonly refuse: (code: "reaction_not_owned" | "reaction_rate_limited") => void;
  /** What the server was told: reactions, and tiles played. */
  readonly reactions: readonly string[];
  readonly moves: readonly unknown[];
}
type Open = (page: Page) => Promise<OpenTable>;

const signIn = (page: Page) => page.addInitScript((key) => localStorage.setItem(key, "e2e"), TOKEN_KEY);

/** All that can be worn at an avatar: with it, least room is left. */
const WORN = { title: "title.table-legend", plate: "plate.gold", frame: "frame.gold-casino" };
/** The third of them is a guest. */
const PEOPLE = [{ publicKey: keyOf("e2e"), loadout: WORN }, { publicKey: keyOf("u-janis"), loadout: WORN }, {}, { publicKey: keyOf("u-cids"), loadout: WORN }] as const;

const openDomino: Open = async (page) => {
  await signIn(page);
  const table = await openRoomTable(page, { done: 0, trick: [[6, 4], [6, 2], [6, 3]], first: 1, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 0 }, [], ANSWERS, PEOPLE);
  return {
    react: (seat, reactionId) => table.tell({ type: "REACTION_RECEIVED", seat, reactionId } as never),
    refuse: (code) => table.tell({ type: "ERROR", code, message: "no" } as never),
    reactions: table.reactions,
    moves: table.moves
  };
};

/** The tiles that Lightning turned up lie open too: here nothing more can be on a table. */
const openCup: Open = async (page) => {
  let socket: WebSocketRoute | null = null;
  const reactions: string[] = [];
  const moves: unknown[] = [];
  let asked = "";
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  const open = (seat: 0 | 1 | 2 | 3, tiles: readonly (readonly [number, number])[]) => tiles.map(([side1, side2]) => ({ seat, tile: { side1, side2 } }));
  const input: SeatFrameInput = {
    seats: seatsOf({ 0: { bid: 2, avatar: "avatar-01", loadout: WORN }, 1: { bid: 1 }, 2: { bid: 3, loadout: WORN }, 3: { bid: 0, presence: "online", loadout: WORN } }),
    game: {
      phase: "playing", currentPlayerIndex: 0, turnId: "t1", deadlineAt: 1_024_000, trickLeaderIndex: 1, requiredNumber: 6, leadTile: { side1: 6, side2: 4 },
      currentTrick: [[6, 4], [6, 2], [6, 3]].map(([side1, side2], nth) => ({ playerIndex: nth + 1, tile: { side1: side1!, side2: side2! }, ...(nth === 0 ? { declaredNumber: 6 } : {}) })),
      revealed: [...open(1, [[4, 4], [5, 1]]), ...open(2, [[5, 5], [4, 2]]), ...open(3, [[2, 2], [3, 1]])],
      eventSeq: 9
    } as never,
    hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]].map(([side1, side2]) => ({ side1: side1!, side2: side2! }))
  };
  await mockCup(page, STATES.playing);
  for (const [path, body] of Object.entries(ANSWERS).slice(1)) await page.route((url) => Number(url.port) === serverPort && url.pathname === path, (route) => route.fulfill({ headers: CORS, body: JSON.stringify(body) }));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; requestId?: string; clientTime?: number; topics?: string[]; reactionId?: string; tile?: unknown };
        if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send({ type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        if (message.type === "CUP_TABLE_REACTION_SEND") {
          asked = message.requestId!;
          reactions.push(message.reactionId!);
        }
        if (message.type === "CUP_TABLE_MOVE") moves.push(message.tile);
        if (message.type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        send(seatFrame(input));
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(7);
  const { cupId, stage, tableNo } = seatFrame(input).view;
  return { react: (seat, reactionId) => send({ type: "CUP_TABLE_REACTION", cupId, stage, tableNo, seat, reactionId }), refuse: (code) => send(reply(asked, code)), reactions, moves };
};

const SITTING = [
  human("Marta", { avatar: "avatar-01", publicKey: keyOf("e2e"), loadout: WORN }),
  human("Janis", { avatar: "avatar-02", publicKey: keyOf("u-janis"), loadout: WORN }),
  human("Aleks77", { avatar: "avatar-03", loadout: WORN }),
  human("Cids", { avatar: "avatar-04", publicKey: keyOf("u-cids"), loadout: WORN })
] as unknown as classic.ClassicRoomView["seats"];

/** A long line, and hands that are still full. `you`: null for one who watches. */
const openClassicAs = (you: Seat | null, turn: Seat = 0): Open => async (page) => {
  let socket: WebSocketRoute | null = null;
  const reactions: string[] = [];
  const moves: unknown[] = [];
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  const line = fullLine().slice(0, 21).map((tile, nth) => ({ ...tile, seat: (nth % 4) as Seat })) as PlacedTile[];
  const [end] = [line.at(-1)!.right];
  const hand = [[end, 6], [1, 2], [0, 6], [4, 4], [0, 1], [2, 2], [5, 5]].map(([side1, side2]) => ({ side1, side2 }));
  const table = () => playingTable({ turnClock: { opensAt: Date.now(), endsAt: Date.now() + 20_000 } }, { line: { tiles: line, first: 0 }, turn, handCounts: [7, 7, 7, 7], ...(you === null ? { hand: undefined } : { hand }) } as never);
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem("domino-poker-classic-tutorial", "used"));
  await page.route((url) => Number(url.port) === serverPort, (route) => {
    const answer = (ANSWERS as Readonly<Record<string, unknown>>)[new URL(route.request().url()).pathname];
    return route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, body: JSON.stringify(answer ?? {}) });
  });
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime, reactionId, tile } = JSON.parse(String(data)) as { type: string; clientTime?: number; reactionId?: string; tile?: unknown };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        if (type === "CLASSIC_REACTION_SEND") reactions.push(reactionId!);
        if (type === "CLASSIC_PLAY") moves.push(tile);
        if (type === "CLASSIC_LIST_SUBSCRIBE" && you === null) send(listFrame([summary({ owner: SITTING[0] as never, state: "PLAYING", seats: SITTING })], Date.now()));
        if (type !== (you === null ? "CLASSIC_VIEW" : "CLASSIC_LIST_SUBSCRIBE")) return;
        send(roomFrame({ state: "PLAYING", seats: SITTING, pot: 0 }, you, Date.now()));
        send(stateFrame(table(), you, Date.now()));
      });
    }
  );
  await page.goto("/#classic-rooms");
  if (you === null) await page.locator(".classicRoomWatch").click();
  await expect(page.locator(".classicLine .classicTile")).toHaveCount(21);
  // The beginning of the player's turn closes any card.
  if (you === turn) await expect(page.locator(".classicPill")).toBeVisible();
  return { react: (seat, reactionId) => send({ type: "CLASSIC_REACTION", roomId: "room-1", seat, reactionId }), refuse: (code) => send({ type: "CLASSIC_ERROR", code, roomId: "room-1" }), reactions, moves };
};
const openClassic = openClassicAs(0);

const GAMES = [
  { game: "domino", open: openDomino, skip: false, note: "" },
  { game: "classic", open: openClassic, skip: !CLASSIC_RUN, note: CLASSIC_RUN_NOTE },
  { game: "cup", open: openCup, skip: !CUP_RUN, note: CUP_RUN_NOTE }
] as const;

/** All that a player must see at a table: tiles, numbers, clocks, names and buttons. The rest is felt and faces. */
const MUST_BE_SEEN = [
  ".playedTileWithLabel", ".trickInfo", ".humanTileButton", ".hiddenTile", ".revealedTile", ".playerStats", ".yourTurnIndicator", ".hintButton", ".infoPanel", ".profileName", ".profileTitle", ".mpSeatStatus", ".cupTablePill", ".cupTableChatDock",
  ".mpmTrickTile", ".mpmHandTile", ".mpmBadge", ".mpmTableTopLabel", ".mpmSummary", ".mpmLeaveButton", ".mpmProfileTitle", ".cupTableChatToggle",
  ".classicTile", ".classicBack", ".classicRow", ".classicPill", ".classicChip", ".classicCount", ".classicChatToggle", ".classicRoundNo", ".classicChatDock",
  ".safeControls .uiIconButton", ".reactionButton", ".avatarRankBadge"
].join(", ");

/** What of the table a part covers, in words; a hair's breadth is not covering. */
function coveredBy(part: Locator): Promise<string[]> {
  return part.evaluate((element, seen) => {
    const at = element.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(seen)]
      .filter((each) => each !== element && !element.contains(each) && each.getClientRects().length > 0 && getComputedStyle(each).visibility !== "hidden")
      .filter((each) => {
        const box = each.getBoundingClientRect();
        return Math.min(box.right, at.right) - Math.max(box.left, at.left) > 0.5 && Math.min(box.bottom, at.bottom) - Math.max(box.top, at.top) > 0.5;
      })
      .map((each) => `${each.className} "${each.textContent?.slice(0, 20)}"`);
  }, MUST_BE_SEEN);
}

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.locator("img[data-sticker]").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode().catch(() => undefined))));
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

const bubbles = (page: Page) => page.locator(".reactionBubble .reactionBox");
const button = (page: Page) => page.locator(".reactionButton");
const menu = (page: Page) => page.locator(".reactionMenu");
/** The bubbles stay long enough to be measured and photographed. */
const holdBubbles = (page: Page) =>
  page.addInitScript(() => {
    const plain = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => plain(run, ms === 2_500 ? 20_000 : ms, ...rest)) as typeof window.setTimeout;
  });

for (const { game, open, skip, note } of GAMES) {
  test.describe(game, () => {
    test.skip(skip, note);
    for (const size of SIZES) {
      for (const language of LANGUAGES) {
        test(`bubbles, button and menu cover nothing of the game: ${size.width} px, ${language}`, async ({ page }) => {
          await page.setViewportSize(size);
          await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
          await holdBubbles(page);
          const table = await open(page);
          // The menu first: with the player's own reaction the wait for the next one begins.
          await button(page).click();
          await expect(menu(page)).toBeVisible();
          await shoot(page, `${game}-menu-${language}`, size);
          const at = (await menu(page).boundingBox())!;
          expect(at.x).toBeGreaterThanOrEqual(0);
          expect(at.x + at.width).toBeLessThanOrEqual(size.width);
          expect(at.y + at.height).toBeLessThanOrEqual(size.height);
          expect((await coveredBy(menu(page))).filter((what) => /humanTileButton|mpmHandTile|classicTile|yourTurnIndicator/u.test(what))).toEqual([]);
          await menu(page).locator("[data-foreign]").first().click();
          await shoot(page, `${game}-price-${language}`, size);
          await page.keyboard.press("Escape");
          await expect(menu(page)).toHaveCount(0);

          for (const [seat, id] of ["sticker.bravo", "sticker.mind-blown", "😂", "sticker.cool-boss"].entries()) table.react(seat, id as ReactionId);
          await expect(bubbles(page)).toHaveCount(4);
          await shoot(page, `${game}-bubbles-${language}`, size);
          const covered: string[] = [];
          for (let nth = 0; nth < 4; nth += 1) {
            const one = bubbles(page).nth(nth);
            covered.push(...(await coveredBy(one)).map((what) => `bubble of ${nth}: ${what}`));
            const box = (await one.boundingBox())!;
            expect(box.x, "inside the window").toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(size.width);
            expect(box.y + box.height).toBeLessThanOrEqual(size.height);
          }
          covered.push(...(await coveredBy(button(page))).map((what) => `button: ${what}`));
          expect(covered).toEqual([]);
        });
      }
    }

    for (const size of [SIZES[1]!, SIZES[3]!]) {
      test(`a reaction is sent once, and a tile is played with the menu open: ${size.width} px`, async ({ page }) => {
        await page.setViewportSize(size);
        const table = await open(page);
        await button(page).click();
        // Whoever presses twice does not play what is under the menu.
        await menu(page).getByRole("button", { name: "😎" }).dblclick();
        await expect.poll(() => table.reactions).toEqual(["😎"]);
        await expect(bubbles(page)).toHaveCount(1);
        await expect(button(page)).toHaveAttribute("data-waits", "true");
        await expect(menu(page)).toHaveCount(0);

        await button(page).click();
        await expect(menu(page)).toContainText(/Wait \d s/u);
        await menu(page).getByRole("button", { name: "😂" }).click({ force: true });
        expect(table.reactions).toEqual(["😎"]);
        expect(table.moves).toEqual([]);
        // The first press on the player's tile is for the tile, not only for the menu.
        await page.locator(".humanTileButton, .mpmHandTile, .classicHandTile.can").filter({ visible: true }).first().click();
        await expect.poll(() => table.moves.length).toBe(1);
        await expect(menu(page)).toHaveCount(0);
      });

      test(`who is muted is not seen, nor anybody once all are hidden: ${size.width} px`, async ({ page }) => {
        await page.setViewportSize(size);
        await holdBubbles(page);
        const table = await open(page);
        const cids = page.locator('.reactionBubble[data-at="3"]');
        table.react(3, "sticker.victory");
        await expect(cids).toHaveCount(1);
        await page.getByRole("button", { name: "Profile of Cids" }).filter({ visible: true }).first().click();
        const card = page.locator(".playerCardDialog");
        await shoot(page, `${game}-card-en`, size);
        await card.getByRole("button", { name: "Mute", exact: true }).click();
        await expect(card.getByRole("button", { name: "Unmute" })).toBeVisible();
        await shoot(page, `${game}-muted-en`, size);
        await page.keyboard.press("Escape");
        await expect(cids).toHaveCount(0);
        table.react(3, "😂");
        table.react(2, "😂");
        await expect(bubbles(page)).toHaveCount(1);
        await expect(cids).toHaveCount(0);

        await button(page).click();
        await menu(page).getByRole("checkbox", { name: "Hide all" }).setChecked(true);
        await expect(bubbles(page)).toHaveCount(0);
        await shoot(page, `${game}-hidden-en`, size);
        expect(table.reactions).toEqual([]);
      });
    }

    test("by the keyboard: open, choose, and the focus is back on the button", async ({ page }) => {
      await page.setViewportSize(SIZES[1]!);
      const table = await open(page);
      await button(page).focus();
      await page.keyboard.press("Enter");
      await expect(menu(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
      await expect(button(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu(page)).toBeFocused();
      for (let step = 0; step < 6 && !(await page.evaluate(() => document.activeElement?.getAttribute("data-reaction") === "🙂")); step += 1) await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect.poll(() => table.reactions).toEqual(["🙂"]);
      await expect(button(page)).toBeFocused();
    });
  });
}

test("who watches a Classic table sees the reactions, and has no button", async ({ page }) => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  const table = await openClassicAs(null)(page);
  table.react(0, "sticker.respect");
  await expect(bubbles(page)).toHaveCount(1);
  await expect(button(page)).toHaveCount(0);
});

test("against the computer there are no reactions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".humanTileButton")).toHaveCount(7);
  await expect(button(page)).toHaveCount(0);
});

test("each sticker moves in its own way, stands still for who asked for less motion, and is gone in two and a half seconds", async ({ browser }) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    const context = await browser.newContext({ viewport: SIZES[1]!, reducedMotion });
    const page = await context.newPage();
    const table = await openDomino(page);
    const motions = new Set<string>();
    for (const id of Object.values(STICKER_PACKS).flat()) {
      table.react(1, id);
      const sticker = page.locator(`.reactionBubble [data-sticker="${id.slice("sticker.".length)}"]`);
      await expect(sticker).toBeVisible();
      for (const motion of await sticker.evaluate((element) => element.getAnimations().filter(({ playState }) => playState === "running").map((each) => (each as CSSAnimation).animationName))) motions.add(motion);
    }
    expect([...motions]).toHaveLength(reducedMotion === "reduce" ? 0 : 16);
    await expect(bubbles(page)).toHaveCount(1);
    await expect(bubbles(page)).toHaveCount(0, { timeout: 3_200 });
    await context.close();
  }
});

test("pictures of all the stickers at a table", async ({ page }) => {
  test.skip(shots === undefined, "only for REACTION_SHOTS_DIR");
  test.setTimeout(60_000);
  for (const size of [SIZES[0]!, SIZES[3]!]) {
    await page.setViewportSize(size);
    if (size === SIZES[0]) await holdBubbles(page);
    const table = await openDomino(page);
    for (const [pack, stickers] of Object.entries(STICKER_PACKS)) {
      for (const [seat, id] of stickers.entries()) table.react(seat, id);
      await expect(bubbles(page)).toHaveCount(4);
      await shoot(page, `sixteen-${pack}`, size);
    }
  }
});
