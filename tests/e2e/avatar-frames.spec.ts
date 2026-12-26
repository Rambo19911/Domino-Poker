import { STORE_CATALOG, SUPPORT_HUMAN_ITEM_ID, type PublicLoadout, type RoomSeatView, type RoomView, type ServerEvent } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { human, bot, listFrame, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, mockLive, PLAYER, STATES } from "./cup-mocks";
import { serverPort } from "./ports";

// The frame around an avatar, the nameplate behind a name and the title chosen, at every
// table and in every list: where they stand, that nothing of the seat is lost behind them,
// and that a player without them looks as before.
// The server is played by the test. Classic Domino's part runs with CLASSIC_E2E=1, the
// Weekly Cup's with CUP_E2E=1.
//
// AVATAR_SHOTS_DIR names a folder to also write each table's picture to.

const shots = process.env.AVATAR_SHOTS_DIR;

const COMPUTERS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 }
] as const;
const PHONE = { width: 390, height: 844 } as const;
const SIZES = [...COMPUTERS, PHONE] as const;
type Size = (typeof SIZES)[number];
const isPhone = (size: Size): boolean => size.width === PHONE.width;

const NOW = Date.UTC(2026, 11, 22, 12);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

test.use({ contextOptions: { reducedMotion: "reduce" } });

/** The page at a moment that does not pass. */
async function prepare(page: Page, size: Size, language: string): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
}

/** The picture behind a table moves by itself: without it two pictures of one table are the same to the pixel. */
const STILL =
  ".gameShell, .mpLobby, .lobbyShell { background: #14201c !important } :is(.gameShell, .mpLobby, .lobbyShell)::before, :is(.gameShell, .mpLobby, .lobbyShell)::after { display: none !important } *, *::before, *::after { backdrop-filter: none !important } [role=timer], .lobbyTopBar, img[src$=\".gif\"] { opacity: 0 !important }";

