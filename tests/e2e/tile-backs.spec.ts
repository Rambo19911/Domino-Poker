import { STORE_CATALOG, type PublicLoadout, type RoomSeatView, type RoomView, type ServerEvent } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { human, listFrame, playingTable, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";

// The back a player chose for their tiles, as the others see it: on every tile of that
// player and on nobody else's, whole and not stretched, lying on its side where the tiles
// lie; and tables where nobody chose one, which look as before. The server is played by
// the test. Classic Domino's part runs with CLASSIC_E2E=1.
//
// BACK_SHOTS_DIR names a folder to also write each table's picture to.

const shots = process.env.BACK_SHOTS_DIR;

const COMPUTERS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 }
] as const;
const PHONE = { width: 390, height: 844 } as const;
const SIZES = [...COMPUTERS, PHONE] as const;
type Size = (typeof SIZES)[number];
const isPhone = (size: Size): boolean => size.width === PHONE.width;

const NOW = Date.UTC(2026, 11, 22, 12);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
const NAMES = ["Marta", "Long_Name_Of_20_Char", "Aleks77", "Cids"] as const;

/** What each of the four players wears, from the viewer on, clockwise. */
type Backs = readonly (string | undefined)[];
const NOBODY: Backs = [undefined, undefined, undefined, undefined];
const FOUR: Backs = ["back.emerald-geometry", "back.royal-velvet", "back.golden-filigree", "back.obsidian-circuit"];

const ON_SALE = STORE_CATALOG.filter(({ kind, hidden }) => kind === "tile_back" && hidden !== true).map(({ id }) => id);
/** Every back, three to a table: over all the tables each of them stands once, across the viewer, and lies twice, at the sides. */
const TABLES: readonly Backs[] = ON_SALE.map((id, at) => [undefined, id, ON_SALE[(at + 1) % ON_SALE.length], ON_SALE[(at + 2) % ON_SALE.length]]);

const wear = (back: string | undefined): { loadout?: PublicLoadout } => (back === undefined ? {} : { loadout: { back } });
const file = (back: string | undefined): string | undefined => back && `/assets/shop/${back.replace(".", "/")}.svg`;

test.use({ contextOptions: { reducedMotion: "reduce" } });

/** Without what moves by itself: two pictures of one table are then the same to the pixel. */
const STILL =
  ".gameShell { background: #14201c !important } .gameShell::before, .gameShell::after { display: none !important } *, *::before, *::after { backdrop-filter: none !important } [role=timer] { opacity: 0 !important }";

/** A guest has the standard look: the page is put in a theme once the table is there. */
async function putOn(page: Page, theme: string | undefined): Promise<void> {
  if (theme === undefined) return;
  await page.evaluate((id) => void (document.documentElement.dataset.theme = id), theme);
}

