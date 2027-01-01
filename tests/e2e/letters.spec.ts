import { randomBytes, randomUUID } from "node:crypto";

import { expect, type Browser, type Locator, type Page } from "@playwright/test";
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
import { test } from "./strong-computer";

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

/** Two accounts at one table of a real game: then a first letter may go from one to the other. */
function sitTogether(host: Account, guest: Account): Promise<void> {
  const sockets: WebSocket[] = [];
  const sit = ({ token }: Account, hear: (event: { readonly type: string; readonly room?: { readonly id: string; readonly seatsFilled: number; readonly seatsTotal: number } }, say: (message: object) => void) => void, failed: (why: Error) => void): void => {
    const socket = new WebSocket(`ws://127.0.0.1:${serverPort}/ws`);
    sockets.push(socket);
    const say = (message: object): void => socket.send(JSON.stringify(message));
    socket.onopen = () => say({ type: "HELLO", protocolVersion: "1", clientBuild: "e2e", clientId: randomUUID(), authToken: token });
    socket.onerror = () => failed(new Error("The game server cannot be reached."));
    socket.onmessage = ({ data }) => hear(JSON.parse(String(data)) as Parameters<typeof hear>[0], say);
  };
  return new Promise<void>((resolve, reject) => {
    let isFull = false;
    sit(host, ({ type, room }, say) => {
      if (type === "WELCOME") say({ type: "CREATE_ROOM", numberOfRounds: 1 });
      if (type === "ROOM_CREATED") sit(guest, (event, tell) => void (event.type === "WELCOME" && tell({ type: "JOIN_ROOM", roomId: room!.id })), reject);
      if (room?.seatsFilled === 2) say({ type: "FILL_SEATS_WITH_BOTS" });
      if (!isFull && room?.seatsFilled === room?.seatsTotal && room !== undefined) {
        isFull = true;
        say({ type: "START_GAME" });
      }
      if (type === "STATE_SNAPSHOT") resolve();
      if (type === "ERROR") reject(new Error(type));
    }, reject);
  })
    .then(() => expect.poll(async () => (await asked<{ met: readonly social.Person[] }>(host.token, "/letters/met")).met.map(({ u }) => u)).toEqual([guest.key]))
    .finally(() => sockets.forEach((socket) => socket.close()));
}

async function twoStrangers(): Promise<readonly [Account, Account]> {
  const [anna, ben] = await Promise.all([account("anna"), account("ben")]);
  await sitTogether(anna, ben);
  return [anna, ben];
}

const write = ({ token }: Account, to: Account, text: string) => asked(token, "/letters/send", { to: to.key, pressId: randomUUID(), text });

interface Visitor {
  readonly token: string;
  readonly size?: { readonly width: number; readonly height: number };
  readonly motion?: "reduce" | "no-preference";
}

/** A browser of their own; an error on its page fails the test. `before`: what is set up before the page is opened. */
async function visit(browser: Browser, { token, size = COMPUTER, motion = "reduce" }: Visitor, before?: (page: Page) => Promise<unknown>): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: motion });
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
const foot = (page: Page) => talk(page).locator(".ltFoot");
/** One letter goes after another: pressed while the one before is on its way, it stays in the field. */
async function send(page: Page, text: string): Promise<void> {
  await expect(talk(page).locator(".mpChatSend")).toHaveAttribute("aria-busy", "false");
  await field(page).fill(text);
  await field(page).press("Enter");
}
const requests = (page: Page) => friends(page).getByRole("region", { name: "Requests" });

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

test("a stranger of today's table writes one letter, and can write the next one only after the yes", async ({ browser }) => {
  const [anna, ben] = await twoStrangers();
  const annas = await visit(browser, { token: anna.token });
  const bens = await visit(browser, { token: ben.token, size: PHONE });
  await Promise.all([openLetters(annas), openFriends(bens)]);
  await friends(annas).getByRole("region", { name: "At your table today" }).getByRole("button", { name: `Write to ${ben.name}` }).click();
  await field(annas).fill("Good game! Once more?");
  await field(annas).press("Enter");
  await expect(foot(annas)).toHaveText(`${ben.name} has not accepted yet`);
  await expect(field(annas)).toHaveCount(0);

  await expect(friends(bens).getByRole("tablist")).toHaveAccessibleName(/Letters, 1 new/u);
  await tab(bens, "en").click();
  await requests(bens).locator(".ltThread").click();
  await expect(letters(bens)).toContainText("Good game! Once more?");
  await expect(foot(bens)).toHaveText(`${anna.name} wants to write to you`);
  await expect(field(bens), "nothing can be written before the yes").toHaveCount(0);
  await expect(foot(annas), "its author does not hear that it was read").toHaveText(`${ben.name} has not accepted yet`);

  await talk(bens).getByRole("button", { name: /^Accept/u }).click();
  await field(bens).fill("With pleasure");
  await field(bens).press("Enter");
  await expect(letters(annas)).toHaveCount(2);
  await field(annas).fill("At eight?");
  await field(annas).press("Enter");
  await expect(letters(bens)).toHaveCount(3);
});

