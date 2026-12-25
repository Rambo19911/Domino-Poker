import type { RoomSummary } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { PLACES, seenOf, type Box, type Piece, type PlaceName } from "../../apps/web/lib/decor/places";
import { bot, free, human, listFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";
import { readings } from "./readable";
import { samePicture } from "./same-picture";

// The decor of the screens that have it: it stands behind the content, in the place that is empty, and
// changes nothing of what was there. How each piece is drawn is tested by its component.

const OWNERS = { width: 1920, height: 910 };
const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
type Size = typeof OWNERS;

const at = (place: PlaceName): string => `.decor[data-place="${place}"]`;

/** Every button, tab and row of a screen, by what it says, with its box. */
const contentOf = (page: Page, screen: string): Promise<readonly string[]> =>
  page.locator(`${screen} :is(button, input, [role="tab"], li, h1, h2, p, b)`).evaluateAll((all) =>
    all.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return `${element.tagName} ${element.textContent}: ${[x, y, width, height].join(" ")}`;
    })
  );

const takeAway = (page: Page): Promise<void> => page.locator(".decor").evaluateAll((all) => all.forEach((decor) => decor.remove()));

/** Everything stays where it was once the decor is taken away, and each button is what a click on it meets. */
async function expectBehind(page: Page, screen: string): Promise<void> {
  for (const button of await page.locator(`${screen} button:enabled`).all()) await button.click({ trial: true });
  const withDecor = await contentOf(page, screen);
  await takeAway(page);
  expect(await contentOf(page, screen)).toEqual(withDecor);
}

const PICTURES: readonly Piece["kind"][] = ["object", "tiles"];

/** What is seen of a place's pictures and lines, on the screen, without those a screen has no room for; and the region they lie in. */
async function seenIn(page: Page, place: PlaceName): Promise<{ readonly region: Box; readonly seen: readonly Box[] }> {
  const pieces: readonly Piece[] = PLACES[place].pieces;
  const drawn = page.locator(`${at(place)} > .decorPiece`);
  await expect(drawn).toHaveCount(pieces.length);
  const region = (await page.locator(at(place)).boundingBox())!;
  const boxes = await drawn.evaluateAll((all) => all.map((piece) => piece.getBoundingClientRect().toJSON() as Box));
  return { region, seen: pieces.flatMap((piece, index) => ((PICTURES.includes(piece.kind) || piece.kind === "line") && boxes[index]!.width > 0 ? [seenOf(piece, boxes[index]!)] : [])) };
}

function expectInside({ region, seen }: { readonly region: Box; readonly seen: readonly Box[] }): void {
  expect(seen.length).toBeGreaterThan(0);
  for (const { x, y, width, height } of seen) {
    expect(x).toBeGreaterThanOrEqual(region.x);
    expect(y).toBeGreaterThanOrEqual(region.y);
    expect(x + width).toBeLessThanOrEqual(region.x + region.width);
    expect(y + height).toBeLessThanOrEqual(region.y + region.height);
  }
}

interface Visitor {
  readonly size: Size;
  readonly language?: string;
  readonly guest?: boolean;
}

/** The server of a page, played by the test: it knows Marta, or a guest, welcomes them, and then sends what `answer` has for each kind of frame. */
async function playServer(page: Page, { size, language = "en", guest = false }: Visitor, answer: (type: string, now: number) => readonly object[]): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript(([locale, token]) => {
    localStorage.setItem("domino-poker-locale", locale!);
    if (token) localStorage.setItem("domino-poker-auth-token", token);
  }, [language, guest ? "" : "e2e"]);
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
  const me = { user: { id: "u-marta", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 500, language };
  await page.route((url) => Number(url.port) === serverPort, (route) => {
    const isMe = !guest && new URL(route.request().url()).pathname === "/auth/me";
    return route.fulfill(isMe ? { status: 200, headers, json: me } : { status: 404, headers, json: {} });
  });
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) =>
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        const send = (frame: object) => ws.send(JSON.stringify(frame));
        const serverNow = Date.now();
        if (type === "PING") send({ type: "PONG", clientTime, serverNow });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: guest ? "#83892" : "Marta", reconnectToken: "e2e", serverNow });
        answer(type, serverNow).forEach(send);
      })
  );
}

