import type { PublicLoadout, RoomSeatView, RoomView, ServerEvent } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { SCENE_LOOKS } from "../../apps/web/lib/theme";
import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { serverPort } from "./ports";
import { readings } from "./readable";
import { samePicture } from "./same-picture";

// What each player's tiles are made of, at the tables of Domino Poker: a tile in the trick
// is made of what its player chose, whoever watches, and the hand of what the viewer chose.
// The switch "Show all tiles the same" draws them all as the standard one, at an open table
// at once. The server is played by the test; the game against bots is a real one.
//
// TABLE_SHOTS_DIR names a folder to also write each table's picture to.

const shots = process.env.TABLE_SHOTS_DIR;

const COMPUTERS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 }
] as const;
const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 640 }
] as const;
const SIZES = [...COMPUTERS, ...PHONES] as const;
type Size = (typeof SIZES)[number];

const NOW = Date.UTC(2026, 11, 22, 12);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS"
};
const SWITCH = "domino-poker-uniform-tiles";
const NAMES = ["Marta", "Janis", "Aleks77", "Cids"] as const;

/** What the four players wear, by their seat in the room. */
type Materials = readonly (string | undefined)[];
const NOBODY: Materials = [undefined, undefined, undefined, undefined];
const FOUR: Materials = ["jade", "walnut", "marble", "gold"];
const OTHERS: Materials = ["crystal", "obsidian", "gold", "jade"];

test.use({ contextOptions: { reducedMotion: "reduce" } });

/** Without what moves by itself: two pictures of one table are then the same to the pixel. */
const STILL =
  ".gameShell { background: #14201c !important } .gameShell::before, .gameShell::after { display: none !important } *, *::before, *::after { backdrop-filter: none !important } [role=timer] { opacity: 0 !important }";

async function picture(page: Page, still: boolean): Promise<Buffer> {
  await page.addStyleTag({ content: `nextjs-portal { display: none } ${still ? STILL : ""}` });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(400);
  return page.screenshot({ animations: "disabled" });
}

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await picture(page, name.startsWith("plain"));
  await page.screenshot({ animations: "disabled", path: `${shots}/${name}-${width}.png` });
}

/** The page is put in a theme once the table is there. */
const putOn = (page: Page, theme: string) => page.evaluate((id) => void (document.documentElement.dataset.theme = id), theme);

// ---- a room with other players ----

const roomOf = (materials: Materials): RoomView => ({
  id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "IN_GAME", seatsFilled: 4, seatsTotal: 4,
  hostDisplayId: "Marta", createdAt: NOW, expiresAt: NOW + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0,
  seats: NAMES.map<RoomSeatView>((displayId, index) => {
    const loadout: PublicLoadout | undefined = materials[index] === undefined ? undefined : { material: `mat.${materials[index]}` };
    return { index, kind: "human", displayId, isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, ...(loadout && { loadout }) };
  })
});

/** Janis leads; the plain tile, the trump, the ace that follows, and one more. */
const TRICK = [[1, [5, 2]], [2, [1, 1]], [3, [5, 5]], [0, [5, 4]]] as const;
const HAND = [[6, 6], [5, 3], [4, 0], [2, 0], [3, 3], [6, 1], [5, 0]] as const;
const tileOf = ([side1, side2]: readonly [number, number]) => ({ side1, side2 });

interface Moment {
  /** Whose screen it is. */
  readonly viewer?: number;
  /** How many tiles of the trick lie on the table; after three it is Marta's turn. */
  readonly played: 3 | 4;
  /** The table says of the trick that it was led with a trump. */
  readonly isTrumpLead?: boolean;
}

function snapshotOf({ viewer = 0, played, isTrumpLead = false }: Moment): ServerEvent {
  const snapshot = {
    gameId: "r1", phase: "playing", currentRound: 1, totalRounds: 7, dealerIndex: 0, currentPlayerIndex: played === 3 ? 0 : 2, trickLeaderIndex: 1,
    isTrumpLead, isAceLead: false, leadTile: tileOf([5, 2]), requiredNumber: 5,
    currentTrick: TRICK.slice(0, played).map(([playerIndex, tile], at) => ({ playerIndex, tile: tileOf(tile), ...(at === 0 ? { declaredNumber: 5 } : {}) })),
    completedTricks: [], trickWinners: [], trickValidations: [],
    players: NAMES.map((_, index) => ({
      playerId: `p${index}`, name: `Player ${index}`, seatIndex: index, isAI: false, status: "active", connectionState: "connected",
      inactiveScore: 0, autoPlayEnabled: false, bid: 2, tricksWon: 0, totalScore: 0, handCount: 7
    })),
    eventSeq: 1, deadlineAt: NOW + 24_000, turnId: "t1", viewerPlayerId: `p${viewer}`, hand: HAND.map(tileOf)
  };
  return { type: "STATE_SNAPSHOT", roomId: "r1", seq: 1, serverNow: NOW, snapshot } as unknown as ServerEvent;
}