test("what is begun on a player's card goes on in the tab and back, and the letter from the card waits for a yes like any other", async ({ browser }) => {
  const [anna, ben] = await twoStrangers();
  const annas = await visit(browser, { token: anna.token });
  const bens = await visit(browser, { token: ben.token });
  await Promise.all([openLetters(annas), openLetters(bens)]);
  const card = annas.locator(".playerCardDialog");
  const line = card.getByRole("textbox", { name: `Write to ${ben.name}` });
  const openCard = () => friends(annas).getByRole("button", { name: `Profile of ${ben.name}` }).first().click();
  await openCard();
  await card.getByRole("button", { name: "Message", exact: true }).click();
  await expect(line).toBeFocused();
  await annas.keyboard.type("Good game!");
  await annas.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  await friends(annas).getByRole("button", { name: `Write to ${ben.name}` }).click();
  await expect(field(annas)).toHaveValue("Good game!");
  await field(annas).fill("Good game! Once more?");
  await openCard();
  await expect(line).toHaveValue("Good game! Once more?");
  await line.press("Enter");
  await expect(card.locator(".cardLetter")).toHaveText(`${ben.name} has not accepted yet`);

  await requests(bens).locator(".ltThread").click();
  await expect(letters(bens)).toContainText("Good game! Once more?");
  await talk(bens).getByRole("button", { name: /^Accept/u }).click();
  await expect(line, "the yes opens the line on the card that is still there").toBeVisible();
  await line.fill("At eight?");
  await line.press("Enter");
  await expect(letters(bens)).toHaveCount(2);
  await expect(line).toHaveAttribute("placeholder", "You: At eight?");
});

test("a yes on one page and a no on another at the same moment: both show the same, and so does the other player's", async ({ browser }) => {
  const [anna, ben] = await twoStrangers();
  await write(anna, ben, "Hello");
  const annas = await visit(browser, { token: anna.token });
  const both = await Promise.all([visit(browser, { token: ben.token }), visit(browser, { token: ben.token })]);
  await Promise.all([annas, ...both].map((page) => openLetters(page)));
  for (const page of both) {
    await expect(talk(page), "a request is not opened by itself").toHaveCount(0);
    await requests(page).locator(".ltThread").click();
    await expect(foot(page)).toBeVisible();
  }
  // Found before either is pressed: the page that hears of the other's answer first takes its own signs away.
  const signs = await Promise.all([/^Accept/u, /^Decline/u].map((name, nth) => talk(both[nth]!).getByRole("button", { name }).elementHandle()));
  await Promise.all(signs.map((sign) => sign!.evaluate((button) => (button as HTMLElement).click())));
  for (const page of both) await expect(requests(page)).toHaveCount(0);
  const isOpen = (await asked<Letters>(ben.token, "/letters")).threads.length === 1;
  for (const page of both) {
    await expect(talks(page)).toHaveCount(isOpen ? 1 : 0);
    await expect(field(page)).toHaveCount(isOpen ? 1 : 0);
  }
  await expect(field(annas)).toHaveCount(isOpen ? 1 : 0);
  await expect(foot(annas)).toHaveCount(isOpen ? 0 : 1);
});