test.describe("the open rooms of Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  const SCREEN = ".classicRooms";
  const table = (page: Page) => page.locator(`${at("classicList")} > [data-kind="object"]`);
  const rooms = (count: number) =>
    Array.from({ length: count }, (_, index) => summary({ id: `room-${index}`, entryFee: index % 2 === 0 ? 0 : 50, seats: [human(`Player ${index}`), bot, free, free] }));

  /** The lobby of a signed-in player whose server has `count` rooms; `null`: it has not said yet. */
  async function open(page: Page, size: Size, count: number | null, language = "en"): Promise<void> {
    await playServer(page, { size, language }, (type, now) => (type === "CLASSIC_LIST_SUBSCRIBE" && count !== null ? [listFrame(rooms(count), now)] : []));
    await page.goto("/#classic-rooms");
    // The coins are known, and the "connection lost" beside them is gone.
    await expect(page.locator(".classicRoomsChip")).toHaveText([/500/]);
    if (count !== null) await expect(page.locator(count === 0 ? ".classicRoomsEmpty" : ".classicRoomRow").first()).toBeVisible();
  }

  for (const size of [OWNERS, LAPTOP])
    for (const count of [0, 2, 8])
      test(`a table stands behind ${count} rooms at ${size.width}x${size.height}, whole only while there are none`, async ({ page }) => {
        await open(page, size, count);
        await expect(table(page)).toHaveCSS("opacity", count === 0 ? "1" : "0.17");
        expectInside(await seenIn(page, "classicList"));
        await expectBehind(page, SCREEN);
      });

  // Italian has the longest line; in the smaller window every language's reaches over the table's gold rim.
  for (const size of [OWNERS, LAPTOP])
    test(`the words on the table are read well at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, size, 0, "it");
      await expect(page.locator(`${at("classicList")} .decorPicture:not([data-ready])`)).toHaveCount(0);
      const words = await readings(page, page.locator(".classicRoomsEmpty > :not(button)"));
      expect(words).toHaveLength(2);
      for (const { words: line, contrast } of words) expect.soft(contrast, line).toBeGreaterThanOrEqual(4.5);
    });

  test("a tab without rooms has the whole table, whatever the other tabs have", async ({ page }) => {
    await open(page, OWNERS, 1);
    await expect(table(page)).toHaveCSS("opacity", "0.17");
    await page.getByRole("tab", { name: /^For coins/ }).click();
    await expect(table(page)).toHaveCSS("opacity", "1");
  });

  // English is short; French and Dutch have the longest rules.
  for (const language of ["en", "fr", "nl"])
    test(`the fan stands under the rules, clear of their last button (${language})`, async ({ page }) => {
      await open(page, OWNERS, 0, language);
      const button = (await page.locator(".classicRoomsGuide").boundingBox())!;
      const side = await seenIn(page, "classicSide");
      expectInside(side);
      for (const { y } of side.seen) expect(y).toBeGreaterThanOrEqual(button.y + button.height);
    });

  test("where the rules leave no room under them, there is no fan", async ({ page }) => {
    await open(page, LAPTOP, 0, "fr");
    await expect(table(page)).toBeVisible();
    await expect(page.locator(at("classicSide"))).toBeHidden();
  });

  test("there is no decor before the rooms are known, nor on a phone", async ({ page }) => {
    await open(page, OWNERS, null);
    await expect(page.locator(".classicRoomsRules")).toBeVisible();
    await expect(page.locator(".decor")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, PHONE, 0);
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});

test.describe("the multiplayer lobby", () => {
  const SCREEN = ".mpLobby";
  const FULL_SCREEN = { width: 1920, height: 1080 };
  const objectOf = (page: Page, place: PlaceName) => page.locator(`${at(place)} > [data-kind="object"]`);
  const columns = (page: Page) => page.locator(".mpColumn");

  /** How many public and how many private rooms the server has. */
  type Rooms = readonly [open: number, locked: number];
  const room = (isPrivate: boolean) => (_: unknown, index: number): RoomSummary => {
    const now = Date.now();
    const visibility = isPrivate ? "private" : "public";
    return { id: `${visibility}-${index}`, code: "ABC234", visibility, isPrivate, status: index % 4 === 3 ? "IN_GAME" : "WAITING", seatsFilled: 1 + (index % 4), seatsTotal: 4, hostDisplayId: `Player ${index}`, createdAt: now, expiresAt: now + 3_000_000, numberOfRounds: 7, entryFee: index % 2 === 0 ? 0 : 5000 };
  };

  /** The lobby once the server has said which rooms it has; `null`: it has not said yet. */
  async function open(page: Page, visitor: Visitor, rooms: Rooms | null): Promise<void> {
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await playServer(page, visitor, (type) => {
      if (type !== "HELLO" || rooms === null) return [];
      const [open, locked] = rooms.map((length, index) => Array.from({ length }, room(index === 1)));
      return [{ type: "LOBBY_STATE", rooms: [...open!, ...locked!], onlineCount: 3 }];
    });
    await page.goto("/");
    await expect(page.locator(SCREEN)).toBeVisible();
    if (rooms !== null && visitor.size !== PHONE) await expect(page.locator(".mpColumnHead .mpChip")).toHaveText([`${rooms[0]}`, `${rooms[1]}`, /3/]);
  }

  for (const size of [OWNERS, LAPTOP])
    for (const rooms of [[0, 0], [2, 2], [7, 0], [0, 7]] as const)
      test(`a table stands behind ${rooms[0]} open rooms and a lock behind ${rooms[1]} private ones at ${size.width}x${size.height}, each whole while its column has none`, async ({ page }) => {
        await open(page, { size, guest: rooms[0] === 2 }, rooms);
        await expect(objectOf(page, "mpPublic")).toHaveCSS("opacity", rooms[0] === 0 ? "0.82" : "0.18");
        await expect(objectOf(page, "mpPrivate")).toHaveCSS("opacity", rooms[1] === 0 ? "0.82" : "0.18");
        expectInside(await seenIn(page, "mpPublic"));
        expectInside(await seenIn(page, "mpPrivate"));
        await expectBehind(page, SCREEN);
      });

  for (const size of [OWNERS, FULL_SCREEN])
    test(`loose tiles stand beside the columns and a line under them at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size }, [0, 0]);
      const around = await seenIn(page, "mpShell");
      expect(around.seen).toHaveLength(3);
      expectInside(around);
      const [first, , last] = await Promise.all((await columns(page).all()).map(async (column) => (await column.boundingBox())!));
      const isClear = ({ x, y, width }: Box): boolean => x + width <= first!.x || x >= last!.x + last!.width || y >= first!.y + first!.height;
      expect(around.seen.filter((box) => !isClear(box))).toEqual([]);
    });

  // Ukrainian has the highest rows: in a narrow column their words take a line more.
  for (const size of [OWNERS, LAPTOP, { width: 1120, height: 900 }])
    test(`the line at the foot of a column goes through no room at ${size.width}x${size.height}`, async ({ page }) => {
      for (const count of [2, 3, 4, 5]) {
        await page.goto("about:blank");
        await open(page, { size, language: "uk" }, [count, count]);
        await expect(objectOf(page, "mpPublic")).toBeVisible();
        const struck = await columns(page).evaluateAll((all) =>
          all.flatMap((column) => {
            const line = column.querySelector('.decor > [data-kind="line"]')?.getBoundingClientRect();
            const words = [...column.querySelectorAll(".mpRoomRow, .mpHint")].map((element) => element.getBoundingClientRect());
            return line === undefined || line.height === 0 ? [] : words.filter(({ top, bottom }) => top < line.bottom && bottom > line.top);
          })
        );
        expect(struck, `${count} rooms`).toEqual([]);
        if (count === 2) await expect(page.locator(`${at("mpPublic")} > [data-kind="line"]`)).toBeVisible();
      }
    });

  // Bubbles has the least contrast of all looks. With two rooms the last words of the smaller window lie on
  // the table, with seven the rooms do. A room whose game is on is dimmed, with the decor and without.
  for (const [size, count] of [[OWNERS, 7], [LAPTOP, 2]] as const)
    test(`words are read well over the decor of ${count} rooms at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "lv" }, [count, count]);
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "bubbles"));
      await expect(objectOf(page, "mpPublic")).toBeVisible();
      await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
      const words = await readings(page, page.locator(":is(.mpColumn:has(> .decor) .mpHint, .mpRoomRow:not(.isLocked) :is(.mpRoomName, .mpRoomSeats, .mpChip, .mpRoomButton))"));
      expect(words.length).toBeGreaterThan(count * 4);
      for (const { words: line, contrast } of words) expect.soft(contrast, line).toBeGreaterThanOrEqual(4.5);
    });

  test("a window without room beside the columns has no loose tiles", async ({ page }) => {
    await open(page, { size: LAPTOP }, [0, 0]);
    await expect(objectOf(page, "mpPublic")).toBeVisible();
    await expect(page.locator(at("mpShell"))).toHaveCount(0);
  });

  test("a window without room under the columns has nothing there, but its loose tiles", async ({ page }) => {
    await open(page, { size: { width: 1920, height: 800 } }, [0, 0]);
    await expect(page.locator(`${at("mpShell")} > [data-kind="tiles"]`)).toHaveCount(2);
    for (const kind of ["rays", "line"]) await expect(page.locator(`${at("mpShell")} > [data-kind="${kind}"]`)).toBeHidden();
  });

  // The rays rise from under the window's edge, higher than the columns' lower end.
  for (const size of [OWNERS, FULL_SCREEN])
    test(`the decor is seen in the rooms' columns and beside them, and nothing of it in the chat at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size }, [0, 0]);
      await expect(page.locator(`${at("mpShell")} > [data-kind="rays"]`)).toBeVisible();
      await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
      const boxes = await Promise.all((await columns(page).all()).map(async (column) => (await column.boundingBox())!));
      const shoot = async (): Promise<readonly Buffer[]> => {
        const pictures: Buffer[] = [];
        for (const clip of [{ x: 0, y: 200, width: 290, height: 600 }, ...boxes]) pictures.push(await page.screenshot({ clip }));
        return pictures;
      };
      const shown = await shoot();
      await takeAway(page);
      const bare = await shoot();
      expect(await Promise.all(shown.map((picture, index) => samePicture(picture, bare[index]!)))).toEqual([false, false, false, true]);
    });

  test("there is no decor before the rooms are known, nor on a phone", async ({ page }) => {
    await open(page, { size: OWNERS }, null);
    await expect(columns(page)).toHaveCount(3);
    await expect(page.locator(".decor")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, { size: PHONE }, [0, 0]);
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});
