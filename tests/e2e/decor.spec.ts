import { expect, test, type Page } from "@playwright/test";

import { PLACES, seenOf, type Box, type Piece, type PlaceName } from "../../apps/web/lib/decor/places";
import { bot, free, human, listFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";
import { readings } from "./readable";

// The decor of the screens that have it: it stands behind the content, in the place that is empty, and
// changes nothing of what was there. How each piece is drawn is tested by its component.

const OWNERS = { width: 1920, height: 910 };
const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
type Size = typeof OWNERS;

const at = (place: PlaceName): string => `.decor[data-place="${place}"]`;

/** Every button, tab and row of a screen, by what it says, with its box. */
const contentOf = (page: Page, screen: string): Promise<readonly string[]> =>
  page.locator(`${screen} :is(button, [role="tab"], li, h1, h2, p, b)`).evaluateAll((all) =>
    all.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return `${element.tagName} ${element.textContent}: ${[x, y, width, height].join(" ")}`;
    })
  );

/** Everything stays where it was once the decor is taken away, and each button is what a click on it meets. */
async function expectBehind(page: Page, screen: string): Promise<void> {
  for (const button of await page.locator(`${screen} button:enabled`).all()) await button.click({ trial: true });
  const withDecor = await contentOf(page, screen);
  await page.locator(".decor").evaluateAll((all) => all.forEach((decor) => decor.remove()));
  expect(await contentOf(page, screen)).toEqual(withDecor);
}

const PICTURES: readonly Piece["kind"][] = ["object", "tiles"];

/** What is seen of a place's pictures and lines, on the screen; and the region they lie in. */
async function seenIn(page: Page, place: PlaceName): Promise<{ readonly region: Box; readonly seen: readonly Box[] }> {
  const region = (await page.locator(at(place)).boundingBox())!;
  const pieces: readonly Piece[] = PLACES[place].pieces;
  const boxes = await page.locator(`${at(place)} > .decorPiece`).evaluateAll((all) => all.map((piece) => piece.getBoundingClientRect().toJSON() as Box));
  expect(boxes).toHaveLength(pieces.length);
  return { region, seen: pieces.flatMap((piece, index) => (PICTURES.includes(piece.kind) || piece.kind === "line" ? [seenOf(piece, boxes[index]!)] : [])) };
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

test.describe("the open rooms of Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  const SCREEN = ".classicRooms";
  const table = (page: Page) => page.locator(`${at("classicList")} > [data-kind="object"]`);
  const rooms = (count: number) =>
    Array.from({ length: count }, (_, index) => summary({ id: `room-${index}`, entryFee: index % 2 === 0 ? 0 : 50, seats: [human(`Player ${index}`), bot, free, free] }));

  /** The lobby of a signed-in player whose server, played by the test, has `count` rooms; `null`: it has not said yet. */
  async function open(page: Page, size: Size, count: number | null, language = "en"): Promise<void> {
    await page.setViewportSize(size);
    await page.addInitScript((locale) => {
      localStorage.setItem("domino-poker-locale", locale);
      localStorage.setItem("domino-poker-auth-token", "e2e");
    }, language);
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
    const me = { user: { id: "u-marta", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 500, language };
    await page.route((url) => Number(url.port) === serverPort, (route) => {
      const isMe = new URL(route.request().url()).pathname === "/auth/me";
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
          if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow });
          if (type === "CLASSIC_LIST_SUBSCRIBE" && count !== null) send(listFrame(rooms(count), serverNow));
        })
    );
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
