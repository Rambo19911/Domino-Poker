import { CRYSTAL_BONUSES, TEAM_CONFIG, type KeptChat, type PublicKey, type social } from "@domino-poker/shared";
import { expect, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { DEFAULT_GLASS_SETTINGS, GLASS_CHANGE_EVENT, GLASS_SETTINGS_KEY, glassCss } from "../../apps/web/lib/glass/settings";
import { getAppStrings, type Locale } from "../../apps/web/lib/i18n";
import { shopTexts } from "../../apps/web/lib/store/texts";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import { THEME_IDS } from "../../apps/web/lib/theme";
import { asLeader, asMember, HOUR, person, wants } from "../../apps/web/test/teams/answers";
import { LAPTOP, PHONE, playServer, wear } from "./decor-parts";
import { overlapsOf } from "./lobby-parts";
import { serverPort } from "./ports";
import { readings, type Reading } from "./readable";
import { test } from "./strong-computer";

// The chat of a team in the hall: 200 lines on every screen, what stands beside what in a line, and that it is read in
// every look. The server is played by the test; three members who write to each other on the real one are in teams.spec.ts.

type Line = social.TeamLine;
const FULL_HD = { width: 1920, height: 1080 };
const SMALL_PHONE = { width: 360, height: 640 };
const SIZES = [LAPTOP, FULL_HD, { width: 1280, height: 640 }, { width: 900, height: 650 }, PHONE, SMALL_PHONE];
const nameOf = ({ width, height }: { readonly width: number; readonly height: number }): string => `${width}x${height}`;

const layer = (page: Page): Locator => page.locator(".teamsLayer");
const row = (page: Page, seq: number): Locator => page.locator(`.tmChat [data-seq="${seq}"]`);
const field = (page: Page): Locator => page.locator(".tmChat .mpChatInput");

/** The account of `playServer`. */
const MARTA = "0123456789abcdef0123456789abcdef" as PublicKey;
const WIDEST = "W".repeat(20);
const LONGEST_REASON = `${"Der Raum mit einer Million um 21:00, und danach der Wochenpokal ".repeat(2).slice(0, TEAM_CONFIG.reasonLength - 1)}!`;
const wide = (name: string) => ({ u: person(name).u, name: `${name}${WIDEST.slice(name.length)}` });
const [BEN, CID, EVE] = [wide("Ben"), wide("Cid"), { u: null, name: WIDEST }];
const minutesAgo = (minutes: number): number => Date.now() - minutes * 60_000;
const says = (seq: number, text = `Line ${seq}`, name = "Ann", at = minutesAgo(1)): Line => ({ seq, at, kind: "text", author: person(name), text });
const LONG_WORDS = "A longer line that takes two rows or more in a column as narrow as this one, and in a wide one too.";

const asks = (seq: number, nth: number, player: { readonly u: PublicKey | null; readonly name: string }, reason: string, amount = 1_999_999_999): Line => ({ seq, at: minutesAgo(1), kind: "request", player, requestId: `request-${nth}`, amount, reason });
/** Everything a chat can hold: words short, long and without a space, all that can happen, and requests in every state. */
function everything(): Omit<KeptChat, "teamId"> {
  const event = (seq: number, kind: string, more: object = {}): Line => ({ seq, at: minutesAgo(60), kind, player: BEN, ...more }) as Line;
  const lines = [
    event(1, "created"), event(2, "joined"), event(3, "left", { player: EVE }), event(4, "removed"),
    event(5, "leader", { by: CID }), event(6, "leader", { by: null }), event(7, "granted", { by: CID, amount: 2_000_000_000 }), event(8, "granted", { by: null, amount: 2_000_000_000 }),
    event(9, "gaveEach", { by: CID, amount: 200_000_000 }), event(10, "declined", { requestId: "request-1", amount: 2_000_000_000 }), event(11, "deposit", { amount: 2_000_000_000 }), event(12, "invested", { amount: 2_000_000_000 }),
    event(13, "level", { level: 20 }), event(14, "disband", { closesAt: Date.now() + 72 * HOUR }), event(15, "kept", { saved: true }), event(16, "kept", { saved: false }), event(17, "renamed"), event(18, "of a later release"),
    says(19, "W".repeat(TEAM_CONFIG.messageLength)), says(20, "👍"), { ...says(21, LONG_WORDS), author: null } as Line, { ...says(22, LONG_WORDS), author: { ...person("Marta"), u: MARTA } } as Line,
    asks(23, 1, BEN, LONGEST_REASON), asks(24, 2, CID, "The cup"), asks(25, 3, BEN, "W".repeat(TEAM_CONFIG.reasonLength)), asks(26, 4, EVE, "The cup"), asks(27, 5, { u: MARTA, name: "Marta" }, "The cup"),
    asks(28, 6, BEN, LONGEST_REASON), asks(29, 7, CID, "The cup", 100)
  ];
  const ended = (nth: number, state: "approved" | "declined" | "cancelled" | "expired", more: object = {}) => ({ requestId: `request-${nth}`, state, granted: null, answer: null, ...more });
  const requests = [ended(1, "approved", { granted: 1_888_888_888 }), ended(2, "approved", { granted: 1_999_999_999 }), ended(3, "cancelled"), ended(4, "expired"), ended(5, "declined", { answer: LONGEST_REASON }), { ...ended(6, "declined"), state: "open" as const }, { ...ended(7, "declined"), state: "open" as const }];
  return { lines, requests, readSeq: 27 };
}
/** What the crystal has opened: something Marta wears, something she does not, and something that is not worn. */
const opened = (from: number, levels = [22, 24, 30]): readonly Line[] => levels.map((level, nth) => ({ seq: from + nth, at: minutesAgo(1), kind: "level", level }));
/** Marta leads, and two wait for her answer: for one of them the bank has too few. */
const leads = () =>
  asLeader({
    bank: 500,
    applicants: [],
    members: asLeader().members.map((mate) => (mate.isLeader ? { ...mate, player: { ...person("Marta"), u: MARTA } } : mate)),
    requests: [{ ...wants("Ben", 1_999_999_999), requestId: "request-6" }, { ...wants("Cid", 100), requestId: "request-7" }]
  });
const isIn = () => asMember({ members: asMember().members.map((mate) => (mate.player.name === "Ben" ? { ...mate, player: { ...person("Marta"), u: MARTA } } : mate)) });

interface Played {
  /** What the social line tells. */
  readonly tell: (message: object) => void;
  readonly come: (...lines: readonly Line[]) => void;
  /** What was posted, by the last part of its address. */
  readonly posted: (path: string) => readonly { readonly [name: string]: unknown }[];
}

/** The chat opened by its address, with a server and a social line played by the test. */
async function openChat(page: Page, size: { readonly width: number; readonly height: number }, mine: { readonly teamId: string }, chat: Omit<KeptChat, "teamId">, language: Locale = "en"): Promise<Played> {
  await playServer(page, { size, language }, () => [], { "/teams/mine": mine, "/teams/chat": { teamId: mine.teamId, ...chat }, "/teams/chat/read": { readSeq: 1 }, "/store/owned": { owned: CRYSTAL_BONUSES.map(({ id }) => id) }, "/store/loadout": { loadout: { plate: "reward.plate.crystal" }, public: {}, saved: true }, "/teams/chat/translate": { translatedText: "Tulkojums, kas ir garāks par vienu rindu šajā kolonnā, un tāpēc aizņem divas." }, "/switches": { off: [] } });
  let line: WebSocketRoute | undefined;
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws/social",
    (socket) => {
      line = socket;
      const send = (frame: object): void => socket.send(JSON.stringify(frame));
      socket.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { readonly type: string; readonly clientTime?: number };
        if (type === "PING") return send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "s", playerId: "p", displayId: "Marta", reconnectToken: "none", serverNow: Date.now() });
        send({ type: "SOCIAL_STATE", now: Date.now(), online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } });
      });
    }
  );
  const posts: { readonly path: string; readonly body: { readonly [name: string]: unknown } }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/teams/")) posts.push({ path: request.url().split("/teams/")[1]!, body: request.postDataJSON() as { readonly [name: string]: unknown } });
  });
  await page.goto("/#teams");
  // The development server's own sign lies over the button of the small pictures on a phone.
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await expect(field(page)).toBeVisible();
  if (chat.lines.length > 0) await expect(page.locator(".tmChat [data-seq]").first()).toBeAttached();
  await expect.poll(() => line).toBeDefined();
  // It grows out of the lobby, and is not where it will be before that.
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline }) => timeline === document.timeline).map(({ finished }) => finished)));
  const tell = (message: object): void => line!.send(JSON.stringify(message));
  return { tell, come: (...lines) => lines.forEach((one) => tell({ type: "SOCIAL_TEAM_LINE", line: one, notice: false })), posted: (path) => posts.filter((one) => one.path === path).map(({ body }) => body) };
}