test("who is declined, reported and blocked reads nothing of it, and who chose that nobody may write gets no letters", async ({ browser }) => {
  const [anna, ben] = await twoStrangers();
  await write(anna, ben, "Hello");
  const annas = await visit(browser, { token: anna.token });
  const bens = await visit(browser, { token: ben.token });
  await Promise.all([openLetters(annas), openLetters(bens)]);
  await requests(bens).locator(".ltThread").click();
  const choose = async (word: string): Promise<void> => {
    await talk(bens).getByRole("button", { name: `${anna.name}: more` }).click();
    await bens.getByRole("menuitem", { name: word, exact: true }).click();
  };
  await choose("Report");
  const report = bens.getByRole("dialog", { name: `Report ${anna.name}?` });
  await expect(report.getByRole("textbox")).toBeFocused();
  await bens.keyboard.type("Rude words");
  await bens.keyboard.press("Enter");
  await bens.getByRole("dialog", { name: "Report sent." }).getByRole("button", { name: "Close" }).click();
  await choose("Block");
  await bens.getByRole("dialog", { name: `Block ${anna.name}?` }).getByRole("button", { name: "Block" }).click();
  await expect(talk(bens)).toHaveCount(0);
  await expect(requests(bens)).toHaveCount(0);
  await expect(foot(annas)).toHaveText(`${ben.name} has not accepted yet`);
  await annas.reload();
  await openLetters(annas);
  await expect(foot(annas)).toHaveText(`${ben.name} has not accepted yet`);

  const choice = friends(bens).getByRole("radiogroup", { name: "Who may write to me" });
  await expect(choice.getByRole("radio", { name: "Everybody" })).toBeChecked();
  await choice.getByText("Nobody").click();
  await expect.poll(async () => (await asked<Letters>(ben.token, "/letters")).from).toBe("none");
  await bens.reload();
  await openLetters(bens);
  await expect(choice.getByRole("radio", { name: "Nobody" })).toBeChecked();
});

/** From now on, also after the page is loaded anew, each thing of this class that comes onto the page is written down, for it may be gone before a test looks. */
async function noteAll(page: Page, name: string): Promise<() => Promise<readonly string[]>> {
  await page.addInitScript((className) => {
    const come: string[] = [];
    Object.assign(window, { [`all-${className}`]: come });
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) if (node instanceof HTMLElement) for (const one of [node, ...node.querySelectorAll<HTMLElement>("*")]) if (one.classList.contains(className)) come.push(one.textContent!);
    }).observe(document, { childList: true, subtree: true });
  }, name);
  return () => page.evaluate((className) => (window as unknown as Record<string, readonly string[]>)[`all-${className}`]!, name);
}

test("a letter is told wherever the player is, but not in its own talk; what came while they were away is told by the dot", async ({ browser }) => {
  const [anna, ben] = await twoFriends();
  const TOLD = `${anna.name} sent you a letter`;
  let told = async (): Promise<readonly string[]> => [];
  const page = await visit(browser, { token: ben.token }, async (opened) => void (told = await noteAll(opened, "notice")));
  const button = friendsOf(page);
  await expect(button).toHaveAccessibleName(/^Friends and letters/u);
  // The page hears of a letter once its line is open: Anna is then known to be away, and the button has said so.
  await expect(async () => {
    await write(anna, ben, "Nobody else reads this");
    await expect.poll(told, { timeout: 3_000 }).not.toEqual([]);
  }).toPass();
  expect(new Set(await told())).toEqual(new Set([TOLD]));
  await expect(button).toHaveAttribute("data-dot", "true");
  await expect(button).toHaveAccessibleName(/^Friends and letters, \d+ new letters?/u);

  await openFriends(page);
  const before = (await told()).length;
  await write(anna, ben, "While the friends are open");
  await expect.poll(async () => (await told()).length).toBe(before + 1);

  await tab(page, "en").click();
  await expect(letters(page).last()).toContainText("While the friends are open");
  await write(anna, ben, "In the talk");
  await expect(letters(page).last()).toContainText("In the talk");
  await friends(page).getByRole("button", { name: "Close" }).click();
  await expect(button).not.toHaveAttribute("data-dot", /./u);
  expect(await told(), "what is read in its talk is told nowhere else").toHaveLength(before + 1);

  await page.close();
  await write(anna, ben, "While you were away");
  const back = await visit(browser, { token: ben.token }, async (opened) => void (told = await noteAll(opened, "notice")));
  await expect(friendsOf(back)).toHaveAttribute("data-dot", "true");
  await expect(friendsOf(back)).toHaveAccessibleName("Friends and letters, 1 new letter");
  expect(await told()).toEqual([]);
});

