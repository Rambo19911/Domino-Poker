import { devices, expect, test, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";

import { friendTexts } from "../../apps/web/lib/friends/texts";
import { getAppStrings, locales, type Locale } from "../../apps/web/lib/i18n";
import { isOver, linesIn } from "./decor-parts";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort, webPort } from "./ports";
import { pressUntil } from "./press-until";
import { MP_ROOM, mockUpdate, openAt } from "./update-mocks";

// A player at a table that waits calls a friend: two presses, and the friend who gets the link sits beside them.

test.setTimeout(150_000);

const COMPUTER: BrowserContextOptions = { viewport: { width: 1366, height: 768 } };
const PHONE: BrowserContextOptions = devices["Pixel 7"];
const SITE = "https://domino-poker.com";

interface Host {
  readonly page: Page;
  readonly code: string;
  /** Every host the page asked for anything. */
  readonly asked: ReadonlySet<string>;
}

/** What the phone's own list of apps was given, in the order of the presses. */
const given = (page: Page): Promise<readonly ShareData[]> => page.evaluate(() => (window as unknown as { given: ShareData[] }).given);

/** Somebody with a table of their own that waits. */
async function hostTable(browser: Browser, look: BrowserContextOptions, token?: string): Promise<Host> {
  const context = await browser.newContext({ ...look, reducedMotion: "reduce" });
  await context.addInitScript((key) => {
    if (key !== undefined) localStorage.setItem("domino-poker-auth-token", key);
    const given: ShareData[] = [];
    Object.assign(window, { given });
    Object.defineProperty(navigator, "share", { configurable: true, value: async (data: ShareData) => void given.push(data) });
  }, token);
  const page = await context.newPage();
  const asked = new Set<string>();
  context.on("request", (request) => asked.add(new URL(request.url()).host));
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  const create = page.getByRole("button", { name: /Create room/ }).first();
  await pressUntil(page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first(), create, 60_000);
  await create.click();
  await page.getByRole("dialog").getByRole("radio", { name: /Private/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
  return { page, code: await page.locator(".mpRoomCodePanel strong").innerText(), asked };
}

const invites = (page: Page) => page.getByRole("button", { name: "Invite", exact: true });
const inSeat = (page: Page, number: number) => page.locator(".mpSeatCard").nth(number - 1).getByRole("button", { name: "Invite", exact: true });

async function account(request: APIRequestContext): Promise<{ readonly token: string; readonly ownCode: string }> {
  const username = `Share${`${Date.now()}`.slice(-8)}`;
  const made = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "Share-link-e2e-1", email: `${username}@example.test` } });
  const { token } = (await made.json()) as { token: string };
  const lists = await request.get(`${serverOrigin}/friends`, { headers: { authorization: `Bearer ${token}` } });
  return { token, ownCode: ((await lists.json()) as { code: string }).code };
}