async function shoot(page: Page, name: string, size: Size, language: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: `nextjs-portal { display: none } ${name.includes("plain") ? STILL : ""}` });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${size.width}-${language}.png` });
}

// ---- a room with other players ----

const seat = (index: number, displayId: string, more: Partial<RoomSeatView> = {}): RoomSeatView => ({
  index,
  kind: "human",
  displayId,
  isHost: index === 0,
  isAI: false,
  avatar: `avatar-0${index + 1}`,
  ...more
});

/** One of each thing a seat can carry; the longest name an account can have. */
const SEATS: readonly RoomSeatView[] = [
  seat(0, "Marta", { title: "mushroom", rankBadge: "rank_1" }),
  seat(1, "Long_Name_Of_20_Char", { title: "universeGod", rankBadge: "rank_21" }),
  seat(2, "Aleks77", { title: "king" }),
  seat(3, "Cids", { title: "champion", rankBadge: "rank_2" })
];

/** What a player wears: a whole look, or a frame alone by its id. */
type Worn = string | PublicLoadout | undefined;
const lookOf = (worn: Worn): PublicLoadout | undefined => (typeof worn === "string" ? { frame: worn } : worn);
const withLook = (worn: Worn): { readonly loadout?: PublicLoadout } => {
  const loadout = lookOf(worn);
  return loadout === undefined ? {} : { loadout };
};

const wearing = (all: readonly Worn[]): readonly RoomSeatView[] => SEATS.map((each, index) => ({ ...each, loadout: lookOf(all[index]) }));

const roomOf = (status: RoomView["status"], seats: readonly RoomSeatView[]): RoomView => ({
  id: "r1",
  code: "ABC123",
  visibility: "public",
  isPrivate: false,
  status,
  seatsFilled: 4,
  seatsTotal: 4,
  hostDisplayId: "Marta",
  createdAt: NOW,
  expiresAt: NOW + 600_000,
  numberOfRounds: 7,
  entryFee: 0,
  pot: 0,
  seats
});

interface Turn {
  readonly active: number;
  readonly dealer: number;
}

/** Seat 1 is played by the autopilot and seat 3 has lost its connection. */
function snapshotOf({ active, dealer }: Turn): ServerEvent {
  const hand = [[6, 6], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]] as const;
  const snapshot = {
    gameId: "r1",
    phase: "playing",
    currentRound: 1,
    totalRounds: 7,
    dealerIndex: dealer,
    currentPlayerIndex: active,
    trickLeaderIndex: active,
    isTrumpLead: false,
    isAceLead: false,
    currentTrick: [],
    completedTricks: [],
    trickWinners: [],
    trickValidations: [],
    players: SEATS.map(({ index }) => ({
      playerId: `p${index}`,
      name: `Player ${index}`,
      seatIndex: index,
      isAI: false,
      status: index === 1 ? "auto_play" : "active",
      connectionState: index === 3 ? "disconnected" : "connected",
      inactiveScore: 0,
      autoPlayEnabled: index === 1,
      bid: 2,
      tricksWon: 0,
      totalScore: 0,
      handCount: 7
    })),
    eventSeq: 1,
    deadlineAt: NOW + 24_000,
    turnId: "t1",
    viewerPlayerId: "p0",
    hand: hand.map(([side1, side2]) => ({ side1, side2 }))
  };
  return { type: "STATE_SNAPSHOT", roomId: "r1", seq: 1, serverNow: NOW, snapshot } as unknown as ServerEvent;
}

interface Room {
  /** The room as it is from now on, sent at once. */
  readonly show: (status: RoomView["status"], seats: readonly RoomSeatView[], turn?: Turn) => Promise<void>;
}

async function openRoom(page: Page, size: Size, language: string): Promise<Room> {
  await prepare(page, size, language);
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  let welcomed: (socket: WebSocketRoute) => void;
  const socket = new Promise<WebSocketRoute>((resolve) => (welcomed = resolve));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") ws.send(JSON.stringify({ type: "PONG", clientTime, serverNow: NOW }));
        if (type !== "HELLO") return;
        ws.send(JSON.stringify({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW }));
        ws.send(JSON.stringify({ type: "LOBBY_STATE", rooms: [], onlineCount: 4 }));
        welcomed(ws);
      });
    }
  );
  await page.goto("/");
  const ws = await socket;
  return {
    show: async (status, seats, turn) => {
      ws.send(JSON.stringify({ type: "ROOM_VIEW", room: roomOf(status, seats) }));
      if (turn !== undefined) ws.send(JSON.stringify(snapshotOf(turn)));
      await expect(page.locator(turn === undefined ? ".mpSeatAvatar" : isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4);
    }
  };
}

// ---- a game against bots ----

type Answers = Readonly<Record<string, unknown>>;

const accountOf = (language: string, rankBadge: string | null) => ({
  user: { id: "frames-e2e", publicKey: "x", username: "Long_Name_Of_20_Char", avatar: "avatar-01" },
  stats: { wins: 30, losses: 1, gamesPlayed: 31 },
  rankBadge,
  balance: 500,
  language
});

/** The lobby of an account that wears `look`; `more`: what the server answers besides. */
async function openLobby(page: Page, size: Size, language: string, look: PublicLoadout, more: Answers = {}): Promise<void> {
  await prepare(page, size, language);
  await page.addInitScript(() => {
    localStorage.setItem("domino-poker-auth-token", "frames-e2e-token");
    window.Worker = class extends EventTarget {
      postMessage(): void {}
      terminate(): void {}
    } as unknown as typeof Worker;
  });
  const answers: Answers = {
    "/auth/me": accountOf(language, null),
    "/store/owned": { owned: [SUPPORT_HUMAN_ITEM_ID] },
    "/store/loadout": { loadout: look, public: look, saved: true },
    ...more
  };
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({
        status: answer === undefined ? 404 : 200,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(answer ?? { error: "not_found" })
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(".lobbyProfile")).toContainText("Long_Name_Of_20_Char");
}

async function openSinglePlayer(page: Page, size: Size, language: string, look: PublicLoadout): Promise<void> {
  await openLobby(page, size, language, look);
  // The same deal each time, one in which a bot bids first; the bots above only think.
  await page.evaluate(() => void (Math.random = () => 0.4));
  await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
  await expect(page.locator(isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4);
}

/** The player's own avatar at a table against bots: the one with a picture. */
const own = (page: Page) => page.locator(".playerProfileWrap, .mpmProfileWrap").filter({ has: page.locator('img[src*="/assets/avatars/"]') });

// ---- the lists ----

const LISTED = ["Marta", "Long_Name_Of_20_Char", "Aleks77", "Cids"] as const;

/** Both games' leaderboards, their players wearing `worn` from the top down. */
function boards(worn: readonly Worn[]): Answers {
  const look = (index: number) => withLook(worn[index]);
  const entries = LISTED.map((username, index) => ({
    rank: index + 1, username, avatar: `avatar-0${index + 1}`, wins: 30 - index, losses: 5, gamesPlayed: 35 - index, winRate: 0.8, language: "lv", ...look(index)
  }));
  return {
    "/auth/leaderboard": { entries, me: { status: "ranked", entry: entries[1] }, minGames: 10 },
    "/classic/leaderboard": LISTED.map((displayName, index) => ({ rank: index + 1, displayName, avatar: `avatar-0${index + 1}`, games: 35 - index, wins: 30 - index, winRate: 0.8, ...look(index) }))
  };
}

/** Two who wear a frame, one who does not, and one more. */
const RINGED = ["frame.gold-casino", "frame.royal-velvet", undefined, "frame.sapphire-frost"] as const;
const RINGS = ["2px rgb(229, 185, 73)", "2px rgb(176, 28, 69)", expect.stringMatching(/^1px /u), "2px rgb(96, 165, 250)"];

const ringsOf = (page: Page, circles: string): Promise<string[]> =>
  page.locator(circles).evaluateAll((all) => all.map((circle) => `${getComputedStyle(circle).borderTopWidth} ${getComputedStyle(circle).borderTopColor}`));

// ---- Classic Domino's rooms ----

const NOBODY = [undefined, undefined, undefined, undefined] as const;

/** Classic Domino's rooms with the socket played by the test: the list, and the player's own room once `at` says so. */
async function openClassicRooms(page: Page, size: Size, language: string, worn: readonly Worn[], at: "list" | "playing" | "roundOver"): Promise<void> {
  await prepare(page, size, language);
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  const [own, second, third, fourth] = LISTED.map((name, index) =>
    human(name, { avatar: `avatar-0${index + 1}`, away: index === 2, ...withLook(worn[index]) })
  ) as [ReturnType<typeof human>, ReturnType<typeof human>, ReturnType<typeof human>, ReturnType<typeof human>];
  const seats = [own, second, third, at === "list" ? bot : fourth] as const;
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      const send = (frame: object) => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: NOW });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW });
        if (type !== "CLASSIC_LIST_SUBSCRIBE") return;
        send(listFrame([summary({ owner: own, state: "PLAYING", seats })], NOW));
        if (at === "list") return;
        send(roomFrame({ state: "PLAYING", seats, pot: 0 }, 0, NOW));
        const playing = playingTable(
          { turnClock: { opensAt: NOW - 1_000, endsAt: NOW + 17_000 }, autopilot: [false, false, true, false] },
          { turn: 1, handCounts: [2, 6, 6, 6] }
        );
        send(stateFrame(at === "playing" ? playing : roundOverTable({ nextRoundAt: NOW + 8_000 }), 0, NOW));
      });
    }
  );
  // From another page: an address that differs by nothing would not load this one again.
  await page.goto("about:blank");
  await page.goto("/#classic-rooms");
  await expect(page.locator(at === "list" ? ".classicRoomRow" : ".classicProfile")).toHaveCount(at === "list" ? 1 : 4);
}

/** From the lobby to a match against bots, dealt from a seed; the bots never answer. */
async function startClassicMatch(page: Page): Promise<void> {
  await page.evaluate(() => void (location.hash = "#classic=e2e-match-1"));
  await page.locator(".classicSetupDialog .primaryButton").click();
  await expect(page.locator(".classicProfile")).toHaveCount(4);
}

// ---- the Weekly Cup ----

/** The cup's champions, the player among them, on the page of a cup that is over. */
async function openCup(page: Page, size: Size, language: string, own: string | undefined, champions: readonly Worn[]): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  const rows = ["Aleks77", PLAYER.username, "Long_Name_Of_20_Char"].map((n, index) => ({
    cupId: `cup-2026-W${52 - index}`, localStart: "2026-12-19T10:00", timeZone: "Europe/Riga", fieldSize: 9, prize: 190_000 - index,
    u: n === PLAYER.username ? PLAYER.publicKey : n, n, a: `avatar-0${index + 2}`,
    ...withLook(champions[index])
  }));
  await mockCup(page, STATES.afterFinal);
  await mockLive(page, [[{ type: "CUP_CHAMPIONS_LIST", rows }], "frames-after-cup.json"]);
  const look = own === undefined ? {} : { frame: own };
  const wearing: Answers = { "/store/owned": { owned: [] }, "/store/loadout": { loadout: look, public: look, saved: true } };
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname in wearing,
    (route) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(wearing[new URL(route.request().url()).pathname]) })
  );
  await page.goto("/#cup");
  await expect(page.locator(".cupYou .cupAvatar")).toBeVisible();
  await page.locator("#cup-tab-champions").click();
  await expect(page.locator(".cupChampionTable tbody tr")).toHaveCount(3);
}

/** The narrowest opening, the widest one, one with empty corners, and one with a crown. */
const FRAMES = ["frame.solar-eclipse", "frame.brushed-steel", "frame.botanical", "frame.royal-velvet"] as const;
const HOLES: Readonly<Record<string, number>> = { "solar-eclipse": 0.523, "brushed-steel": 0.711, botanical: 0.691, "royal-velvet": 0.605 };

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface SeatDrawn {
  readonly frame: string;
  readonly box: Box;
  readonly circle: Box;
  readonly picture: Box | null;
  readonly texts: readonly (Box & { readonly text: string })[];
}

/** Every avatar at the table, in the table's own pixels from the corner of its box. */
function seatsDrawn(page: Page): Promise<SeatDrawn[]> {
  return page.locator(".playerProfileWrap, .mpmProfileWrap").evaluateAll((wraps) =>
    wraps.map((wrap) => {
      const at = wrap.getBoundingClientRect();
      const scale = at.width / (wrap as HTMLElement).offsetWidth;
      const boxOf = (element: Element) => {
        const box = element.getBoundingClientRect();
        return { left: (box.left - at.left) / scale, top: (box.top - at.top) / scale, width: box.width / scale, height: box.height / scale };
      };
      const picture = wrap.querySelector<HTMLImageElement>(".frameImg");
      return {
        frame: /([a-z-]+?)(?:-192)?\.webp/u.exec(picture?.src ?? "")?.[1] ?? "",
        box: { left: at.left, top: at.top, width: at.width, height: at.height },
        circle: boxOf(wrap.querySelector(".playerProfile, .mpmProfile")!),
        picture: picture === null ? null : boxOf(picture),
        texts: [...wrap.querySelectorAll(".profileName, .profileTitle, .mpmProfileTitle")].map((part) => {
          const words = document.createRange();
          words.selectNodeContents(part);
          return { text: part.textContent ?? "", ...boxOf({ getBoundingClientRect: () => words.getBoundingClientRect() } as Element) };
        })
      };
    })
  );
}

/** One of each nameplate but the last: with a frame and without, with a title chosen and without. */
const PLATED: readonly PublicLoadout[] = [
  { plate: "plate.gold", title: "title.trump-hunter", frame: "frame.gold-casino" },
  { plate: "plate.amethyst", title: "title.tile-alchemist" },
  { plate: "plate.steel", frame: "frame.clockwork" },
  { plate: "plate.emerald", title: "title.high-roller" }
];
const PLATES_ALONE = ["aurora", "gold", "steel", "amethyst"].map((name): PublicLoadout => ({ plate: `plate.${name}` }));

interface NameAt {
  readonly plate: string | undefined;
  /** Its words' beginning, the end of the room they have, and their line's top. */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  /** How wide what holds the name is. */
  readonly row: number;
  readonly onScreen: boolean;
}

/** The names in a list or a room, once the page stands still; a table on a phone is drawn smaller than it is laid out. */
async function namesAt(page: Page, names: string): Promise<NameAt[]> {
  await page.waitForTimeout(400);
  return page.locator(names).evaluateAll((all) =>
    all.map((name) => {
      const box = name.getBoundingClientRect();
      const scale = box.width / (name as HTMLElement).offsetWidth;
      const style = getComputedStyle(name);
      const px = (value: string) => Number.parseFloat(value) * scale;
      return {
        plate: (name as HTMLElement).dataset.plate,
        left: box.left + px(style.paddingLeft) + px(style.borderLeftWidth),
        right: box.right - px(style.paddingRight) - px(style.borderRightWidth),
        top: box.top + px(style.borderTopWidth),
        row: name.parentElement!.getBoundingClientRect().width,
        onScreen: box.left >= 0 && box.right <= innerWidth
      };
    })
  );
}

/** Drawing the nameplates moved no name and widened no row. */
async function expectSamePlaces(page: Page, names: string, before: readonly NameAt[], plates: readonly (string | undefined)[]): Promise<void> {
  const after = await namesAt(page, names);
  expect(after.map(({ plate }) => plate)).toEqual(plates);
  after.forEach((name, index) => {
    const was = before[index]!;
    expect(Math.abs(name.left - was.left), `${index}: its beginning`).toBeLessThanOrEqual(2);
    expect(Math.abs(name.top - was.top), `${index}: its height`).toBeLessThanOrEqual(2);
    expect(name.right, `${index}: its end`).toBeLessThanOrEqual(was.right + 2);
    expect(name.row, `${index}: its row`).toBeCloseTo(was.row, 1);
    expect(name.onScreen, `${index}: on the screen`).toBe(true);
  });
}

/** Whether, of two parts of a page that lie over each other, the first is the one seen. */
function liesOver(page: Page, upper: string, lower: string): Promise<boolean[]> {
  return page.evaluate(
    ([a, b]) => {
      const uppers = [...document.querySelectorAll<HTMLElement>(a!)];
      const lowers = [...document.querySelectorAll<HTMLElement>(b!)];
      for (const part of [...uppers, ...lowers]) part.style.pointerEvents = "auto";
      return uppers.flatMap((one) =>
        lowers.flatMap((other) => {
          const [p, q] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
          const [left, right] = [Math.max(p.left, q.left), Math.min(p.right, q.right)];
          const [top, bottom] = [Math.max(p.top, q.top), Math.min(p.bottom, q.bottom)];
          if (right - left < 1 || bottom - top < 1) return [];
          const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
          const [i, j] = [hit.findIndex((part) => one.contains(part)), hit.indexOf(other)];
          return i < 0 || j < 0 ? [] : [i < j];
        })
      );
    },
    [upper, lower]
  );
}

for (const size of SIZES) {
  for (const language of ["en", "lv"]) {
    test.describe(`${size.width}x${size.height}, ${language}`, () => {
      test("without a frame: the tables and the waiting room", async ({ page }) => {
        const room = await openRoom(page, size, language);
        await room.show("WAITING", SEATS);
        await shoot(page, "waiting-plain", size, language);
        await room.show("IN_GAME", SEATS, { active: 2, dealer: 1 });
        await shoot(page, "mp-plain-a", size, language);
        for (const { circle, picture } of await seatsDrawn(page)) {
          expect(picture).toBeNull();
          expect(circle.left).toBeCloseTo(0, 1);
          expect(circle.width).toBeCloseTo(isPhone(size) ? 255 : 144, 1);
        }
        await room.show("IN_GAME", SEATS, { active: 0, dealer: 0 });
        await shoot(page, "mp-plain-b", size, language);
      });

      test("without a frame: against bots", async ({ page }) => {
        await openSinglePlayer(page, size, language, {});
        // The three are the bots' own.
        await expect(page.locator(".frameImg")).toHaveCount(3);
        await expect(own(page).locator(".frameImg")).toHaveCount(0);
        await shoot(page, "sp-plain", size, language);
      });

      test("with a frame: the circle fills its opening and the words stay where they were", async ({ page }) => {
        const room = await openRoom(page, size, language);
        // Nobody's turn and nobody's deal among those compared: their circles have a thicker border, which moves the words.
        const own = isPhone(size) ? 255 : 144;
        const whole = isPhone(size) ? 255 : 164;
        const seats = SEATS.map((each) => ({ ...each, displayId: "Long_Name_Of_20_Char" }));
        const turn = { active: 2, dealer: 2 };
        await room.show("IN_GAME", seats, turn);
        const before = await seatsDrawn(page);
        await room.show("IN_GAME", seats.map((each, index) => ({ ...each, loadout: { frame: FRAMES[index] } })), turn);
        await expect(page.locator(".frameImg")).toHaveCount(4);
        const after = await seatsDrawn(page);

        after.forEach(({ frame, box, circle, picture, texts }, visualSeat) => {
          expect(frame).toBe(FRAMES[visualSeat]!.slice("frame.".length));
          expect(circle.width, `${frame}: the circle`).toBeCloseTo(whole * HOLES[frame]! + 2, 0);
          expect(circle.left + circle.width / 2, `${frame}: in the middle`).toBeCloseTo(own / 2, 0);
          expect(picture!.width, `${frame}: the frame`).toBeCloseTo(whole, 0);
          expect(picture!.left, `${frame}: around it`).toBeCloseTo((own - whole) / 2, 0);
          if (isPhone(size)) expect(box.left).toBeGreaterThanOrEqual(-1);
          if (visualSeat === 2 || visualSeat === 3) return;
          for (const [index, text] of texts.entries()) {
            const was = before[visualSeat]!.texts[index]!;
            expect(text.text).toBe(was.text);
            expect(Math.abs(text.top - was.top), `${text.text}: its height`).toBeLessThanOrEqual(1);
            expect(Math.abs(text.left + text.width / 2 - was.left - was.width / 2), `${text.text}: its middle`).toBeLessThanOrEqual(1);
          }
        });
        // One gives way at the third computer's seat: "Disconnected" stands in the title's place.
        if (!isPhone(size)) expect(after[3]!.texts).toHaveLength(1);
      });

      test("with a frame: the numbers, the badge and the (A) are seen over it", async ({ page }) => {
        const room = await openRoom(page, size, language);
        for (const [name, frames, turn] of [
          ["mp-framed-a", ["frame.royal-velvet", "frame.solar-eclipse", "frame.brushed-steel", "frame.botanical"], { active: 2, dealer: 1 }],
          ["mp-framed-b", ["frame.solar-eclipse", "frame.botanical", "frame.gold-casino", "frame.clockwork"], { active: 0, dealer: 2 }],
          ["mp-framed-c", ["frame.botanical", undefined, "frame.astrolabe", undefined], { active: 0, dealer: 0 }]
        ] as const) {
          await room.show("IN_GAME", wearing(frames), turn);
          await shoot(page, name, size, language);
        }
        await room.show("IN_GAME", wearing(FRAMES), { active: 2, dealer: 2 });
        const numbers = isPhone(size) ? ".mpmBadge" : ".statsLine, .dealerBadge, .mpSeatTimer";
        for (const [upper, lower, met] of [
          // Only a long language's numbers reach the frame.
          [numbers, ".frameImg", language === "lv" && !isPhone(size)],
          [".avatarRankBadge", ".frameImg", true],
          [".autoPlayMark", ".frameImg", true],
          [".plateBox, .nameLayer .mpmProfileTitle", ".frameImg", true]
        ] as const) {
          const order = await liesOver(page, upper, lower);
          expect(order.every(Boolean), `${upper} over ${lower}`).toBe(true);
          if (met) expect(order.length, `${upper} meets ${lower}`).toBeGreaterThan(0);
        }
      });

      test("with a frame: a ring in the waiting room, the account's own against bots", async ({ page }) => {
        const room = await openRoom(page, size, language);
        await room.show("WAITING", wearing(["frame.gold-casino", "frame.royal-velvet", undefined, "frame.sapphire-frost"]));
        await shoot(page, "waiting-framed", size, language);
        const rings = await page.locator(".mpSeatAvatar").evaluateAll((circles) => circles.map((circle) => getComputedStyle(circle).borderTopColor));
        expect([rings[0], rings[1], rings[3]]).toEqual(["rgb(229, 185, 73)", "rgb(176, 28, 69)", "rgb(96, 165, 250)"]);
      });

      test("with a frame: against bots", async ({ page }) => {
        await openSinglePlayer(page, size, language, { frame: "frame.domino-sovereign" });
        await expect(own(page).locator(".frameImg")).toHaveAttribute("src", /domino-sovereign/u);
        await shoot(page, "sp-framed", size, language);
      });

      test("without a frame: the lobby and the leaderboard", async ({ page }) => {
        await openLobby(page, size, language, {}, boards(NOBODY));
        await shoot(page, "lobby-plain", size, language);
        await page.locator(".lobbyLeaderboardButton").click();
        await expect(page.locator(".lbAvatarImg")).toHaveCount(LISTED.length);
        await shoot(page, "board-plain", size, language);
        await expect(page.locator(".frameImg")).toHaveCount(0);
      });

      test("with a frame: the lobby's avatar keeps its place, and the leaderboard has rings", async ({ page }) => {
        await openLobby(page, size, language, { frame: "frame.royal-velvet" }, { ...boards(RINGED), "/auth/me": accountOf(language, "rank_1") });
        // What the player wears comes in an answer of its own, after the name.
        await expect(page.locator(".lobbyProfileAvatarWrap .frameImg")).toBeAttached();
        const avatar = await page.locator(".lobbyProfileAvatarWrap").evaluate((wrap) => {
          const at = (selector: string) => wrap.querySelector(selector)!.getBoundingClientRect();
          const middle = (box: DOMRect) => box.left + box.width / 2;
          const whole = wrap.getBoundingClientRect();
          return { whole: whole.width, frame: at(".frameImg").width, circle: at(".framedCircle").width, off: middle(at(".framedCircle")) - middle(whole) };
        });
        expect(avatar.whole).toBeCloseTo(size.width <= 820 ? 84 : 235, 0);
        expect(avatar.frame).toBeCloseTo(avatar.whole, 0);
        expect(avatar.circle).toBeCloseTo(avatar.whole * HOLES["royal-velvet"]! + 2, 0);
        expect(avatar.off).toBeCloseTo(0, 0);
        expect(await liesOver(page, ".lobbyProfile .avatarRankBadge", ".frameImg")).toEqual([true]);
        await shoot(page, "lobby-framed", size, language);
        await page.locator(".lobbyLeaderboardButton").click();
        await expect.poll(() => ringsOf(page, ".lbAvatarImg")).toEqual(RINGS);
        await shoot(page, "board-framed", size, language);
      });

      test("on a nameplate: the longest name stays where it was, and is no wider than the avatar", async ({ page }) => {
        const room = await openRoom(page, size, language);
        const seats = SEATS.map((each) => ({ ...each, displayId: "Long_Name_Of_20_Char" }));
        // The circle of the one whose turn or deal it is has a thicker border, which moves its words.
        const turn = { active: 2, dealer: 2 };
        await room.show("IN_GAME", seats, turn);
        const points = isPhone(size) ? ".mpmSummaryName" : ".scorePlayerName";
        const [before, rows] = [await seatsDrawn(page), await namesAt(page, points)];
        await room.show("IN_GAME", seats.map((each, index) => ({ ...each, loadout: PLATES_ALONE[index] })), turn);
        await expect(page.locator(".nameLayer")).toHaveCount(4);
        const after = await seatsDrawn(page);
        after.forEach(({ circle, picture, texts }, seat) => {
          const was = before[seat]!;
          expect(picture).toBeNull();
          expect(circle).toEqual(was.circle);
          // At the third computer's seat "Disconnected" takes the title's place, and the name comes down to it.
          if (seat === 3) return;
          for (const [index, text] of texts.entries()) {
            expect(text.text).toBe(was.texts[index]!.text);
            expect(Math.abs(text.top - was.texts[index]!.top), `${text.text}: its height`).toBeLessThanOrEqual(2);
            expect(Math.abs(text.left + text.width / 2 - was.texts[index]!.left - was.texts[index]!.width / 2), `${text.text}: its middle`).toBeLessThanOrEqual(2);
          }
        });
        const outside = await page.locator(".nameLayer .plate").evaluateAll((plates) =>
          plates.map((plate) => {
            const [box, avatar] = [plate.getBoundingClientRect(), plate.closest(".nameLayer")!.parentElement!.getBoundingClientRect()];
            return Math.max(avatar.left - box.left, box.right - avatar.right);
          })
        );
        expect(outside).toHaveLength(4);
        for (const by of outside) expect(by).toBeLessThanOrEqual(0.5);
        await expectSamePlaces(page, points, rows, ["aurora", "gold", "steel", "amethyst"]);
        await shoot(page, "mp-long-plates", size, language);
      });

      test("on a nameplate: the title chosen, with a frame and without, at a table and in the waiting room", async ({ page }) => {
        const room = await openRoom(page, size, language);
        await room.show("WAITING", SEATS);
        const names = ".mpSeatInfo strong";
        const before = await namesAt(page, names);
        await room.show("WAITING", wearing(PLATED));
        await expect(page.locator(`${names}.plate`)).toHaveCount(4);
        await expectSamePlaces(page, names, before, ["gold", "amethyst", "steel", "emerald"]);
        await shoot(page, "waiting-plated", size, language);
        for (const [name, turn] of [["mp-plated-a", { active: 2, dealer: 1 }], ["mp-plated-b", { active: 0, dealer: 0 }]] as const) {
          await room.show("IN_GAME", wearing(PLATED), turn);
          await shoot(page, name, size, language);
        }
        const titles = await page.locator(".profileTitle, .mpmProfileTitle").allTextContents();
        expect(titles).toEqual(expect.arrayContaining(["Trump Hunter", "Tile Alchemist"]));
        for (const upper of [".avatarRankBadge", ".autoPlayMark"]) {
          expect((await liesOver(page, upper, ".nameLayer .plate")).every(Boolean), `${upper} over the plate`).toBe(true);
        }
      });

      test("on a nameplate: the mark of The Sage covers no letter of the name or the title", async ({ page }) => {
        const room = await openRoom(page, size, language);
        const longest = SEATS.map((each) => ({ ...each, displayId: "Long_Name_Of_20_Char", hintsUsed: 3 }));
        for (const [name, looks] of [["plates", PLATES_ALONE], ["all-worn", PLATED]] as const) {
          await room.show("IN_GAME", longest.map((each, index) => ({ ...each, loadout: looks[index] })), { active: 2, dealer: 1 });
          await expect(page.locator(".nameLayer")).toHaveCount(4);
          await expect(page.locator(".sageMark").first()).toBeVisible();
          const covered = await page.locator(".sageMark").evaluateAll((marks) =>
            marks.flatMap((mark) => {
              const box = mark.getBoundingClientRect();
              return [...mark.parentElement!.querySelectorAll(".profileName, .profileTitle, .mpmProfileTitle")].filter((part) => {
                const words = document.createRange();
                words.selectNodeContents(part);
                const [all, room] = [words.getBoundingClientRect(), part.getBoundingClientRect()];
                const right = Math.min(all.right, room.right);
                return Math.min(box.right, right) - Math.max(box.left, all.left) > 1 && Math.min(box.bottom, all.bottom) - Math.max(box.top, all.top) > 1;
              }).map((part) => part.textContent);
            })
          );
          await shoot(page, `sage-on-${name}`, size, language);
          expect(covered, name).toEqual([]);
        }
      });

      test("on a nameplate: against bots", async ({ page }) => {
        await openSinglePlayer(page, size, language, { plate: "plate.aurora", title: "title.table-legend" });
        await expect(own(page).locator(".profileTitle, .mpmProfileTitle")).toHaveText(["Table Legend"]);
        await expect(own(page).locator(".nameLayer .plate")).toHaveAttribute("data-plate", "aurora");
        await expect(page.locator(isPhone(size) ? ".mpmSummaryName.plateStripe" : ".scorePlayerName.plateStripe").first()).toHaveAttribute("data-plate", "aurora");
        await shoot(page, "sp-plated", size, language);
      });

      test("on a nameplate: the lobby's name, and a stripe on the leaderboard, neither moved", async ({ page }) => {
        await openLobby(page, size, language, {}, boards(NOBODY));
        const lobby = await namesAt(page, ".lobbyProfileName");
        await page.locator(".lobbyLeaderboardButton").click();
        await expect(page.locator(".lbAvatarImg")).toHaveCount(LISTED.length);
        const board = await namesAt(page, ".lbName[title]");
        await openLobby(page, size, language, { plate: "plate.gold", title: "title.golden-hand" }, boards(PLATED));
        await expect(page.locator(".lobbyProfileTitle")).toHaveText("Golden Hand");
        await expectSamePlaces(page, ".lobbyProfileName", lobby, ["gold"]);
        await shoot(page, "lobby-plated", size, language);
        await page.locator(".lobbyLeaderboardButton").click();
        await expect(page.locator(".lbAvatarImg")).toHaveCount(LISTED.length);
        await expectSamePlaces(page, ".lbName[title]", board, ["gold", "amethyst", "steel", "emerald"]);
        await shoot(page, "board-plated", size, language);
      });

      test.describe("Classic Domino", () => {
        test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

        test("without a frame: the table and the lists", async ({ page }) => {
          await openClassicRooms(page, size, language, NOBODY, "playing");
          await shoot(page, "classic-plain-room", size, language);
          await expect(page.locator(".frameImg")).toHaveCount(0);
        });

        test("without a frame: a round's end", async ({ page }) => {
          await openClassicRooms(page, size, language, NOBODY, "roundOver");
          await shoot(page, "classic-plain-end", size, language);
        });

        test("without a frame: the rooms", async ({ page }) => {
          await openClassicRooms(page, size, language, NOBODY, "list");
          await shoot(page, "classic-plain-list", size, language);
        });

        test("without a frame: against bots, and the leaderboard", async ({ page }) => {
          await page.addInitScript(() => localStorage.setItem("domino-poker-game", "classic"));
          await openLobby(page, size, language, {}, boards(NOBODY));
          await page.locator(".lobbyLeaderboardButton").click();
          await expect(page.locator(".classicLeaderboard .lbAvatarImg")).toHaveCount(LISTED.length);
          await shoot(page, "classic-plain-board", size, language);
          await page.keyboard.press("Escape");
          await startClassicMatch(page);
          await shoot(page, "classic-plain-match", size, language);
        });

        test("with a frame: the words stay where they were, and the signs are seen over it", async ({ page }) => {
          const worn = ["frame.royal-velvet", "frame.solar-eclipse", "frame.brushed-steel", "frame.gold-casino"];
          for (const at of ["playing", "roundOver"] as const) {
            await openClassicRooms(page, size, language, NOBODY, at);
            const before = isPhone(size) ? [] : await seatsDrawn(page);
            await openClassicRooms(page, size, language, worn, at);
            await shoot(page, `classic-framed-${at}`, size, language);
            if (isPhone(size)) {
              await expect(page.locator(".frameImg")).toHaveCount(0);
              expect((await ringsOf(page, ".classicProfile .playerProfile")).sort()).toEqual(
                ["3px rgb(148, 163, 184)", "3px rgb(176, 28, 69)", "3px rgb(229, 185, 73)", "3px rgb(251, 191, 36)"]
              );
              continue;
            }
            const after = await seatsDrawn(page);
            expect(after.map(({ picture }) => Math.round(picture!.width))).toEqual([164, 164, 164, 164]);
            after.forEach(({ texts }, seat) =>
              texts.forEach((text, index) => {
                const was = before[seat]!.texts[index]!;
                expect(text.text).toBe(was.text);
                // The circle of the one whose turn it is has a thicker border, which moves its words.
                expect(Math.abs(text.top - was.top), `${text.text}: its height`).toBeLessThanOrEqual(3);
                expect(Math.abs(text.left + text.width / 2 - was.left - was.width / 2), `${text.text}: its middle`).toBeLessThanOrEqual(1);
              })
            );
            for (const upper of [".autoPlayMark", ".plateBox", ".classicChip"]) {
              const order = await liesOver(page, upper, ".frameImg");
              expect(order.length, `${upper} meets the frame`).toBeGreaterThan(0);
              expect(order.every(Boolean), `${upper} over the frame`).toBe(true);
            }
          }
        });

        test("with a frame: rings in the rooms' list and on the leaderboard, the player's own against bots", async ({ page }) => {
          await openClassicRooms(page, size, language, RINGED, "list");
          expect(await ringsOf(page, ".classicRoomOwnerPic")).toEqual([RINGS[0]]);
          expect((await ringsOf(page, ".classicLobbySeatCircle")).slice(0, 2)).toEqual(RINGS.slice(0, 2));
          await shoot(page, "classic-framed-list", size, language);
          await page.addInitScript(() => localStorage.setItem("domino-poker-game", "classic"));
          await openLobby(page, size, language, { frame: "frame.domino-sovereign" }, boards(RINGED));
          await page.locator(".lobbyLeaderboardButton").click();
          await expect.poll(() => ringsOf(page, ".classicLeaderboard .lbAvatarImg")).toEqual(RINGS);
          await shoot(page, "classic-framed-board", size, language);
          await page.keyboard.press("Escape");
          await startClassicMatch(page);
          await expect(page.locator(".frameImg")).toHaveCount(isPhone(size) ? 0 : 1);
          await shoot(page, "classic-framed-match", size, language);
        });

        test("on a nameplate: the names stay where they were, no wider than the avatar", async ({ page }) => {
          const worn = PLATED.map((look, index) => (index === 3 ? { ...look, plate: "plate.aurora" } : look));
          for (const at of ["playing", "roundOver"] as const) {
            await openClassicRooms(page, size, language, NOBODY, at);
            const before = await seatsDrawn(page);
            const listedAt = await namesAt(page, ".classicRowName");
            await openClassicRooms(page, size, language, worn, at);
            await expect(page.locator(".classicRowName.plateStripe")).toHaveCount(4);
            await expectSamePlaces(page, ".classicRowName", listedAt, worn.map(({ plate }) => plate!.replace("plate.", "")));
            await expect(page.locator(".nameLayer .plate")).toHaveCount(4);
            await shoot(page, `classic-plated-${at}`, size, language);
            const plates = await page.locator(".classicProfile").evaluateAll((wraps) =>
              wraps.map((wrap) => {
                const [plate, avatar] = [wrap.querySelector(".plate")!.getBoundingClientRect(), wrap.getBoundingClientRect()];
                return Math.max(avatar.left - plate.left, plate.right - avatar.right);
              })
            );
            for (const by of plates) expect(by).toBeLessThanOrEqual(0.5);
            (await seatsDrawn(page)).forEach(({ texts }, seat) => {
              const [name, was] = [texts[0]!, before[seat]!.texts[0]!];
              expect(name.text).toBe(was.text);
              expect(Math.abs(name.left + name.width / 2 - was.left - was.width / 2), `${name.text}: its middle`).toBeLessThanOrEqual(1);
              // A title under it that was not there lifts a name, as an earned one does.
              if (texts.length === 1) expect(Math.abs(name.top - was.top), `${name.text}: its height`).toBeLessThanOrEqual(3);
            });
            for (const upper of [".autoPlayMark", ".classicCount"]) {
              expect((await liesOver(page, upper, ".nameLayer .plate")).every(Boolean), `${upper} over the plate`).toBe(true);
              expect(await liesOver(page, upper, ".profileTitle"), `${upper} beside the title`).toEqual([]);
            }
          }
          await page.addInitScript(() => localStorage.setItem("domino-poker-game", "classic"));
          await openLobby(page, size, language, { plate: "plate.emerald", title: "title.house-master" }, boards(PLATED));
          await page.locator(".lobbyLeaderboardButton").click();
          await expect(page.locator(".classicLeaderboard .plateStripe")).toHaveCount(LISTED.length);
          await shoot(page, "classic-plated-board", size, language);
          await page.keyboard.press("Escape");
          await startClassicMatch(page);
          // The bots wear titles too: the player's own seat is the one that is no `.classicSeat`.
          await expect(page.locator(".classicProfile:not(.classicSeat .classicProfile) .nameLayer .profileTitle")).toHaveText("House Master");
          await shoot(page, "classic-plated-match", size, language);
        });
      });

      test.describe("the Weekly Cup", () => {
        test.skip(!CUP_RUN, CUP_RUN_NOTE);

        test("without a frame: the bar and the champions", async ({ page }) => {
          await openCup(page, size, language, undefined, NOBODY);
          await shoot(page, "cup-plain", size, language);
        });

        test("with a frame: rings in the bar and on the champions", async ({ page }) => {
          await openCup(page, size, language, "frame.emerald-circuit", RINGED);
          expect(await ringsOf(page, ".cupYou .cupAvatar")).toEqual(["2px rgb(46, 230, 182)"]);
          expect((await ringsOf(page, ".cupChampionTable .cupAvatar")).slice(0, 2)).toEqual(RINGS.slice(0, 2));
          await shoot(page, "cup-framed", size, language);
        });

        test("on a nameplate: stripes on the champions, whose names stay where they were", async ({ page }) => {
          await openCup(page, size, language, undefined, NOBODY);
          const names = ".cupChampion > span, .cupPersonName";
          const before = await namesAt(page, names);
          await page.goto("about:blank");
          await openCup(page, size, language, undefined, PLATED);
          await expectSamePlaces(page, names, before, before.map((_, index) => ["gold", "amethyst", "steel"][index % 3]));
          await shoot(page, "cup-plated", size, language);
        });
      });
    });
  }
}

for (const size of SIZES) {
  test(`the bulb of The Sage is a small mark on every other seat, framed or not, and covers no word (${size.width}px)`, async ({ page }) => {
    const room = await openRoom(page, size, "lv");
    const marked = (seats: readonly RoomSeatView[]) => seats.map((each, index) => ({ ...each, hintsUsed: [1, 3, 3, 2][index] }));
    for (const [name, seats] of [["bare", SEATS], ["framed", wearing(FRAMES)]] as const) {
      await room.show("IN_GAME", marked(seats), { active: 2, dealer: 1 });
      await expect(page.locator(".sageMark")).toHaveText(["3", "3", "2"]);
      const drawn = await page.locator(".sageMark").evaluateAll((marks) =>
        marks.map((mark) => {
          const wrap = mark.parentElement!;
          const scale = wrap.getBoundingClientRect().width / wrap.offsetWidth;
          const box = mark.getBoundingClientRect();
          const covered = [...wrap.querySelectorAll(".profileName, .profileTitle, .mpmProfileTitle, .avatarRankBadge, .autoPlayMark"), ...document.querySelectorAll(".mpmBadge")].filter((part) => {
            const words = document.createRange();
            words.selectNodeContents(part);
            const other = part.textContent === "" ? part.getBoundingClientRect() : words.getBoundingClientRect();
            return Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1;
          });
          return { width: box.width / scale, height: box.height / scale, onScreen: box.left >= 0 && box.right <= innerWidth, covered: covered.map((part) => part.className) };
        })
      );
      await shoot(page, `sage-${name}`, size, "lv");
      for (const { width, height, onScreen, covered } of drawn) {
        expect(width).toBeCloseTo(isPhone(size) ? 68 : 34, 0);
        expect(height).toBeCloseTo(isPhone(size) ? 84 : 42, 0);
        expect(onScreen).toBe(true);
        expect(covered, name).toEqual([]);
      }
    }
  });
}

test.describe("every frame on sale", () => {
  const ON_SALE = STORE_CATALOG.filter(({ kind, hidden }) => kind === "avatar_frame" && hidden !== true).map(({ id }) => id);
  /** Four to a table. */
  const TABLES = [0, 4, 8, 12, 16].map((from) => [0, 1, 2, 3].map((seat) => ON_SALE[(from + seat) % ON_SALE.length]!));
  const drawn = (page: Page): Promise<boolean[]> =>
    page.locator(".frameImg").evaluateAll((frames) => Promise.all(frames.map((frame) => (frame as HTMLImageElement).decode().then(() => true, () => false))));

  for (const size of [COMPUTERS[0], PHONE]) {
    test(`is drawn at a Domino Poker table (${size.width}x${size.height})`, async ({ page }) => {
      const room = await openRoom(page, size, "en");
      for (const [index, frames] of TABLES.entries()) {
        await room.show("IN_GAME", wearing(frames), { active: 2, dealer: 1 });
        await expect.poll(() => drawn(page)).toEqual([true, true, true, true]);
        await shoot(page, `all-poker-${index}`, size, "en");
      }
    });
  }

  test("is drawn at a Classic Domino table", async ({ page }) => {
    test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
    for (const [index, frames] of TABLES.entries()) {
      await openClassicRooms(page, COMPUTERS[0], "en", frames, "playing");
      await expect.poll(() => drawn(page)).toEqual([true, true, true, true]);
      await shoot(page, `all-classic-${index}`, COMPUTERS[0], "en");
    }
  });
});