/** The lines that are wholly in view, with where each of them stands. */
const look = (page: Page) =>
  page.evaluate(() => {
    const feed = document.querySelector(".tmChat .talkFeed")!;
    const box = feed.getBoundingClientRect();
    const tops = Object.fromEntries(
      [...feed.querySelectorAll<HTMLElement>("[data-seq]")].flatMap((line) => {
        const { top, bottom } = line.getBoundingClientRect();
        return top >= box.top && bottom <= box.bottom ? [[line.dataset.seq!, Math.round(top)]] : [];
      })
    );
    const seen = Object.keys(tops).map(Number);
    return { tops, first: seen[0]!, last: seen.at(-1)!, left: feed.scrollHeight - feed.clientHeight - feed.scrollTop, below: document.querySelector(".talkBelow")?.textContent ?? null };
  });

/** The reader turns the wheel, and the feed has come to rest. */
async function scroll(page: Page, by: number): Promise<void> {
  await page.locator(".tmChat .talkFeed").hover();
  await page.mouse.wheel(0, by);
  await page.evaluate(async () => {
    const feed = document.querySelector(".tmChat .talkFeed")!;
    for (let last = -1; last !== feed.scrollTop; await new Promise((done) => setTimeout(done, 150))) last = feed.scrollTop;
  });
}