for (const [how, motion] of [["the sheet of the first letter to somebody flies off, and the second one slides in among the letters", "no-preference"], ["with less motion no sheet flies and nothing slides", "reduce"]] as const)
  test(how, async ({ browser }) => {
    const moves = motion === "no-preference";
    const [anna, ben] = await twoFriends();
    let flown = async (): Promise<readonly string[]> => [];
    const page = await visit(browser, { token: anna.token, motion }, async (opened) => void (flown = await noteAll(opened, "sentLetter")));
    await openFriends(page);
    await friends(page).getByRole("button", { name: `Write to ${ben.name}`, exact: true }).click();
    await expect(talk(page).locator(".decor, .emptyPlace, .talkFeed").first()).toBeVisible();
    for (const [text, sheets] of [["Shall we play at eight?", 1], ["Or at nine?", 1]] as const) {
      await send(page, text);
      await expect(letters(page).last()).toContainText(text);
      await expect.poll(async () => (await flown()).length).toBe(moves ? sheets : 0);
      expect(await letters(page).last().evaluate((row) => getComputedStyle(row).animationName)).toBe("chatLineIn");
      expect(await letters(page).last().evaluate((row) => parseFloat(getComputedStyle(row).animationDuration) > 0.05)).toBe(moves);
    }
    await expect(page.locator(".sentLetter")).toHaveCount(0);
  });

for (const size of [COMPUTER, PHONE])
  test(`the sheet of the first letter flies off from a player's card as well, over the card, once (${size.width} px)`, async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    let flown = async (): Promise<readonly string[]> => [];
    const page = await visit(browser, { token: anna.token, motion: "no-preference", size }, async (opened) => void (flown = await noteAll(opened, "sentLetter")));
    await openFriends(page);
    await friends(page).getByRole("button", { name: `Profile of ${ben.name}` }).first().click();
    const card = page.locator(".playerCardDialog");
    await card.getByRole("button", { name: "Message", exact: true }).click();
    const line = card.getByRole("textbox", { name: `Write to ${ben.name}` });
    await line.fill("Shall we play at eight?");
    await line.press("Enter");
    const sheet = page.locator(".sentLetter");
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((flying) => Number(getComputedStyle(flying).zIndex) > Number(getComputedStyle(document.querySelector(".modalBackdrop:has(.playerCardDialog)")!).zIndex)), "over the card").toBe(true);
    await expect(sheet).toHaveCount(0);
    await expect(line).toHaveAttribute("placeholder", "You: Shall we play at eight?");
    await line.fill("Or at nine?");
    await line.press("Enter");
    await expect(line).toHaveAttribute("placeholder", "You: Or at nine?");
    expect(await flown()).toHaveLength(1);
  });

test("while it is written sign by sign a letter stands where it will stand, each sign on the line of its word", async ({ browser }) => {
  const [anna, ben] = await twoFriends();
  const page = await visit(browser, { token: anna.token, motion: "no-preference", size: PHONE });
  await openFriends(page);
  await friends(page).getByRole("button", { name: `Write to ${ben.name}`, exact: true }).click();
  await expect(talk(page).locator(".talkFeed")).toBeVisible();
  /** How high the words and the signs over them are, in lines, and how far the talk can be scrolled. */
  const now = () =>
    letters(page).last().evaluate((row) => {
      const lines = (part: Element | null) => part && new Set([...part.getClientRects()].map(({ top }) => Math.round(top))).size;
      const signs = [...row.querySelectorAll<HTMLElement>(".liveTextLetters i")].map((sign) => sign.offsetTop - parseFloat(getComputedStyle(sign).top || "0"));
      const feed = row.closest(".talkFeed")!;
      return { words: lines(row.querySelector(".liveTextWords")), signs: new Set(signs.map((top) => Math.round(top / 11))).size, further: feed.scrollHeight - feed.clientHeight };
    });
  for (const [text, lines] of [["Shall we play at eight?", 1], ["Good evening! Shall we play at eight, or is nine better for you? Yes?", 3]] as const) {
    await send(page, text);
    await expect(letters(page).last().locator(".liveTextLetters")).toHaveText(text);
    expect(await now(), text).toEqual({ words: lines, signs: lines, further: 0 });
  }
});

