import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { LETTERS_CONFIG, type FriendLists, type Letters, type PublicKey, type social, type Talk } from "@domino-poker/shared";

import { friendTexts } from "../../apps/web/lib/friends/texts";
import { locales, type Locale } from "../../apps/web/lib/i18n";
import { letterTexts } from "../../apps/web/lib/letters/texts";
import { keyOf } from "../../apps/web/test/publicKey";
import { friendsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { mockSocial } from "./social-mocks";

// The tab Letters of the window Friends: two people with accounts on the real server, each in a browser of their own, and
// how the tab stands on a phone in every language. Nobody translates here for real: the test does it.

test.setTimeout(150_000);

test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 360, height: 740 };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const onServer = (path: RegExp) => (url: URL) => Number(url.port) === serverPort && path.test(url.pathname);

interface Account {
  readonly name: string;
  readonly token: string;
  readonly key: PublicKey;
}

async function asked<Answer>(token: string | null, path: string, body?: object, method = body === undefined ? "GET" : "POST"): Promise<Answer> {
  const response = await fetch(`http://127.0.0.1:${serverPort}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token === null ? newcomer() : { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return (await response.json()) as Answer;
}

/** `language`: the account's own, which its page is in. */
async function account(called: string, language: Locale = "en"): Promise<Account> {
  const name = `${called}${randomBytes(3).toString("hex")}`;
  const { token } = await asked<{ token: string }>(null, "/auth/register", { username: name, password: "Letters-e2e-1234", email: `${name}@example.test` });
  const { user } = await asked<{ user: { publicKey: PublicKey } }>(token, "/auth/me");
  await asked(token, "/auth/me/language", { language }, "PATCH");
  return { name, token, key: user.publicKey };
}

async function twoFriends(...languages: readonly Locale[]): Promise<readonly [Account, Account]> {
  const [anna, ben] = await Promise.all([account("anna", languages[0]), account("ben", languages[1])]);
  await asked(anna.token, "/friends/ask", { player: ben.key });
  await asked(ben.token, "/friends/answer", { player: anna.key, accept: true });
  return [anna, ben];
}

const write = ({ token }: Account, to: Account, text: string) => asked(token, "/letters/send", { to: to.key, pressId: randomUUID(), text });

interface Visitor {
  readonly token: string;
  readonly size?: { readonly width: number; readonly height: number };
}

/** A browser of their own; an error on its page fails the test. `before`: what is set up before the page is opened. */
async function visit(browser: Browser, { token, size = COMPUTER }: Visitor, before?: (page: Page) => Promise<unknown>): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  await context.addInitScript((mine) => window.localStorage.setItem("domino-poker-auth-token", mine), token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await before?.(page);
  await page.goto("/");
  return page;
}

const friends = (page: Page) => page.locator(".friendsDialog");
const tab = (page: Page, locale: Locale) => friends(page).getByRole("tab", { name: letterTexts(locale)("tab") });
const talks = (page: Page) => friends(page).locator(".ltThread");
const talk = (page: Page) => friends(page).locator(".ltTalk[aria-label]");
const letters = (page: Page) => talk(page).locator("[data-seq]");
const field = (page: Page) => talk(page).locator("input");

async function openFriends(page: Page): Promise<void> {
  await pressUntil(friendsOf(page), friends(page), 60_000);
}
async function openLetters(page: Page, locale: Locale = "en"): Promise<void> {
  await openFriends(page);
  await tab(page, locale).click();
}

/** What each letter says in the language of the other one, by its number. */
type Translations = Readonly<Record<string, string>>;
/** The server with its translations on, and the test in the place of who makes them. */
async function translating(page: Page, translations: Translations): Promise<void> {
  await page.route(onServer(/^\/switches$/u), (route) => route.fulfill({ headers: CORS, json: { off: [] } }));
  await page.route(onServer(/^\/letters\/translate$/u), async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const { seq, targetLanguage } = route.request().postDataJSON() as { readonly seq: number; readonly targetLanguage: string };
    const translatedText = translations[`${seq} ${targetLanguage}`];
    return route.fulfill({ status: translatedText === undefined ? 503 : 200, headers: CORS, json: translatedText === undefined ? { error: "unavailable" } : { translatedText } });
  });
}

test("two friends write to each other in two languages, and each reads the other's letter in the own one after one press", async ({ browser }) => {
  const [anna, ben] = await twoFriends("pl", "lv");
  const TRANSLATIONS = { "1 lv": "Labvakar! Uzspēlēsim domino?", "2 pl": "Chętnie, o ósmej." };
  const annas = await visit(browser, { token: anna.token }, (page) => translating(page, TRANSLATIONS));
  const bens = await visit(browser, { token: ben.token, size: PHONE }, (page) => translating(page, TRANSLATIONS));
  await Promise.all([openFriends(annas), openFriends(bens)]);

  await friends(annas).getByRole("button", { name: letterTexts("pl")("startWith", { name: ben.name }), exact: true }).click();
  await expect(field(annas)).toBeFocused();
  await annas.keyboard.type("Dobry wieczór! Zagramy w domino?");
  await annas.keyboard.press("Enter");
  await expect(letters(annas)).toHaveCount(1);
  await expect(talk(annas).locator(".mpChatTranslateButton"), "one's own needs none").toHaveCount(0);

  await expect(friends(bens).getByRole("tablist"), "told while another tab is open").toHaveAccessibleName(new RegExp(letterTexts("lv")("tabNew", { count: 1 }), "u"));
  await tab(bens, "lv").click();
  await talks(bens).filter({ hasText: anna.name }).click();
  await expect(letters(bens)).toContainText("Dobry wieczór! Zagramy w domino?");
  await talk(bens).locator(".mpChatTranslateButton").click();
  await expect(letters(bens)).toContainText(TRANSLATIONS["1 lv"]);
  await field(bens).fill("Labprāt, astoņos.");
  await field(bens).press("Enter");

  await expect(letters(annas)).toHaveCount(2);
  await talk(annas).locator(".mpChatTranslateButton").click();
  await expect(letters(annas).last()).toContainText(TRANSLATIONS["2 pl"]);
  await expect(talks(annas), "its last words stand in the list").toContainText("Labprāt, astoņos.");
});

test("on a phone the way back leads from a letter to the list, and the cross to the lobby", async ({ browser }) => {
  const [anna, ben] = await twoFriends();
  await write(anna, ben, "Are you there?");
  const page = await visit(browser, { token: ben.token, size: PHONE });
  await openLetters(page);
  await expect(talks(page).locator(".ltWhen > b")).toContainText("1");
  await talks(page).click();
  await expect(talks(page)).toBeHidden();
  await expect(letters(page)).toBeInViewport();
  const back = friends(page).getByRole("button", { name: "All letters", exact: true });
  await expect(back).toBeFocused();
  await back.click();
  await expect(talks(page)).toBeFocused();
  await expect(talks(page).locator(".ltWhen > b"), "it has been read").toHaveCount(0);
  await expect(talk(page)).toHaveCount(0);
  await friends(page).getByRole("button", { name: "Close" }).click();
  await expect(friends(page)).toHaveCount(0);
});

test("the talk with somebody who is blocked goes from the list and from the screen", async ({ browser }) => {
  const [anna, ben] = await twoFriends();
  await write(anna, ben, "Hello");
  const page = await visit(browser, { token: ben.token });
  await openLetters(page);
  await expect(letters(page)).toHaveCount(1);
  await asked(ben.token, "/friends/block", { player: anna.key });
  await expect(talks(page)).toHaveCount(0);
  await expect(talk(page)).toHaveCount(0);
  await expect(friends(page).locator(".ltTalk")).toContainText("No letters yet");
});

test.describe("with letters the test has written", () => {
  const WIDE = "Wwwwwwwwwwwwwwwwwwww";
  const WHO = [WIDE, "Another_Long_Name_20", "Ben"];
  const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-02" });
  const LISTS: FriendLists = { friends: WHO.map(person), asked: [], asking: [], blocked: [], code: "K7QM2X" };
  const HOUR = 3_600_000;
  const letter = (seq: number): social.Letter => ({ seq, at: Date.now() - (200 - seq) * HOUR, mine: seq % 3 === 0, text: seq % 4 === 0 ? "A longer letter, with more words in it than there is room for in one line of a narrow telephone." : `Letter ${seq}` });
  const threadOf = (name: string, last: number, unread = 0): social.ThreadRow => {
    const { seq: _seq, ...words } = letter(last);
    return { id: `talk-${name}`, with: person(name), state: "open", last: words, unread, readSeq: last };
  };

  /** The account's own. */
  let language: string = "en";
  test.beforeEach(() => void (language = "en"));

  /** Three talks; the one with Ben has 120 letters. */
  async function written(page: Page): Promise<void> {
    const online: social.PersonState[] = WHO.map((name) => ({ u: keyOf(name), friend: true, online: true, place: { kind: "poker", state: "waiting", taken: 1, seats: 4, join: { roomId: "room-1", fee: 0 } } }));
    await mockSocial(page, { online, unread: { letters: 12, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
    const answers: Record<string, unknown> = {
      "/switches": { off: [] },
      "/auth/me": { user: { id: "u-marta", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 5_000, get language() { return language; } },
      "/friends": LISTS,
      "/friends/invited": { invited: [], played: 0, own: null },
      "/letters": { threads: [threadOf("Ben", 120), threadOf(WIDE, 119, 12), threadOf("Another_Long_Name_20", 60)], requests: [], from: "all" } satisfies Letters,
      "/letters/met": { met: [person("Mwwwwwwwwwwwwwwwwwww"), person("Dora")] }
    };
    await page.route(onServer(/./u), (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname.startsWith("/letters/with/")) {
        const before = Number(searchParams.get("before") ?? 121);
        const first = Math.max(1, before - LETTERS_CONFIG.pageLetters);
        return route.fulfill({ headers: CORS, json: { thread: threadOf("Ben", 120), letters: Array.from({ length: before - first }, (_, nth) => letter(first + nth)), may: "open" } satisfies Talk });
      }
      const answer = answers[pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, json: answer ?? { error: "not_found" } });
    });
  }

  test("who reads upwards gets the letters before, and the words under the eye stay where they are", async ({ browser }) => {
    const page = await visit(browser, { token: "letters-e2e-token" }, written);
    await openLetters(page);
    await expect(letters(page)).toHaveCount(50);
    await expect(letters(page).last()).toBeInViewport();
    const first = talk(page).locator('[data-seq="71"]');
    await first.scrollIntoViewIfNeeded();
    await expect(letters(page)).toHaveCount(100);
    await expect(first).toBeInViewport();
    await talk(page).locator('[data-seq="21"]').scrollIntoViewIfNeeded();
    await expect(letters(page)).toHaveCount(120);
    await expect(talk(page).locator('[data-seq="21"]')).toBeInViewport();
  });

  /** What lies over something else, is cut off, or has too little room, among the parts that are seen. */
  const wrongIn = (window: Locator) =>
    window.evaluate((element) => {
      const wrong: string[] = [];
      const room = element.getBoundingClientRect();
      const name = (part: Element) => part.getAttribute("aria-label") ?? part.textContent!.slice(0, 30);
      const seen = (selector: string) => [...element.querySelectorAll<HTMLElement>(selector)].filter((part) => part.getClientRects().length > 0);
      for (const part of seen("button, input, h3, time, .ltWhen > b, .talkWords")) {
        const { left, right } = part.getBoundingClientRect();
        if (left < room.left - 0.5 || right > room.right + 0.5) wrong.push(`out of the window: ${name(part)}`);
      }
      for (const part of seen(".uiTab, h3, .friendsCount")) if (part.scrollWidth > part.clientWidth + 1) wrong.push(`cut off: ${name(part)}`);
      for (const part of seen(".personWords > b")) if (part.getBoundingClientRect().width < Math.min(64, part.scrollWidth)) wrong.push(`no room for a name: ${name(part)}`);
      for (const group of seen(".friendsHead, .personRow, .ltHead")) {
        const parts = [...group.querySelectorAll<HTMLElement>(".uiTab, button:not(.openPlayer), .personWords, .ltWhen")].filter((part) => part.getClientRects().length > 0 && part !== group);
        parts.forEach((one, nth) => {
          for (const other of parts.slice(nth + 1)) {
            const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) wrong.push(`one over the other: ${name(one)} / ${name(other)}`);
          }
        });
      }
      return wrong;
    });

  for (const size of [NARROW, COMPUTER]) {
    test(`everything has its room, in every language (${size.width} px)`, async ({ browser }) => {
      test.setTimeout(300_000);
      const page = await visit(browser, { token: "letters-e2e-token", size }, written);
      for (const { code: locale } of locales) {
        language = locale;
        await page.reload();
        await openFriends(page);
        await expect(friends(page).getByRole("button", { name: friendTexts(locale)("rulesFirst") })).toBeVisible();
        await expect(friends(page).locator(".writeSign").first()).toBeVisible();
        expect.soft(await wrongIn(friends(page)), `${locale}: friends`).toEqual([]);
        await tab(page, locale).click();
        await expect(friends(page).locator(".ltMet li")).toHaveCount(2);
        expect.soft(await wrongIn(friends(page)), `${locale}: letters`).toEqual([]);
        await talks(page).first().click();
        await expect(letters(page).last()).toBeInViewport();
        expect.soft(await wrongIn(friends(page)), `${locale}: a talk`).toEqual([]);
      }
    });
  }
});
