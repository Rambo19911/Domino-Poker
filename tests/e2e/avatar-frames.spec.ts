import { SUPPORT_HUMAN_ITEM_ID, type PublicLoadout, type RoomSeatView, type RoomView, type ServerEvent } from "@domino-poker/shared";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { serverPort } from "./ports";

// The frame around an avatar, at the Domino Poker tables and in the waiting room: where it
// stands, that nothing of the seat is lost behind it, and that a player without one looks as
// before. The server is played by the test.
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
  ".gameShell, .mpLobby { background: #14201c !important } .gameShell::before, .gameShell::after, .mpLobby::before, .mpLobby::after { display: none !important } *, *::before, *::after { backdrop-filter: none !important }";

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

const wearing = (frames: readonly (string | undefined)[]): readonly RoomSeatView[] =>
  SEATS.map((each, index) => ({ ...each, loadout: frames[index] === undefined ? undefined : { frame: frames[index] } }));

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

async function openSinglePlayer(page: Page, size: Size, language: string, look: PublicLoadout): Promise<void> {
  await prepare(page, size, language);
  await page.addInitScript(() => {
    localStorage.setItem("domino-poker-auth-token", "frames-e2e-token");
    window.Worker = class extends EventTarget {
      postMessage(): void {}
      terminate(): void {}
    } as unknown as typeof Worker;
  });
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": {
      user: { id: "frames-e2e", username: "Long_Name_Of_20_Char", avatar: "avatar-01" },
      stats: { wins: 30, losses: 1, gamesPlayed: 31 },
      rankBadge: null,
      balance: 500,
      language
    },
    "/store/owned": { owned: [SUPPORT_HUMAN_ITEM_ID] },
    "/store/loadout": { loadout: look, public: look, saved: true }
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
  // The same deal each time, one in which a bot bids first; the bots above only think.
  await page.evaluate(() => void (Math.random = () => 0.4));
  await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
  await expect(page.locator(isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4);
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
        await expect(page.locator(".frameImg")).toHaveCount(0);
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
        await expect(page.locator(".frameImg")).toHaveCount(1);
        await shoot(page, "sp-framed", size, language);
      });
    });
  }
}

for (const size of SIZES) {
  test(`the eye of The Sage is a small mark on every seat, framed or not, and covers no word (${size.width}px)`, async ({ page }) => {
    const room = await openRoom(page, size, "lv");
    const marked = (seats: readonly RoomSeatView[]) => seats.map((each, index) => ({ ...each, hintsUsed: [1, 3, 3, 2][index] }));
    for (const [name, seats] of [["bare", SEATS], ["framed", wearing(FRAMES)]] as const) {
      await room.show("IN_GAME", marked(seats), { active: 2, dealer: 1 });
      await expect(page.locator(".sageMark")).toHaveText(["1", "3", "3", "2"]);
      const drawn = await page.locator(".sageMark").evaluateAll((marks) =>
        marks.map((mark) => {
          const wrap = mark.parentElement!;
          const scale = wrap.getBoundingClientRect().width / wrap.offsetWidth;
          const box = mark.getBoundingClientRect();
          const covered = [...wrap.querySelectorAll(".profileName, .profileTitle, .mpmProfileTitle, .avatarRankBadge, .autoPlayMark")].filter((part) => {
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
        expect(width).toBeCloseTo(isPhone(size) ? 108 : 28, 0);
        expect(height).toBeCloseTo(isPhone(size) ? 50 : 44, 0);
        expect(onScreen).toBe(true);
        expect(covered, name).toEqual([]);
      }
    }
  });
}