async function shoot(page: Page, name: string, size: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: `nextjs-portal { display: none } ${name.startsWith("plain") ? STILL : ""}` });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${size.width}.png` });
}

interface Look {
  readonly language?: string;
}

/** A page at a moment that does not pass, with its socket played by `answer`. */
async function open(page: Page, size: Size, { language = "en" }: Look, address: string, answer: (type: string, ws: WebSocketRoute) => void): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) =>
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") ws.send(JSON.stringify({ type: "PONG", clientTime, serverNow: NOW }));
        if (type === "HELLO") ws.send(JSON.stringify({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW }));
        answer(type, ws);
      })
  );
  // From another page: an address that differs by nothing would not load this one again.
  await page.goto("about:blank");
  await page.goto(address);
}

// ---- Domino Poker ----

function roomOf(backs: Backs): RoomView {
  const seats = NAMES.map<RoomSeatView>((displayId, index) => ({
    index, kind: "human", displayId, isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, ...wear(backs[index])
  }));
  return {
    id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "IN_GAME", seatsFilled: 4, seatsTotal: 4,
    hostDisplayId: "Marta", createdAt: NOW, expiresAt: NOW + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats
  };
}

/** Everyone holds `tiles` tiles; the viewer's are open to the viewer. */
function snapshotOf(tiles: number): ServerEvent {
  const hand = ([[6, 6], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]] as const).slice(0, tiles);
  const snapshot = {
    gameId: "r1", phase: "playing", currentRound: 1, totalRounds: 7, dealerIndex: 1, currentPlayerIndex: 2, trickLeaderIndex: 2,
    isTrumpLead: false, isAceLead: false, currentTrick: [], completedTricks: [], trickWinners: [], trickValidations: [],
    players: NAMES.map((_, index) => ({
      playerId: `p${index}`, name: `Player ${index}`, seatIndex: index, isAI: false, status: "active", connectionState: "connected",
      inactiveScore: 0, autoPlayEnabled: false, bid: 2, tricksWon: 0, totalScore: 0, handCount: tiles
    })),
    eventSeq: 1, deadlineAt: NOW + 24_000, turnId: "t1", viewerPlayerId: "p0", hand: hand.map(([side1, side2]) => ({ side1, side2 }))
  };
  return { type: "STATE_SNAPSHOT", roomId: "r1", seq: 8 - tiles, serverNow: NOW, snapshot } as unknown as ServerEvent;
}

/** A Domino Poker table; gives the way to have it go on with fewer tiles. */
async function openPoker(page: Page, size: Size, backs: Backs, look: Look = {}): Promise<(tiles: number) => Promise<void>> {
  let socket: WebSocketRoute | undefined;
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await open(page, size, look, "/", (type, ws) => {
    if (type !== "HELLO") return;
    socket = ws;
    for (const event of [{ type: "LOBBY_STATE", rooms: [], onlineCount: 4 }, { type: "ROOM_VIEW", room: roomOf(backs) }, snapshotOf(7)]) ws.send(JSON.stringify(event));
  });
  await expect(page.locator(isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4);
  return async (tiles) => {
    socket?.send(JSON.stringify(snapshotOf(tiles)));
    await expect(page.locator(".hiddenTile")).toHaveCount(3 * tiles);
  };
}

// ---- Classic Domino ----

type Seated = ReturnType<typeof human>;

/** Classic Domino's table; `watching`: from the rooms' list, with nobody's hand open. */
async function openClassic(page: Page, size: Size, backs: Backs, look: Look & { readonly watching?: boolean } = {}): Promise<void> {
  const [first, second, third, fourth] = NAMES.map((name, index) => human(name, { avatar: `avatar-0${index + 1}`, ...wear(backs[index]) })) as [Seated, Seated, Seated, Seated];
  const seats = [first, second, third, fourth] as const;
  const you = look.watching ? null : 0;
  await open(page, size, look, "/#classic-rooms", (type, ws) => {
    const send = (frame: object) => ws.send(JSON.stringify(frame));
    if (type === "CLASSIC_LIST_SUBSCRIBE" && look.watching) send(listFrame([summary({ owner: first, state: "PLAYING", seats })], NOW));
    if (type !== (look.watching ? "CLASSIC_VIEW" : "CLASSIC_LIST_SUBSCRIBE")) return;
    send(roomFrame({ state: "PLAYING", seats, pot: 0 }, you, NOW));
    const { phase, ...table } = playingTable({ turnClock: { opensAt: NOW - 1_000, endsAt: NOW + 17_000 } }, { turn: 1, handCounts: [2, 7, 7, 7] });
    // Undefined is not sent: a watcher is told of no hand.
    send(stateFrame({ ...table, phase: look.watching ? { ...phase, hand: undefined, handCounts: [7, 7, 7, 7] } as typeof phase : phase }, you, NOW));
  });
  if (look.watching) await page.locator(".classicRoomWatch").click();
  await expect(page.locator(".classicProfile")).toHaveCount(4);
}

/** The tables of both games. */
const GAMES = [
  { game: "poker", openTable: openPoker as (page: Page, size: Size, backs: Backs, look?: Look) => Promise<unknown> },
  { game: "classic", openTable: openClassic }
] as const;

interface Drawn {
  readonly src: string | null;
  readonly lying: boolean;
  /** Widths and heights in the table's own pixels: the tile's box, and what is seen of the picture. */
  readonly tile: readonly [number, number];
  readonly seen: readonly [number, number];
  /** How far the picture's middle is from the tile's. */
  readonly off: number;
  /** The picture's own proportions, before it is turned. */
  readonly shape: number;
  readonly loaded: boolean;
}

function backsDrawn(page: Page): Promise<Drawn[]> {
  return page.locator(".hiddenTile").evaluateAll((tiles) =>
    Promise.all(
      tiles.map(async (tile) => {
        const at = tile.getBoundingClientRect();
        const scale = at.width / (tile as HTMLElement).offsetWidth;
        const picture = tile.querySelector("img");
        const loaded = picture === null ? false : await picture.decode().then(() => true, () => false);
        const box = picture?.getBoundingClientRect() ?? new DOMRect();
        return {
          src: picture?.getAttribute("src") ?? null,
          lying: at.width > at.height,
          tile: [Math.round(at.width / scale), Math.round(at.height / scale)] as const,
          seen: [Math.round(box.width / scale), Math.round(box.height / scale)] as const,
          off: Math.hypot(box.left + box.width / 2 - at.left - at.width / 2, box.top + box.height / 2 - at.top - at.height / 2),
          shape: picture === null ? 0 : picture.offsetWidth / picture.offsetHeight,
          loaded
        };
      })
    )
  );
}

for (const { game, openTable } of GAMES) {
  test.describe(game === "poker" ? "Domino Poker" : "Classic Domino", () => {
    test.skip(game === "classic" && !CLASSIC_RUN, CLASSIC_RUN_NOTE);

    for (const size of SIZES) {
      for (const theme of [undefined, "twilight", "luminous"]) {
        test(`nobody chose a back (${size.width}x${size.height}, ${theme ?? "the standard look"})`, async ({ page }) => {
          await openTable(page, size, NOBODY);
          await putOn(page, theme);
          await expect(page.locator(".hiddenTile img")).toHaveCount(0);
          await shoot(page, `plain-${game}-${theme ?? "default"}`, size);
        });
      }
    }

    for (const size of COMPUTERS) {
      for (const language of ["en", "lv"]) {
        test(`four players, four backs (${size.width}x${size.height}, ${language})`, async ({ page }) => {
          await openTable(page, size, FOUR, { language });
          const drawn = await backsDrawn(page);
          expect(drawn).toHaveLength(21);
          // The tiles stand in the order of the seats: the left one, the one across, the right one.
          expect(drawn.map(({ src }) => src)).toEqual([1, 2, 3].flatMap((seat) => Array.from({ length: 7 }, () => file(FOUR[seat]))));
          for (const { lying, tile, seen, off, shape, loaded } of drawn) {
            expect(tile).toEqual(lying ? [144, 80] : [80, 144]);
            expect(seen).toEqual(tile);
            expect(off).toBeLessThan(0.5);
            expect(shape).toBeCloseTo(80 / 144, 3);
            expect(loaded).toBe(true);
          }
          expect(drawn.filter(({ lying }) => lying)).toHaveLength(14);
          await shoot(page, `four-${game}-${language}`, size);
        });
      }
    }

    test("a back this version does not know is the standard one", async ({ page }) => {
      await openTable(page, COMPUTERS[1], ["back.of-tomorrow", "back.of-tomorrow", "frame.gold-casino", undefined]);
      await expect(page.locator(".hiddenTile")).toHaveCount(21);
      await expect(page.locator(".hiddenTile img")).toHaveCount(0);
      await expect(page.locator(".hiddenDivider")).toHaveCount(21);
    });

    // Nobody can buy it: who has forged the whole vault has it.
    test("the back that is a reward is seen like any other", async ({ page }) => {
      const reward = "reward.back.master-vault";
      for (const size of COMPUTERS) {
        await openTable(page, size, [undefined, reward, reward, reward]);
        const drawn = await backsDrawn(page);
        expect(drawn.map(({ src, loaded }) => `${src} ${loaded}`)).toEqual(Array.from({ length: 21 }, () => "/assets/shop/back/master-vault.svg true"));
        await shoot(page, `reward-${game}`, size);
      }
    });

    test("every back on sale", async ({ page }) => {
      test.setTimeout(180_000);
      expect(ON_SALE).toHaveLength(12);
      for (const [index, backs] of TABLES.entries()) {
        await openTable(page, COMPUTERS[0], backs);
        const drawn = await backsDrawn(page);
        expect(drawn.filter(({ loaded }) => loaded)).toHaveLength(21);
        await shoot(page, `all-${game}-${String(index).padStart(2, "0")}`, COMPUTERS[0]);
      }
    });
  });
}

test("a hand that grows smaller asks for no picture again and draws no tile anew", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/assets/shop/back/")) asked.push(new URL(request.url()).pathname);
  });
  const goOn = await openPoker(page, COMPUTERS[0], FOUR);
  await backsDrawn(page);
  await page.locator(".hiddenTile img").evaluateAll((pictures) => pictures.forEach((picture) => picture.setAttribute("data-old", "")));
  for (const tiles of [6, 5]) {
    await goOn(tiles);
    await expect(page.locator(".hiddenTile img[data-old]")).toHaveCount(3 * tiles);
  }
  expect(asked.sort()).toEqual([file(FOUR[1]), file(FOUR[2]), file(FOUR[3])].sort());
});

test.describe("Classic Domino's table as a watcher sees it", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  for (const size of SIZES) {
    test(`the hand at the bottom lies face down in its player's back (${size.width}x${size.height})`, async ({ page }) => {
      await openClassic(page, size, NOBODY, { watching: true });
      await expect(page.locator(isPhone(size) ? ".classicBack" : ".hiddenTile")).toHaveCount(28);
      await shoot(page, "plain-watched-default", size);
      await openClassic(page, size, FOUR, { watching: true });
      await shoot(page, "watched", size);
      if (isPhone(size)) return;
      const own = (await backsDrawn(page)).filter(({ src }) => src === file(FOUR[0]));
      expect(own).toHaveLength(7);
      for (const { tile, seen, shape } of own) {
        expect([tile, seen]).toEqual([[80, 144], [80, 144]]);
        expect(shape).toBeCloseTo(80 / 144, 3);
      }
    });
  }
});

test.describe("Classic Domino on a phone", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  for (const theme of [undefined, "twilight", "rain", "pop-out", "confetti", "bubbles", "luminous"]) {
    test(`the small backs have the colour of the back and an edge (${theme ?? "the standard look"})`, async ({ page }) => {
      await openClassic(page, PHONE, [undefined, "back.obsidian-hex", "back.midnight-diamond", "back.royal-velvet"]);
      await putOn(page, theme);
      const drawn = await page.locator(".classicSeat").evaluateAll((seats) =>
        seats.map((seat) =>
          [...seat.querySelectorAll(".classicBack")].map((back) => {
            const { backgroundColor, boxShadow } = getComputedStyle(back);
            return `${backgroundColor}${boxShadow === "none" ? "" : ", edged"}`;
          })
        )
      );
      expect(drawn).toEqual(["rgb(58, 63, 74)", "rgb(29, 58, 107)", "rgb(138, 28, 54)"].map((color) => Array.from({ length: 7 }, () => `${color}, edged`)));
      await expect(page.locator(".classicBack img")).toHaveCount(0);
      await shoot(page, `phone-${theme ?? "default"}`, PHONE);
    });
  }
});