test.describe("with letters the test has written", () => {
  const WIDE = "Wwwwwwwwwwwwwwwwwwww";
  const WHO = [WIDE, "Another_Long_Name_20", "Ben"];
  const ASKS = "Mmmmmmmmmmmmmmmmmmmm";
  const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-02" });
  const LISTS: FriendLists = { friends: WHO.map(person), asked: [], asking: [], blocked: [], code: "K7QM2X" };
  const HOUR = 3_600_000;
  const letter = (seq: number): social.Letter => ({ seq, at: Date.now() - (200 - seq) * HOUR, mine: seq % 3 === 0, text: seq % 4 === 0 ? "A longer letter, with more words in it than there is room for in one line of a narrow telephone." : `Letter ${seq}` });
  const threadOf = (name: string, last: number, unread = 0, state: social.ThreadRow["state"] = "open"): social.ThreadRow => {
    const { seq: _seq, ...words } = letter(last);
    return { id: `talk-${name}`, with: person(name), state, last: words, unread, readSeq: last };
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
      "/letters": { threads: [threadOf("Ben", 120), threadOf(WIDE, 119, 12), threadOf("Another_Long_Name_20", 60)], requests: [threadOf(ASKS, 1, 1, "asks")], from: "all" } satisfies Letters,
      "/letters/met": { met: [person("Mwwwwwwwwwwwwwwwwwww"), person("Dora")] }
    };
    await page.route(onServer(/./u), (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname.startsWith("/letters/with/")) {
        if (pathname.endsWith(keyOf(ASKS))) return route.fulfill({ headers: CORS, json: { thread: threadOf(ASKS, 1, 1, "asks"), letters: [letter(1)], may: "open" } satisfies Talk });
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
      for (const part of seen("button, input, h3, time, .ltWhen > b, .talkWords, .ltWho label, .ltFoot > p")) {
        const { left, right } = part.getBoundingClientRect();
        if (left < room.left - 0.5 || right > room.right + 0.5) wrong.push(`out of the window: ${name(part)}`);
      }
      for (const part of seen(".uiTab, h3, .friendsCount, .ltWho label, .ltFoot > p")) if (part.scrollWidth > part.clientWidth + 1) wrong.push(`cut off: ${name(part)}`);
      for (const part of seen(".personWords > b")) if (part.getBoundingClientRect().width < Math.min(64, part.scrollWidth)) wrong.push(`no room for a name: ${name(part)}`);
      for (const group of seen(".friendsHead, .personRow, .ltHead, .ltFoot, .ltWho")) {
        const parts = [...group.querySelectorAll<HTMLElement>(".uiTab, button:not(.openPlayer), .personWords, .ltWhen, .ltFoot > p, h3, label")].filter((part) => part.getClientRects().length > 0 && part !== group);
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
        const rulesButton = friends(page).locator(".friendsHead").getByRole("button", { name: friendTexts(locale)("rules") });
        await expect(rulesButton).toBeVisible();
        await expect(friends(page).locator(".writeSign").first()).toBeVisible();
        expect.soft(await wrongIn(friends(page)), `${locale}: friends`).toEqual([]);
        await rulesButton.click();
        const rules = page.locator(".rulesDialog");
        await expect(rules).toBeVisible();
        expect.soft(await rules.evaluate((window) => {
          const title = document.createRange();
          title.selectNodeContents(window.querySelector("h2")!);
          const close = window.querySelector(".settingsCloseButton")!.getBoundingClientRect();
          return [...title.getClientRects()].some(({ right, top, bottom }) => right > close.left && top < close.bottom && bottom > close.top);
        }), `${locale}: the name of the rules lies under their way out`).toBe(false);
        await rules.locator(".settingsCloseButton").click();
        await expect(rules).toHaveCount(0);
        await tab(page, locale).click();
        await expect(friends(page).locator(".ltMet li")).toHaveCount(2);
        expect.soft(await wrongIn(friends(page)), `${locale}: letters`).toEqual([]);
        await talks(page).first().click();
        await expect(foot(page)).toBeVisible();
        expect.soft(await wrongIn(friends(page)), `${locale}: a request`).toEqual([]);
        if (size === NARROW) await friends(page).locator(".ltBack").click();
        await talks(page).nth(1).click();
        await expect(letters(page).last()).toBeInViewport();
        expect.soft(await wrongIn(friends(page)), `${locale}: a talk`).toEqual([]);
      }
    });
  }
});