async function openTable(page: Page, size: Size, materials: Materials, moment: Moment, uniform = false): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  if (uniform) await page.addInitScript((key) => localStorage.setItem(key, "on"), SWITCH);
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  const viewer = moment.viewer ?? 0;
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws: WebSocketRoute) =>
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        const send = (event: object) => ws.send(JSON.stringify(event));
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: NOW });
        if (type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "e2e", playerId: `p${viewer}`, displayId: NAMES[viewer], reconnectToken: "e2e", serverNow: NOW });
        send({ type: "LOBBY_STATE", rooms: [], onlineCount: 4 });
        send({ type: "ROOM_VIEW", room: roomOf(materials) });
        send(snapshotOf(moment));
      })
  );
  await page.goto("/");
  await expect(page.locator(TRICK_TILES)).toHaveCount(moment.played);
}

const TRICK_TILES = ".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile";
const HAND_TILES = ".humanTileButton .dominoTile, .mpmHandTile .dominoTile";

test("the table says in words that can be read, in every look, that a trump was led", async ({ page }) => {
  await openTable(page, COMPUTERS[1], NOBODY, { played: 3, isTrumpLead: true });
  const said = page.locator(".trickInfo");
  await expect(said).toHaveText("Trump");
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  const unread: string[] = [];
  for (const look of [null, ...THEME_SLUGS, ...SCENE_LOOKS]) {
    if (look !== null) await putOn(page, look);
    // Words that are not found at all are not read either.
    const contrast = (await readings(page, said))[0]?.contrast ?? 0;
    if (contrast < 4.5) unread.push(`${look ?? "the standard look"}: ${contrast.toFixed(2)}`);
  }
  expect(unread).toEqual([]);
});

/** What each tile is made of, in the order they were played or are held. */
const made = (page: Page, tiles: string): Promise<(string | undefined)[]> =>
  page.locator(tiles).evaluateAll((all) => all.map((tile) => (tile as HTMLElement).dataset.mat));

const ofThePlayers = (materials: Materials): Materials => TRICK.map(([seat]) => materials[seat]);
const all = (material: string | undefined): Materials => HAND.map(() => material);

for (const size of SIZES) {
  test(`every tile in a trick is made of what its player chose, the hand of what the viewer chose (${size.width}px)`, async ({ page }) => {
    await openTable(page, size, FOUR, { played: 4 });
    expect(await made(page, TRICK_TILES)).toEqual(ofThePlayers(FOUR));
    expect(await made(page, HAND_TILES)).toEqual(all("jade"));
    await shoot(page, "four", size);
    await putOn(page, "rain");
    await shoot(page, "four-rain", size);
  });

  test(`in the viewer's turn the hand says what may be played (${size.width}px)`, async ({ page }) => {
    await openTable(page, size, OTHERS, { played: 3 });
    expect(await made(page, HAND_TILES)).toEqual(all("crystal"));
    const states = await page.locator(HAND_TILES).evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLElement).dataset.st));
    expect(states).toEqual(["off", "", "off", "off", "off", "off", ""]);
    await shoot(page, "turn", size);
    await putOn(page, "rain");
    await shoot(page, "turn-rain", size);
  });

  test(`with all tiles the same the table is to the pixel the one where nobody chose anything (${size.width}px)`, async ({ page, context }) => {
    await openTable(page, size, NOBODY, { played: 4 });
    const plain = await picture(page, true);
    await shoot(page, "plain", size);
    const other = await context.newPage();
    await openTable(other, size, FOUR, { played: 4 }, true);
    expect(await made(other, TRICK_TILES)).toEqual(ofThePlayers(NOBODY));
    await shoot(other, "same", size);
    // A busy computer may still be drawing: what differs then is gone in the next picture.
    await expect(async () => expect(await samePicture(await picture(other, true), plain)).toBe(true)).toPass({ timeout: 10_000 });
  });
}

for (const size of PHONES) {
  test(`a tile of the hand is pressed where it is seen, to its very edges (${size.width}px)`, async ({ page }) => {
    await openTable(page, size, NOBODY, { played: 3 });
    const reached = await page.locator(HAND_TILES).evaluateAll((tiles) =>
      tiles.map((tile) => {
        const { left, right, top, bottom } = tile.getBoundingClientRect();
        const corners = [left + 4, right - 4].flatMap((x) => [top + 4, bottom - 4].map((y) => [x, y] as const));
        return corners.filter(([x, y]) => document.elementFromPoint(x, y)?.closest("button") === tile.closest("button")).length;
      })
    );
    expect(reached).toEqual(HAND.map(() => 4));
  });
}