/** The friend presses the link as it came, but that this game stands at another address. */
async function comeBy(browser: Browser, look: BrowserContextOptions, link: string): Promise<Page> {
  const context = await browser.newContext({ ...look, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(new URL(link).pathname);
  await expect(page.locator(".mpSeatGrid")).toBeVisible({ timeout: 60_000 });
  return page;
}

test("on a computer a press on an empty seat and one on a messenger send the link, and the friend who gets it sits at the table", async ({ browser, request }) => {
  const { token, ownCode } = await account(request);
  const { page, code, asked } = await hostTable(browser, COMPUTER, token);
  await inSeat(page, 2).click();
  const dialog = page.getByRole("dialog", { name: "Invite to this table" });
  await expect(dialog.getByRole("textbox", { name: "Link to this table" })).toHaveValue(`${SITE}/j/${code}/${ownCode}`);
  await expect(dialog.getByRole("link")).toHaveText(["WhatsApp", "Telegram", "Facebook", "X"]);
  expect(await given(page)).toEqual([]);
  await dialog.locator("img").evaluate((image: HTMLImageElement) => image.decode());
  expect([...asked].sort()).toEqual([`127.0.0.1:${webPort}`, `127.0.0.1:${serverPort}`].sort());

  // The messenger's page is not opened for real: what is asked of it is enough.
  await page.context().route("https://wa.me/**", (route) => route.fulfill({ contentType: "text/html", body: "WhatsApp" }));
  const [chat] = await Promise.all([page.waitForEvent("popup"), dialog.getByRole("link", { name: "WhatsApp" }).click()]);
  await chat.waitForLoadState();
  const message = new URL(chat.url()).searchParams.get("text")!;
  expect(message).toBe(`A seat is kept for you ${SITE}/j/${code}/${ownCode}`);
  expect(await chat.evaluate(() => [window.opener, document.referrer])).toEqual([null, ""]);

  await comeBy(browser, COMPUTER, message.split(" ").at(-1)!);
  await expect(page.getByText("Seats: 2/4")).toBeVisible();
});

test("on a phone one press gives the link to the phone's own list of apps, a table full of bots too", async ({ browser }) => {
  const { page, code, asked } = await hostTable(browser, PHONE);
  await invites(page).first().click();
  await page.getByRole("button", { name: "Fill bots" }).click();
  await expect(page.getByText("Seats: 4/4")).toBeVisible();
  await inSeat(page, 4).click();
  const link = { text: "A seat is kept for you", url: `${SITE}/j/${code}` };
  expect(await given(page)).toEqual([link, link]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect([...asked].sort()).toEqual([`127.0.0.1:${webPort}`, `127.0.0.1:${serverPort}`].sort());

  const friend = await comeBy(browser, PHONE, link.url);
  await expect(friend.locator(".mpSeatCard").filter({ hasText: "AI" })).toHaveCount(2);
  await expect(page.locator(".mpSeatCard").filter({ hasText: "AI" })).toHaveCount(2);
  await expect(invites(page)).toHaveCount(3);
});

/** A room with the player, a bot and two empty seats in it, as the server tells of it. */
function roomFrame(status: "WAITING" | "STARTING"): { readonly type: string; readonly room: object } {
  const now = Date.now();
  const seat = (index: number, kind: string, displayId?: string) => ({ index, kind, displayId, isHost: index === 0, isAI: kind === "bot" });
  const seats = [seat(0, "human", "#83892"), seat(1, "empty"), seat(2, "bot", "#97890"), seat(3, "empty")];
  return { type: "ROOM_JOINED", room: { id: MP_ROOM, code: "K7QM2XWD", visibility: "private", isPrivate: true, status, seatsFilled: 2, seatsTotal: 4, hostDisplayId: "#83892", createdAt: now, expiresAt: now + 3_600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats } };
}

/** The same page with that room, in any language. */
async function openRoom(page: Page): Promise<{ readonly show: (status: "WAITING" | "STARTING") => Promise<void>; readonly speak: (language: Locale) => Promise<void> }> {
  const world = await mockUpdate(page, { place: "mp-room" });
  await openAt(page, "mp-room");
  await expect(page.locator(".mpSeatGrid")).toBeVisible({ timeout: 60_000 });
  return {
    show: async (status) => {
      world.tell(roomFrame(status));
      await expect(page.locator(".mpSeatCard.isEmpty")).toHaveCount(2);
      await expect(page.locator(".mpSeatCard").getByRole("button")).toHaveCount(status === "WAITING" ? 3 : 0);
    },
    speak: async (language) => {
      await page.evaluate((locale) => localStorage.setItem("domino-poker-locale", locale), language);
      await page.reload();
      await expect(page.locator(".mpWaitingTop h2")).toHaveText(getAppStrings(language).mpWaitingRoomTitle);
    }
  };
}

const boxes = (page: Page) =>
  page.locator(".mpSeatCard").evaluateAll((all) =>
    all.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    })
  );

// The longest words for it and for an empty seat, and the shortest.
for (const [width, height] of [[1366, 768], [390, 844]] as const)
  test(`Invite moves no seat, and no word is cut or lies on another, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const room = await openRoom(page);
    for (const language of ["be", "de", "fi", "nl", "en"] as const) {
      await room.speak(language);
      await room.show("STARTING");
      const without = await boxes(page);
      await room.show("WAITING");
      await expect(page.getByRole("button", { name: friendTexts(language)("invite"), exact: true })).toHaveCount(4);
      expect(await boxes(page), language).toEqual(without);
      const lines = await linesIn(page, ".mpWaitingRoom :is(button, .mpSeatInfo strong, .mpSeatInfo > span, .mpRoomCodePanel strong, .mpSeatIndex)");
      expect(lines.filter((one, at) => lines.slice(at + 1).some((other) => one.words !== other.words && isOver(one, other))), language).toEqual([]);
      const cut = await page.locator(".mpSeatCard :is(button, strong)").evaluateAll((all) => all.filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent));
      expect(cut, language).toEqual([]);
    }
  });

for (const width of [390, 360])
  test(`no word of the title is broken on a phone, in any language, ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openRoom(page);
    const buttons = (await page.locator(".mpLobbyHeaderActions").boundingBox())!;
    for (const { code: language } of locales) {
      const { mpLobbyTitle, mpLobbyLabel } = getAppStrings(language);
      const broken = await page.locator(".mpLobbyTitle").evaluate((title, [first, second]) => {
        const [text, tag] = [title.firstChild!, title.querySelector("span")!.firstChild!];
        text.textContent = first!;
        tag.parentElement!.textContent = ` ${second!}`;
        const words = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        while (words.nextNode())
          for (const { 0: word, index } of words.currentNode.textContent!.matchAll(/\S+/gu)) {
            const range = document.createRange();
            range.setStart(words.currentNode, index);
            range.setEnd(words.currentNode, index + word.length);
            if (range.getClientRects().length !== 1) found.push(word);
          }
        return found;
      }, [mpLobbyTitle, mpLobbyLabel]);
      expect(broken, language).toEqual([]);
      const lines = await linesIn(page, ".mpLobbyTitle");
      expect(lines.length, language).toBeGreaterThan(0);
      expect(lines.filter((line) => isOver(line, buttons) || line.x + line.width > width), language).toEqual([]);
    }
  });
