import { SEASON_LOOKS } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";

import { PLACES, seenOf, type Box, type Piece, type PlaceName } from "../../apps/web/lib/decor/places";
import { serverPort } from "./ports";
import { readings } from "./readable";

// What the tests of every screen with decor need: a server played by the test, and the questions they all ask. What is
// seen of the decor, is that whole, does everything stay where it was, and are the words over it read well?
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const OWNERS = { width: 1920, height: 910 };
export const LAPTOP = { width: 1366, height: 768 };
export const SMALL = { width: 1280, height: 720 };
export const PHONE = { width: 390, height: 844 };
export type Size = typeof OWNERS;

export interface Visitor {
  readonly size: Size;
  readonly language?: string;
  readonly guest?: boolean;
}

/** The server of a page, played by the test: it knows Marta, or a guest, welcomes them, and then sends what `answer` has for each kind of frame. `told`: what it answers when it is asked over HTTP, by the path. */
export async function playServer(page: Page, { size, language = "en", guest = false }: Visitor, answer: (type: string, now: number) => readonly object[], told: Readonly<Record<string, object>> = {}): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript(([locale, token]) => {
    localStorage.setItem("domino-poker-locale", locale!);
    if (token) localStorage.setItem("domino-poker-auth-token", token);
  }, [language, guest ? "" : "e2e"]);
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
  const me = { user: { id: "u-marta", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 500, language };
  await page.route((url) => Number(url.port) === serverPort, (route) => {
    const json = { ...told, ...(guest ? {} : { "/auth/me": me }) }[new URL(route.request().url()).pathname];
    return route.fulfill(json === undefined ? { status: 404, headers, json: {} } : { status: 200, headers, json });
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

/** Opens a layer or a window from the lobby. A busy server shows the page a while before its buttons work, and a click in that time is lost: it is pressed until it opens. */
export async function openFrom(page: Page, button: string, opened: string): Promise<void> {
  await page.goto("/");
  await expect(async () => {
    if (!(await page.locator(opened).isVisible())) await page.locator(button).click({ timeout: 1_000 });
    await expect(page.locator(opened)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 25_000 });
}

export const at = (place: PlaceName): string => `.decor[data-place="${place}"]`;

export const objectOf = (page: Page, place: PlaceName): Locator => page.locator(`${at(place)} > [data-kind="object"]`);

const SEEN: readonly Piece["kind"][] = ["object", "tiles", "line"];

/** What is seen of a place's pictures and lines, on the screen, without those a screen has no room for; and the region they lie in. */
export async function seenIn(page: Page, place: PlaceName): Promise<{ readonly region: Box; readonly seen: readonly Box[] }> {
  const pieces: readonly Piece[] = PLACES[place].pieces;
  const drawn = page.locator(`${at(place)} > .decorPiece`);
  await expect(drawn).toHaveCount(pieces.length);
  const region = (await page.locator(at(place)).boundingBox())!;
  const boxes = await drawn.evaluateAll((all) => all.map((piece) => piece.getBoundingClientRect().toJSON() as Box));
  return { region, seen: pieces.flatMap((piece, index) => (SEEN.includes(piece.kind) && boxes[index]!.width > 0 ? [seenOf(piece, boxes[index]!)] : [])) };
}

export function expectInside({ region, seen }: { readonly region: Box; readonly seen: readonly Box[] }): void {
  expect(seen.length).toBeGreaterThan(0);
  for (const { x, y, width, height } of seen) {
    expect(x).toBeGreaterThanOrEqual(region.x);
    expect(y).toBeGreaterThanOrEqual(region.y);
    expect(x + width).toBeLessThanOrEqual(region.x + region.width);
    expect(y + height).toBeLessThanOrEqual(region.y + region.height);
  }
}

export interface Line extends Box {
  readonly words: string;
}

/** Each line of words in a part of the screen, as wide as its words are. */
export const linesIn = (page: Page, part: string): Promise<readonly Line[]> =>
  page.locator(part).evaluateAll((all) =>
    all.flatMap((root) => {
      const lines: Line[] = [];
      const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const range = document.createRange();
        range.selectNode(words.currentNode);
        for (const { x, y, width, height } of range.getClientRects()) if (width > 0) lines.push({ words: words.currentNode.textContent!, x, y, width, height });
      }
      return lines;
    })
  );

export const isOver = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Every button, tab and row of a screen, by what it says, with its box. A clock goes on between two looks: what it shows is left out. */
export const contentOf = (page: Page, screen: string): Promise<readonly string[]> =>
  page.locator(`${screen} :is(button, input, [role="tab"], li, h1, h2, p, b)`).evaluateAll((all) =>
    all.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return `${element.tagName} ${element.textContent!.replace(/\d+(?::\d\d)+/gu, "0:00")}: ${[x, y, width, height].join(" ")}`;
    })
  );

/** Leaves a screen as it was before it had decor. `helpers`: what else is there for the decor alone, such as a box that holds what a list leaves empty. */
export const takeAway = (page: Page, ...helpers: readonly string[]): Promise<void> =>
  page.locator([".decor", ...helpers].join(", ")).evaluateAll((all) => all.forEach((element) => element.remove()));

/** Everything stays where it was once the decor is taken away, and each button is what a click on it meets. `helpers`: as for `takeAway`. */
export async function expectBehind(page: Page, screen: string, ...helpers: readonly string[]): Promise<void> {
  for (const button of await page.locator(`${screen} button:enabled`).all()) await button.click({ trial: true });
  const withDecor = await contentOf(page, screen);
  await takeAway(page, ...helpers);
  expect(await contentOf(page, screen)).toEqual(withDecor);
}

/**
 * Draws the page in another look, "" for the standard one, and waits until its scene and its decor are painted. Before
 * that words are read over what was there, or not at all: a scene that comes between the two pictures changes everything.
 */
export async function wear(page: Page, look: string): Promise<void> {
  await page.evaluate((id) => (document.documentElement.dataset.theme = id), look);
  await page.evaluate(async () => {
    const scenes = [...document.querySelectorAll(".lobbyShell, .mpLobby, .gameShell")].flatMap((screen) => [...getComputedStyle(screen).backgroundImage.matchAll(/url\("([^"]+)"\)/gu)].map(([, url]) => url!));
    await Promise.all(scenes.map((url) => Object.assign(new Image(), { src: url }).decode()));
  });
  const decor = SEASON_LOOKS.some((season) => season === look) ? look : "base";
  await expect(page.locator(`.decor:not([data-look="${decor}"]), .decorPicture:not([data-ready])`)).toHaveCount(0);
  await page.waitForTimeout(300);
}

/** The words of a screen that are read worse than they should be, in Bubbles, the look that has the least contrast of all. `atLeast`: the screen has more words than that, or it is not there yet. */
export async function readBadly(page: Page, parts: string, atLeast: number): Promise<readonly string[]> {
  await wear(page, "bubbles");
  const words = await readings(page, page.locator(parts));
  expect(words.length).toBeGreaterThan(atLeast);
  return words.filter(({ contrast }) => contrast < 4.5).map(({ words: line, contrast }) => `${line}: ${contrast}`);
}