const twoHundred = (): readonly Line[] => Array.from({ length: 200 }, (_, nth) => (nth === 159 ? asks(160, 7, CID, "The cup", 100) : says(nth + 1)));

test.describe("the chat of a team", () => {
  for (const size of [LAPTOP, FULL_HD, PHONE, SMALL_PHONE])
    test(`opens at the first of 200 lines that was not read, and no line moves whatever comes or is answered (${nameOf(size)})`, async ({ page }) => {
      const { come, tell, posted } = await openChat(page, size, isIn(), { lines: twoHundred() as Line[], requests: [{ requestId: "request-7", state: "open", granted: null, answer: null }], readSeq: 170 });
      const opened = await look(page);
      expect(opened.first).toBe(171);
      await expect(page.locator(".tmChat [data-news]")).toBeInViewport();
      expect(opened.below).toMatch(/^\d+ new$/u);
      await scroll(page, -200);
      await expect.poll(async () => (await look(page)).first).toBeLessThan(171);
      const before = await look(page);
      come(says(201), says(202, LONG_WORDS), says(203, LONG_WORDS));
      await expect(row(page, 203)).toBeAttached();
      // Its card is above what is seen, or among it, and says now how it ended.
      tell({ type: "SOCIAL_TEAM_REQUEST", requestId: "request-7", state: "approved", granted: 50, notice: false });
      await expect(row(page, 160).locator(".tmEnd")).toHaveText("Approved: 50");
      expect((await look(page)).tops).toEqual(before.tops);
      await page.locator(".talkBelow").click();
      await expect.poll(async () => (await look(page)).last).toBe(203);
      come(says(204));
      await expect.poll(async () => (await look(page)).last).toBe(204);
      expect((await look(page)).left).toBeLessThanOrEqual(1);
      await expect(page.locator(".talkBelow")).toHaveCount(0);
      await expect.poll(() => posted("chat/read").at(-1)?.seq).toBe(204);
    });

  for (const size of SIZES)
    for (const [who, mine] of [["leader", leads], ["member", isIn]] as const)
      test(`has a place for everything a line can hold at ${nameOf(size)}, for a ${who}`, async ({ page }) => {
        const { lines, ...rest } = everything();
        await openChat(page, size, mine(), { ...rest, lines: [...lines, ...opened(30)] }, "hu");
        await expect(page.locator(".tmChat [data-seq]"), "one is of a later release").toHaveCount(31);
        await expect(page.locator(".tmChat .talkOpenedDeed > button")).toHaveText([shopTexts("hu")("equipped"), shopTexts("hu")("equip")]);
        await expect(page.locator(".tmChat .tmSigns")).toHaveCount(who === "leader" ? 2 : 0);
        const parts = { "a face": ".tmChat .talkSaid > :first-child", "a name": ".tmChat .talkHead > b", "that they ask": ".tmChat .talkHead > span", "an hour": ".tmChat time", "what stands beside a line": ".tmChat .talkAnswer" };
        expect(await overlapsOf(page, { ...parts, "the words": ".tmChat .talkWords" })).toEqual([]);
        expect(await overlapsOf(page, { ...parts, "the sign that translates": ".tmChat .mpChatTranslateButton" })).toEqual([]);
        expect(await overlapsOf(page, { ...parts, "a picture": ".talkOpened > .tmBonusFilm", "a level": ".talkOpened > b", "what it has opened": ".talkOpened > p", "to put it on": ".talkOpenedDeed > button" })).toEqual([]);
        // Whatever is under it, a sign is what is pressed.
        for (const sign of await page.locator(".tmChat .talkSaid :is(.mpChatTranslateButton, .yesNo, .opensPlayer > .openPlayer)").all()) {
          await sign.scrollIntoViewIfNeeded();
          expect(await sign.evaluate((one) => ((box) => one.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))(one.getBoundingClientRect()))).toBe(true);
        }
        const outside = await page.locator(".tmChat").evaluate((whole) => {
          const { left, right } = whole.getBoundingClientRect();
          return [...whole.querySelectorAll(".talkLines *")].filter((one) => ((box) => box.width > 1 && (box.left < left || box.right > right))(one.getBoundingClientRect())).map((one) => `${one.tagName} ${one.className}`);
        });
        expect(outside, "nothing reaches out of its column").toEqual([]);
      });

  for (const size of [LAPTOP, PHONE])
    test(`writes a line of several rows sign by sign where it will stand, each sign on the row of its word (${nameOf(size)})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const { come } = await openChat(page, size, isIn(), { lines: twoHundred() as Line[], requests: [], readSeq: 200 });
      const text = `${LONG_WORDS} Yes?`;
      come(says(201, text));
      await expect(row(page, 201).locator(".liveTextLetters")).toHaveText(text);
      const now = await row(page, 201).evaluate((line) => {
        const rows = (tops: readonly number[]) => new Set(tops.map((top) => Math.round(top / 11))).size;
        const feed = line.closest(".talkFeed")!;
        return {
          words: new Set([...line.querySelector(".liveTextWords")!.getClientRects()].map(({ top }) => Math.round(top))).size,
          signs: rows([...line.querySelectorAll<HTMLElement>(".liveTextLetters i")].map((sign) => sign.offsetTop - parseFloat(getComputedStyle(sign).top || "0"))),
          left: Math.round(feed.scrollHeight - feed.clientHeight - feed.scrollTop)
        };
      });
      expect(now.words, "the line has several rows").toBeGreaterThan(1);
      expect(now).toEqual({ words: now.words, signs: now.words, left: 0 });
    });

  test("opens a translation under its line, wherever that is, and the line stays under the finger", async ({ page }) => {
    const { posted } = await openChat(page, PHONE, isIn(), { lines: twoHundred().slice(0, 60) as Line[], requests: [], readSeq: 60 });
    for (const seq of [54, 60]) {
      const [sign, words] = [row(page, seq).locator(".mpChatTranslateButton"), row(page, seq).locator(".mpChatTranslation")];
      const { y } = (await sign.boundingBox())!;
      await sign.click();
      await expect(words).toBeInViewport({ ratio: 1 });
      const moved = y - (await sign.boundingBox())!.y;
      if (seq === 54) expect(moved).toBe(0);
      else expect(moved).toBeLessThanOrEqual((await words.boundingBox())!.height + 5);
      await sign.click();
      await expect(words).toHaveCount(0);
    }
    expect(posted("chat/translate")).toEqual([54, 60].map((seq) => ({ teamId: isIn().teamId, seq, targetLanguage: getAppStrings("en").localeCode })));
  });

  test("has its field over a phone's keyboard, with the end of the talk, and what one has begun after the page was loaded again", async ({ page }) => {
    await openChat(page, PHONE, isIn(), { lines: twoHundred() as Line[], requests: [], readSeq: 200 });
    const foot = async (): Promise<number> => ((box) => Math.round(box!.y + box!.height))(await page.locator(".talkFoot").boundingBox());
    const without = await foot();
    await field(page).fill("half a mess");
    const keyboard = (height: number): Promise<void> =>
      page.evaluate((covers) => {
        const seen = window.visualViewport!;
        Object.defineProperty(seen, "height", { configurable: true, get: () => innerHeight - covers });
        seen.dispatchEvent(new Event("resize"));
      }, height);
    await keyboard(330);
    await expect.poll(foot).toBe(PHONE.height - 330 - 8);
    await expect.poll(async () => (await look(page)).last).toBe(200);
    await keyboard(0);
    await expect.poll(foot).toBe(without);
    await page.reload();
    await expect(field(page)).toHaveValue("half a mess");
  });

  test("goes on behind the other tabs of a phone: a dot on its tab says so, and the reader comes back to where they were", async ({ page }) => {
    const { tell } = await openChat(page, PHONE, isIn(), { lines: twoHundred() as Line[], requests: [], readSeq: 200 });
    const tab = page.getByRole("tab").first();
    const dot = (): Promise<string> => tab.evaluate((one) => getComputedStyle(one, "::after").content);
    await scroll(page, -900);
    const before = await look(page);
    await page.getByRole("tab").nth(1).click();
    await expect(page.locator(".tmChat")).toBeHidden();
    expect(await dot()).toBe("none");
    const word = await tab.evaluate((one) => ((range) => (range.selectNodeContents(one), range.getBoundingClientRect().x))(document.createRange()));
    tell({ type: "SOCIAL_TEAM_LINE", line: says(201), notice: false, unread: { team: 1, teamRequests: 0 } });
    await expect.poll(dot).toBe('""');
    expect(await tab.evaluate((one) => ((range) => (range.selectNodeContents(one), range.getBoundingClientRect().x))(document.createRange())), "the word stays").toBe(word);
    await tab.click();
    expect((await look(page)).tops).toEqual(before.tops);
    expect(await dot()).toBe("none");
  });

  test("is answered with the keyboard alone, which is then among the lines and not nowhere", async ({ page }) => {
    const { posted } = await openChat(page, LAPTOP, leads(), everything());
    await row(page, 29).locator('[data-is="yes"]').focus();
    await page.waitForTimeout(700);
    await page.route("**/teams/grant", (route) => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: { isNew: true } }));
    await page.keyboard.press("Enter");
    await expect(row(page, 29).locator(".tmEnd")).toHaveText(teamTexts("en")("requestApproved"));
    await expect(page.locator(".tmChat .talkFeed")).toBeFocused();
    expect(posted("grant")).toHaveLength(1);
  });

  for (const [who, mine, size, chat] of [
    ["the leader", leads, LAPTOP, everything],
    ["a member on a phone", isIn, PHONE, everything],
    ["who is the first there", isIn, LAPTOP, () => ({ lines: [], requests: [], readSeq: 0 })],
    ["a member whose crystal has opened something", isIn, LAPTOP, () => ({ lines: [...opened(1, [22, 24])], requests: [], readSeq: 2 })]
  ] as const)
    test(`is read in every look by ${who}, with Glass and without`, async ({ page }) => {
      test.setTimeout(150_000);
      await openChat(page, size, mine(), chat());
      if (chat === everything) await row(page, 28).locator(".mpChatTranslateButton").click();
      await expect(page.locator(".tmChat .mpChatTranslation")).toHaveCount(chat === everything ? 1 : 0);
      // Where the lines fade out nobody is to read them.
      await page.addStyleTag({ content: ".talkFeed { -webkit-mask-image: none !important; mask-image: none !important }" });
      for (const isGlassOn of [false, true]) {
        await setGlass(page, isGlassOn);
        for (const theme of THEME_IDS) {
          await wear(page, theme);
          let words: Reading[] = [];
          await expect.poll(async () => (words = await readings(page, page.locator(".tmChat, .tmChat *"))).length, theme).toBeGreaterThanOrEqual(chat === everything ? 20 : 1);
          expect.soft(words.filter(({ contrast }) => contrast < 4.5).map(({ words: line, contrast }) => `${line}: ${contrast.toFixed(2)}`), `${theme}, Glass ${isGlassOn ? "on" : "off"}`).toEqual([]);
        }
      }
    });
});

async function setGlass(page: Page, isOn: boolean): Promise<void> {
  const settings = { ...DEFAULT_GLASS_SETTINGS, enabled: isOn };
  await page.evaluate(
    ([css, key, saved, changed]) => {
      delete document.documentElement.dataset.glass;
      Object.assign(document.documentElement.dataset, css.attrs);
      for (const [name, value] of Object.entries(css.vars)) document.documentElement.style.setProperty(name, value);
      localStorage.setItem(key, saved);
      window.dispatchEvent(new CustomEvent(changed));
    },
    [glassCss(settings), GLASS_SETTINGS_KEY, JSON.stringify(settings), GLASS_CHANGE_EVENT] as const
  );
}