test("who sees the trick from another seat sees the same tiles, and their own hand", async ({ page }) => {
  await openTable(page, COMPUTERS[0], FOUR, { played: 4, viewer: 2 });
  expect(await made(page, TRICK_TILES)).toEqual(ofThePlayers(FOUR));
  expect(await made(page, HAND_TILES)).toEqual(all("marble"));
});

/** The lobby's settings. A press on a page that is still loading may do nothing: it is pressed again. */
async function openSettings(page: Page): Promise<void> {
  await expect(async () => {
    if (!(await page.locator(".settingsDialog").isVisible())) await page.locator(".lobbySettingsButton").click({ timeout: 1_000 });
    await expect(page.locator(".settingsDialog")).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 20_000 });
}

test("the switch in the settings changes a table open in another tab at once", async ({ page, context }) => {
  await openTable(page, COMPUTERS[1], FOUR, { played: 4 });
  const lobby = await context.newPage();
  await lobby.setViewportSize(COMPUTERS[1]);
  await lobby.goto("/");
  await openSettings(lobby);
  const all = lobby.getByLabel("Show all tiles the same");
  await all.check({ force: true });
  await expect.poll(() => made(page, TRICK_TILES)).toEqual(ofThePlayers(NOBODY));
  await all.uncheck({ force: true });
  await expect.poll(() => made(page, TRICK_TILES)).toEqual(ofThePlayers(FOUR));
});

// ---- the settings ----

for (const size of SIZES) {
  for (const language of ["en", "lv"]) {
    test(`the switch is in the settings, between the sound and the glass (${size.width}px, ${language})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
      await page.goto("/");
      await openSettings(page);
      const dialog = page.locator(".settingsDialog");
      await expect(dialog.locator(".settingsSectionTitle").nth(2)).toHaveText(language === "lv" ? "Galds" : "Table");
      const rows = dialog.locator(".tableSettings label");
      await expect(rows).toHaveCount(6);
      const row = rows.first();
      await row.scrollIntoViewIfNeeded();
      expect(await rows.locator("> span:first-child").evaluateAll((all) => all.map((words) => words.scrollWidth <= words.clientWidth && words.getClientRects().length === 1))).toEqual([true, true, true, true, true, true]);
      await row.click();
      await expect(row.getByRole("checkbox")).toBeChecked();
      await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shoot(page, `settings-${language}`, size);
      if (language === "lv") {
        await putOn(page, "rain");
        await shoot(page, "settings-rain", size);
      }
      await page.reload();
      await openSettings(page);
      await expect(row.getByRole("checkbox")).toBeChecked();
    });
  }
}

// ---- a game against bots ----

/** Plays on until the player's own tile lies in the trick. */
async function playOwnTile(page: Page): Promise<void> {
  // A dialog lies over the hand: it is answered first.
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const tile = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  const own = page.locator('.playedTileWithLabel:has-text("Marta") .dominoTile, .mpmTrickTile .dominoTile[data-mat="marble"]');
  await expect(async () => {
    if ((await own.count()) === 0) await ((await question.count()) > 0 ? question : tile).click({ timeout: 300 }).catch(() => undefined);
    await expect(own).toHaveCount(1, { timeout: 200 });
  }).toPass({ timeout: 60_000 });
}

for (const size of [COMPUTERS[0], COMPUTERS[1], PHONES[0], PHONES[1]]) {
  test(`against bots the player's hand and their tile in the trick are made of what they chose (${size.width}px)`, async ({ page }) => {
    test.setTimeout(90_000);
    const look = { material: "mat.marble" };
    const answers: Readonly<Record<string, unknown>> = {
      "/auth/me": { user: { id: "table-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language: "en" },
      "/store/owned": { owned: ["mat.marble"] },
      "/store/loadout": { loadout: look, public: look, saved: true }
    };
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "table-e2e-token"));
    await page.route((url) => Number(url.port) === serverPort, (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? {}) });
    });
    await page.goto("/");
    await expect(page.locator(".lobbyProfile")).toContainText("Marta");
    await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
    await expect(page.locator(HAND_TILES)).toHaveCount(7);
    expect(await made(page, HAND_TILES)).toEqual(all("marble"));
    await playOwnTile(page);
    // The bots' are of materials of their own, never the player's: this game's bots cannot have marble.
    expect((await made(page, TRICK_TILES)).filter((material) => material === "marble")).toEqual(["marble"]);
    if (shots !== undefined) await page.screenshot({ path: `${shots}/bots-${size.width}.png` });
  });
}
