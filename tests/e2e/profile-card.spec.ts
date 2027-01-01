import { createHash, randomUUID } from "node:crypto";

import { league, TEAM_PRICE, TROPHY_IDS, type FriendLists, type MayWrite, type social, type Talk } from "@domino-poker/shared";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { friendTexts } from "../../apps/web/lib/friends/texts";
import { letterTexts } from "../../apps/web/lib/letters/texts";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN } from "./cup-mocks";
import { serverOrigin, serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { openRoomTable, type RoomMoment } from "./room-table";

// Another player's card, opened by their picture wherever it is. At a table that the test
// serves: at each size and in two languages, what it does to the game (nothing) and the game
// to it. And on the real server, in browsers of several people: rooms of both games, their
// lists, a chat and the leaderboards. The cup's are in public-keys.spec.ts, which starts one.

/** A folder to also write pictures to. */
const shots = process.env.CARD_SHOTS_DIR;

interface Size {
  readonly width: number;
  readonly height: number;
}
const SIZES: readonly Size[] = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
];
const [, COMPUTER, PHONE] = SIZES as readonly [Size, Size, Size, Size];

async function shoot(page: Page, name: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.locator("[role=dialog]").evaluateAll((all) => Promise.all(all.flatMap((dialog) => dialog.getAnimations().map(({ finished }) => finished))));
  await page.locator("[role=dialog] img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode().catch(() => undefined))));
  await page.screenshot({ path: `${shots}/${name}-${page.viewportSize()!.width}.png` });
}

const windowOf = (page: Page): Locator => page.locator(".playerCardDialog, .playerNoteDialog");

test.describe("at a table", () => {
  const KEY = "0123456789abcdef0123456789abcdef";
  const WORN = { banner: "banner.highroller", frame: "frame.royal-velvet", plate: "plate.gold", title: "title.trump-hunter" };
  const JANIS = { username: "Janis", avatar: "avatar-02", loadout: WORN, trophies: ["trophy.cup-champion", "trophy.not-known-yet", "trophy.win-streak"], stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 }, level: 4 };
  /** An account, a guest and a bot, around the viewer. */
  const PEOPLE = [
    { publicKey: "f".repeat(32) as never, loadout: { frame: "frame.gold-casino" } },
    { publicKey: KEY as never, loadout: WORN },
    { avatar: undefined, loadout: undefined },
    { kind: "bot", isAI: true, avatar: undefined, loadout: undefined }
  ] as const;
  const THEIRS: RoomMoment = { done: 0, trick: [], first: 1, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 1 };
  const MINE: RoomMoment = { ...THEIRS, trick: [[6, 4], [6, 2], [6, 3]], turn: 0 };
  const WORDS = {
    en: { of: (name: string) => `Profile of ${name}`, guest: "Guest", bot: "Bot", failed: "This profile didn't load." },
    lv: { of: (name: string) => `Profils: ${name}`, guest: "Viesis", bot: "Bots", failed: "Šo profilu neizdevās ielādēt." }
  } as const;

  /** The server's answer for a card: held until let go, an error, or the card. */
  async function openTable(page: Page, size: Size, language: keyof typeof WORDS, moment: RoomMoment) {
    const server = { answer: "card" as "card" | "error" | "held", asked: 0, letGo: () => undefined as void };
    await page.setViewportSize(size);
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    const table = await openRoomTable(page, moment, [], {}, PEOPLE);
    await page.route(
      (url) => Number(url.port) === serverPort && url.pathname === `/profile/${KEY}`,
      async (route) => {
        server.asked += 1;
        if (server.answer === "held") await new Promise<void>((resolve) => (server.letGo = resolve));
        const failed = server.answer === "error";
        await route.fulfill({ status: failed ? 500 : 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: failed ? "{}" : JSON.stringify(JANIS) });
      }
    );
    return { table, server, person: (name: string) => page.getByRole("button", { name: WORDS[language].of(name), exact: true }) };
  }

  for (const size of SIZES) {
    for (const language of ["en", "lv"] as const) {
      test(`the windows of an account, a guest and a bot, ${size.width} px, ${language}`, async ({ page }) => {
        const words = WORDS[language];
        const { server, person } = await openTable(page, size, language, THEIRS);
        await shoot(page, `table-${language}`);

        // Known at once, before the server has answered; then the rest, with what this version does not know left out.
        server.answer = "held";
        await person("Janis").click();
        const card = windowOf(page);
        await expect(card.getByRole("heading", { name: "Janis" })).toBeVisible();
        await expect(card.locator(".windowClock")).toContainText(/Janis\s*\d+s/u);
        await shoot(page, `loading-${language}`);
        server.answer = "card";
        server.letGo();
        await expect(card).toContainText("41%");
        await expect(card.locator(".cardTrophy img")).toHaveCount(2);
        await shoot(page, `card-${language}`);
        const box = (await card.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
        await page.keyboard.press("Escape");
        await expect(card).toHaveCount(0);

        // Again within a minute: the server is not asked.
        await person("Janis").click();
        await expect(card).toContainText("41%");
        expect(server.asked).toBe(1);
        // The window listens to the keys from when it has the focus.
        await expect(card.locator(".playerCardClose")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(card).toHaveCount(0);

        for (const [name, what] of [["Aleks77", words.guest], ["AI 4", words.bot]] as const) {
          await person(name).click();
          await expect(card.getByText(what, { exact: true })).toBeVisible();
          expect(await card.evaluate((element) => (element as HTMLElement).offsetWidth)).toBe(220);
          await shoot(page, `${name === "AI 4" ? "bot" : "guest"}-${language}`);
          await page.keyboard.press("Escape");
          await expect(card).toHaveCount(0);
        }
      });
    }

    test(`an error is told in words and can be tried again, ${size.width} px`, async ({ page }) => {
      const { server, person } = await openTable(page, size, "en", THEIRS);
      server.answer = "error";
      await person("Janis").click();
      await expect(windowOf(page)).toContainText(WORDS.en.failed);
      await expect(windowOf(page).getByRole("heading", { name: "Janis" })).toBeVisible();
      await shoot(page, "error-en");
      server.answer = "card";
      await windowOf(page).getByRole("button", { name: "Try again" }).click();
      await expect(windowOf(page)).toContainText("41%");
    });

    test(`a picture that is a button is where it was, looks as it did, and is large enough for a finger, ${size.width} px`, async ({ page }) => {
      const { table, person } = await openTable(page, size, "en", THEIRS);
      const avatars = page.locator(".playerProfileWrap, .mpmProfileWrap").filter({ visible: true });
      await expect(avatars).toHaveCount(4);
      for (const name of ["Marta", "Janis", "Aleks77", "AI 4"]) {
        const box = (await person(name).boundingBox())!;
        expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(40);
        // No tile of the hand is under it.
        const covered = await page.locator(".humanTileButton, .mpmHandTile").evaluateAll((tiles, at) => tiles.filter((tile) => {
          const { left, right, top, bottom } = tile.getBoundingClientRect();
          return left < at.x + at.width && right > at.x && top < at.y + at.height && bottom > at.y;
        }).length, box);
        expect(covered, `${name}'s picture lies over a tile`).toBe(0);
      }
      // The same pixels with the buttons as without them, but for the seat whose clock runs.
      await page.mouse.move(0, 0);
      // The background moves by itself, and shows through.
      await page.addStyleTag({ content: "body * { visibility: hidden !important } :is(.playerProfileWrap, .mpmProfileWrap), :is(.playerProfileWrap, .mpmProfileWrap) * { visibility: visible !important }" });
      const pictures = async () => Promise.all([0, 1, 2, 3].map(async (at) => ((await avatars.nth(at).locator(".active").count()) > 0 ? "" : (await avatars.nth(at).screenshot({ animations: "disabled" })).toString("base64"))));
      const withoutButtons = await page.addStyleTag({ content: ".openPlayer { display: none !important }" });
      const hide = (isWithout: boolean) => withoutButtons.evaluate((style, on) => void ((style as HTMLStyleElement).disabled = !on), isWithout);
      // Both are taken anew until they are the same, for a picture may still be on its way, and once in dozens of times the
      // browser draws the same one lighter or darker by 2 of 255. What a button changes, it changes in each pair.
      await expect(async () => {
        await hide(false);
        const withButtons = await pictures();
        await hide(true);
        expect((await pictures()).map((picture, at) => picture === withButtons[at])).toEqual([true, true, true, true]);
      }).toPass({ timeout: 10_000 });
      expect(table.moves).toEqual([]);
    });

    test(`the game goes on under it: no tile is played by a picture, and the turn closes it, ${size.width} px`, async ({ page }) => {
      const { table, person } = await openTable(page, size, "en", THEIRS);
      await person("Janis").click();
      await expect(windowOf(page)).toBeVisible();
      table.show(MINE);
      await expect(windowOf(page)).toHaveCount(0);

      // In the player's own turn it stays, and the turn can still be played after it.
      await person("Janis").click();
      await expect(windowOf(page).locator(".windowClock")).toHaveAttribute("data-own", "true");
      await page.waitForTimeout(400);
      await expect(windowOf(page)).toBeVisible();
      await shoot(page, "own-turn-en");
      await page.keyboard.press("Escape");
      await expect(windowOf(page)).toHaveCount(0);
      expect(table.moves).toEqual([]);
      const tile = page.getByRole("button", { name: /6-5|5-6/u }).first();
      await tile.click();
      await expect.poll(() => table.moves.length).toBe(1);
      await expect(windowOf(page)).toHaveCount(0);

      // The end of the round closes it too.
      table.show({ ...THEIRS, done: 1, hand: THEIRS.hand.slice(1) });
      await person("Janis").click();
      await expect(windowOf(page)).toBeVisible();
      table.show({ done: 6, trick: [[6, 4], [6, 2], [6, 3], [6, 5]], hand: [] });
      await expect(windowOf(page)).toHaveCount(0);
    });
  }

  test("by the keyboard: Tab to a picture, Enter, Escape, and the focus is back on it, ringed", async ({ page }) => {
    const { person } = await openTable(page, COMPUTER, "en", THEIRS);
    for (let step = 0; step < 40 && !(await person("Janis").evaluate((button) => button === document.activeElement)); step += 1) await page.keyboard.press("Tab");
    await expect(person("Janis")).toBeFocused();
    expect(await person("Janis").evaluate((button) => getComputedStyle(button).outlineStyle)).toBe("solid");
    await shoot(page, "focus-en");
    await page.keyboard.press("Enter");
    // The window listens to the keys from when it has the focus.
    await expect(windowOf(page).getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(windowOf(page)).toHaveCount(0);
    await expect(person("Janis")).toBeFocused();
  });
});

test.describe("what a player can do about another one", () => {
  const [ME, LUNA] = ["f".repeat(32), "0123456789abcdef0123456789abcdef"];
  /** As long as a name can be. */
  const NAME = "Wolfgang_Mammutbaum1";
  const CARD = { username: NAME, avatar: "avatar-03", loadout: { plate: "plate.gold" }, trophies: ["trophy.cup-champion", "trophy.win-streak"], stats: { wins: 341, winRate: 0.594, games: 574, classicWins: 41 } };
  const IN_LEAGUE = {
    league: { level: 10, bestLevel: 10 },
    rating: { now: 1184, weeks: [["20261116", 1102], ["20261123", 1131], ["20261130", 1124], ["20261214", 1168], ["20261221", 1184]].map(([week, rating]) => ({ week, rating })) }
  };
  /** As wide as the name of a team and its tag can be. */
  const TEAM = { name: "WWWWWWWWW WWWWWWWWWW", tag: "WWWW", crest: "1-11-1-1-2-1-v1" };
  const NOBODY: FriendLists = { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" };
  const person = { u: LUNA as never, name: NAME, avatar: "avatar-03" };
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
  const listed = (username: string, publicKey: string, rank: number) => ({ rank, publicKey, username, avatar: "avatar-03", wins: 40, losses: 10, gamesPlayed: 50, winRate: 0.8, language: "en" });
  const answersIn = (language: string): Record<string, unknown> => ({
    "/auth/me": { user: { id: "x", publicKey: ME, username: "Marta", avatar: "avatar-05" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language },
    "/profile/me": { publicStats: true, showcase: null, earned: [] },
    [`/profile/${LUNA}`]: CARD,
    [`/league/player/${LUNA}`]: IN_LEAGUE,
    "/auth/leaderboard": { entries: [listed(NAME, LUNA, 1), listed("Marta", ME, 2)], me: { status: "ranked", entry: listed("Marta", ME, 2) }, minGames: 10 }
  });

  /** The server's side of friends: the lists, held until let go, and what an ask does to them. */
  async function friendsOnServer(page: Page, lists: FriendLists, isHeld = false) {
    const server = { lists, asked: 0, letGo: () => undefined as void };
    let held = isHeld ? new Promise<void>((resolve) => (server.letGo = resolve)) : undefined;
    await page.route(
      (url) => Number(url.port) === serverPort && url.pathname.startsWith("/friends"),
      async (route) => {
        const json = { headers: { ...CORS, "content-type": "application/json" } };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        if (new URL(route.request().url()).pathname === "/friends/ask") {
          server.asked += 1;
          server.lists = { ...NOBODY, asked: [person] };
          return route.fulfill({ ...json, body: JSON.stringify({ answer: "asked" }) });
        }
        await held;
        held = undefined;
        return route.fulfill({ ...json, body: JSON.stringify(server.lists) });
      }
    );
    return server;
  }
  const signIn = (page: Page) => page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "card-e2e-token"));
  const foot = (page: Page): Locator => windowOf(page).locator(".cardActions");
  const placesOf = (page: Page) =>
    windowOf(page).evaluate((card) => [card, ...card.querySelectorAll(".cardStats, .playerActions .uiButton, .cardActions")].map((part) => { const { y, height } = part.getBoundingClientRect(); return [Math.round(y), Math.round(height)]; }));

  const AT_TABLE: RoomMoment = { done: 0, trick: [], first: 1, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 1 };
  const SEATED = [{ publicKey: ME as never }, { publicKey: LUNA as never }, { avatar: undefined, loadout: undefined }, { kind: "bot", isAI: true, avatar: undefined, loadout: undefined }] as const;

  test("in the low window of a small computer all of it is still in sight, with every trophy there is", async ({ page }) => {
    // What the browser's own bars leave of 1366x768.
    await page.setViewportSize({ width: 1366, height: 650 });
    await signIn(page);
    await openRoomTable(page, AT_TABLE, [], { ...answersIn("en"), [`/profile/${LUNA}`]: { ...CARD, trophies: TROPHY_IDS, tree: 5, team: TEAM } }, SEATED);
    await friendsOnServer(page, NOBODY);
    await page.getByRole("button", { name: "Profile of Janis", exact: true }).click();
    await expect(windowOf(page).locator(".cardTrophy img")).toHaveCount(TROPHY_IDS.length);
    await expect(windowOf(page).getByRole("group", { name: "Teams" })).toContainText(TEAM.name);
    await expect(windowOf(page).getByRole("group", { name: "Weekly League" })).toContainText("1,184");
    for (const name of ["Send a gift", "Mute", "Add friend"]) await expect(windowOf(page).getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    expect(await windowOf(page).locator(".playerCard").evaluate((card) => card.scrollHeight - card.clientHeight)).toBeLessThanOrEqual(0);
    const [crown, close] = [(await windowOf(page).locator(".cardTree").boundingBox())!, (await windowOf(page).getByRole("button", { name: "Close" }).boundingBox())!];
    expect(crown.y).toBeGreaterThanOrEqual(close.y + close.height);
    await shoot(page, "table-low-en");
  });

  for (const size of SIZES)
    test(`at a table: under the gift and the mute, and the lists that come late move nothing, ${size.width} px`, async ({ page }) => {
      await page.setViewportSize(size);
      await signIn(page);
      await openRoomTable(page, AT_TABLE, [], answersIn("en"), SEATED);
      const server = await friendsOnServer(page, NOBODY, true);
      await page.getByRole("button", { name: "Profile of Janis", exact: true }).click();
      await expect(windowOf(page)).toContainText("59%");
      const [gift, mute] = ["Send a gift", "Mute"].map((name) => windowOf(page).getByRole("button", { name, exact: true })) as [Locator, Locator];
      await expect(gift).toBeVisible();
      await windowOf(page).evaluate((card) => Promise.all(card.getAnimations().map(({ finished }) => finished)));
      const before = await placesOf(page);
      server.letGo();
      const add = foot(page).getByRole("button", { name: "Add friend" });
      await expect(add).toBeVisible();
      expect(await placesOf(page)).toEqual(before);
      for (const each of [gift, mute, add]) {
        await expect(each).toBeInViewport({ ratio: 1 });
        expect((await each.boundingBox())!.height).toBeGreaterThanOrEqual(43);
      }
      await shoot(page, "table-stranger-en");
      await add.click();
      await expect(foot(page)).toContainText("Asked");
      expect(server.asked).toBe(1);
      expect(await placesOf(page)).toEqual(before);
    });

  const letter = (text: string, mine: boolean): social.Letter => ({ seq: 1, at: Date.now() - 60_000, mine, text });
  /** What the server tells of the letters with the player whose card it is. */
  const talkOf = (may: MayWrite, state: social.ThreadRow["state"] | null = null): Talk => {
    const hello = letter("Good evening", state !== "asks");
    return { may, letters: state === null ? [] : [hello], thread: state === null ? null : { id: "talk", with: person, state, last: hello, unread: 0, readSeq: 1 } };
  };
  const messageOn = (page: Page, language: "en" | "lv" | "de" = "en"): Locator => foot(page).getByRole("button", { name: letterTexts(language)("message"), exact: true });
  const field = (page: Page): Locator => windowOf(page).locator(".cardLetter input");
  /** A phone's keyboard as high as this covers the page. */
  const keyboard = (page: Page, height: number): Promise<void> =>
    page.evaluate((covers) => {
      const seen = window.visualViewport!;
      Object.defineProperty(seen, "height", { configurable: true, get: () => innerHeight - covers });
      seen.dispatchEvent(new Event("resize"));
    }, height);
  const still = (page: Page) => windowOf(page).evaluate((card) => Promise.all(card.getAnimations().map(({ finished }) => finished)).then(() => undefined));
  /** Where all that stands on the card is, the card's upper edge first. */
  const topsOf = (page: Page) => windowOf(page).evaluate((card) => [card, ...card.querySelectorAll(".cardName, .cardTrophy, .cardStats, .playerActions .uiButton, .cardActions > *")].map((part) => Math.round(part.getBoundingClientRect().y)));

  for (const size of [...SIZES, { width: 360, height: 740 }])
    test(`at a table: the line for a letter opens without a jump, is over a phone's keyboard, and keeps what was begun when the turn closes the card, ${size.width} px`, async ({ page }) => {
      await page.setViewportSize(size);
      await signIn(page);
      const table = await openRoomTable(page, AT_TABLE, [], { ...answersIn("en"), "/switches": { off: [] }, [`/letters/with/${LUNA}`]: talkOf("request") }, SEATED);
      await friendsOnServer(page, NOBODY);
      const open = async (): Promise<void> => {
        await page.getByRole("button", { name: "Profile of Janis", exact: true }).click();
        await expect(windowOf(page)).toContainText("59%");
        await still(page);
      };
      await open();
      await expect(messageOn(page)).toBeInViewport({ ratio: 1 });
      await shoot(page, "letter-closed-en");
      const before = await topsOf(page);
      await messageOn(page).click();
      await expect(field(page)).toBeFocused();
      // In the letters of an Android phone the card leaves no room for the line on the narrowest screen, and gives way to it.
      if (size.width > 320) expect(await topsOf(page)).toEqual(before);
      for (const each of [messageOn(page), field(page), windowOf(page).getByRole("button", { name: "Send", exact: true })]) await expect(each).toBeInViewport({ ratio: 1 });
      await shoot(page, "letter-open-en");

      await page.keyboard.type("Good game! Once mo");
      if (size.width < 480) {
        const covered = Math.round(size.height * 0.45);
        await keyboard(page, covered);
        await expect.poll(async () => ((box) => box!.y + box!.height)(await field(page).boundingBox())).toBeLessThanOrEqual(size.height - covered);
        const card = (await windowOf(page).boundingBox())!;
        expect(card.y).toBeGreaterThanOrEqual(0);
        await shoot(page, "letter-keyboard-en");
        await keyboard(page, 0);
      }
      table.show({ ...AT_TABLE, trick: [[6, 4], [6, 2], [6, 3]], turn: 0 });
      await expect(windowOf(page)).toHaveCount(0);
      await open();
      await expect(field(page)).toHaveValue("Good game! Once mo");
    });

  // With every trophy, a team, a level and a long name there is no more in a card, and these languages have the widest words.
  for (const [size, languages] of [[{ width: 360, height: 740 }, ["en", "de", "lv", "cs", "it", "uk"]], [COMPUTER, ["en", "de", "lv"]]] as const)
    test(`at a table: whoever may be written to, the fullest card has room for it, ${size.width} px`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      await signIn(page);
      const answers: Record<string, unknown> = { "/switches": { off: [] } };
      await openRoomTable(page, AT_TABLE, [], answers, SEATED);
      const server = await friendsOnServer(page, NOBODY);
      const cases: readonly (readonly [string, FriendLists, Talk])[] = [
        ["stranger", NOBODY, talkOf("request")],
        ["asks", { ...NOBODY, asking: [person] }, talkOf("request")],
        ["asked", { ...NOBODY, asked: [person] }, talkOf("waits", "waits")],
        ["friend", { ...NOBODY, friends: [person] }, talkOf("open", "open")],
        ["request", NOBODY, talkOf("open", "asks")],
        ["far", NOBODY, talkOf("not_allowed")]
      ];
      for (const language of languages) {
        Object.assign(answers, answersIn(language), { [`/profile/${LUNA}`]: { ...CARD, trophies: TROPHY_IDS, team: TEAM } });
        await page.reload();
        for (const [name, lists, talk] of cases) {
          server.lists = lists;
          answers[`/letters/with/${LUNA}`] = talk;
          await page.locator(".openPlayer[aria-label$=Janis]").first().click();
          await expect(windowOf(page)).toContainText("341");
          await expect(foot(page).getByRole("button").first()).toBeVisible();
          await still(page);
          const button = foot(page).locator("[aria-expanded]:not([aria-haspopup])").filter({ visible: true });
          // A phone has no room for it beside a question and its two answers.
          const hasButton = !["request", "far"].includes(name) && !(name === "asks" && size.width < 480);
          await expect(button, `${name}, ${language}`).toHaveCount(hasButton ? 1 : 0);
          if (hasButton) {
            const before = await topsOf(page);
            await button.click();
            if (size === COMPUTER) expect(await topsOf(page), `${name}, ${language}: nothing jumps`).toEqual(before);
            await expect(button).toBeInViewport({ ratio: 1 });
          }
          const line = windowOf(page).locator(".cardLetter");
          if (hasButton || name === "request") await expect(line).toBeInViewport({ ratio: 1 });
          else expect(await line.evaluate((element) => element.childElementCount)).toBe(0);
          await shoot(page, `letter-${name}-${language}`);
          const wrong = await windowOf(page).evaluate((card) => {
            const row = card.querySelector<HTMLElement>(".cardActions")!;
            const parts = [...card.querySelectorAll<HTMLElement>(".cardActions > *, .cardActions button, .cardLetter p:not(.srOnly), .cardLetter button")];
            return [
              ...(row.offsetHeight > 44 ? [`${row.offsetHeight}px high: ${row.textContent}`] : []),
              ...[row, ...parts].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => `cut off: ${part.textContent}`)
            ];
          });
          expect.soft(wrong, `${name}, ${language}`).toEqual([]);
          await page.keyboard.press("Escape");
          await expect(windowOf(page)).toHaveCount(0);
        }
      }
    });

  for (const size of [COMPUTER, PHONE, { width: 360, height: 640 }])
    test(`the team of a player from a list is read whole beside the longest name, and leads nowhere, ${size.width} px`, async ({ page }) => {
      await page.setViewportSize(size);
      await signIn(page);
      const answers = answersIn("en");
      await page.route((url) => Number(url.port) === serverPort, (route) => {
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        const answer = answers[new URL(route.request().url()).pathname];
        return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? {}) });
      });
      await friendsOnServer(page, NOBODY);
      const team = windowOf(page).getByRole("group", { name: "Teams" });
      const open = async () => {
        await page.goto("/");
        const list = page.locator(".leaderboardDialog");
        await pressUntil(page.locator(".lobbyLeaderboardButton"), list);
        await list.locator(".openPlayer").first().click();
        await expect(windowOf(page)).toContainText("341");
      };

      // No team, and no place kept for one: the trophies come right under the name.
      await open();
      await expect(team).toHaveCount(0);

      for (const tree of [undefined, 5]) {
        answers[`/profile/${LUNA}`] = { ...CARD, tree, team: TEAM };
        await open();
        await expect(team).toHaveText(`${TEAM.name} [${TEAM.tag}]`);
        // Here the picture of the crest does not come: the sign of Teams stands in its place.
        await expect(team.locator(".reliefIcon")).toBeVisible();
        await windowOf(page).evaluate((card) => Promise.all(card.getAnimations().map(({ finished }) => finished)));
        await shoot(page, `team-${tree ?? 0}`);
        const box = (await windowOf(page).boundingBox())!;
        for (const part of [team.locator(".reliefIcon"), team.locator("p")]) {
          await expect(part).toBeInViewport({ ratio: 1 });
          const { x, width } = (await part.boundingBox())!;
          expect(x).toBeGreaterThanOrEqual(box.x);
          expect(x + width).toBeLessThanOrEqual(box.x + box.width);
        }
        expect(await team.locator("p").evaluate((words) => words.scrollWidth - words.clientWidth)).toBeLessThanOrEqual(0);
        expect(await team.evaluate((part) => part.closest("a, button, [tabindex='0']"))).toBeNull();
        await expect(team.locator("a, button, [tabindex]")).toHaveCount(0);
        const windows = await page.getByRole("dialog").count();
        await team.locator("p").click();
        await team.locator(".reliefIcon").click();
        await expect(page.getByRole("dialog")).toHaveCount(windows);
        await expect(team).toBeVisible();
      }
    });

  for (const size of [COMPUTER, PHONE])
    for (const language of ["en", "lv", "de"] as const)
      test(`from a list: what is between the two is read whole, ${size.width} px, ${language}`, async ({ page }) => {
        const words = friendTexts(language);
        await page.setViewportSize(size);
        await signIn(page);
        const answers = answersIn(language);
        await page.route((url) => Number(url.port) === serverPort, (route) => {
          if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
          const answer = answers[new URL(route.request().url()).pathname];
          return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? {}) });
        });
        const server = await friendsOnServer(page, NOBODY);
        const more = words("more", { name: NAME });
        const cases: readonly (readonly [string, FriendLists, string, readonly string[]])[] = [
          ["stranger", NOBODY, "", [words("add"), more]],
          ["asks", { ...NOBODY, asking: [person] }, words("wantsToBe"), [`${words("decline")} ${NAME}`, `${words("accept")} ${NAME}`, more]],
          ["friend", { ...NOBODY, friends: [person] }, words("areFriends"), [more]],
          ["blocked", { ...NOBODY, blocked: [person] }, words("youBlocked", { name: NAME }), [words("unblock")]]
        ];
        for (const [name, lists, says, buttons] of cases) {
          server.lists = lists;
          await page.goto("/");
          const list = page.locator(".leaderboardDialog");
          await pressUntil(page.locator(".lobbyLeaderboardButton"), list);
          await list.locator(".openPlayer").first().click();
          await expect(windowOf(page)).toContainText("341");
          // Away from a table there is nobody to give to, and nobody to mute.
          await expect(windowOf(page).locator(".playerActions")).toHaveCount(0);
          await expect(foot(page).getByRole("button")).toHaveCount(buttons.length);
          for (const button of buttons) {
            const each = foot(page).getByRole("button", { name: button, exact: true });
            await expect(each, `${name}: ${button}`).toBeInViewport({ ratio: 1 });
            if (size === PHONE) expect(Math.round((await each.boundingBox())!.height), `${name}: ${button}`).toBeGreaterThanOrEqual(40);
          }
          await expect(foot(page).getByRole("status")).toHaveText(says);
          expect(await foot(page).locator("p, button").evaluateAll((all) => all.filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent)), name).toEqual([]);
          await shoot(page, `${name}-${language}`);
        }
      });
});

test.describe("the result of an online game", () => {
  const LAST: RoomMoment = { done: 6, trick: [[6, 6], [6, 4], [6, 3], [6, 2]], hand: [], taker: 2 };
  const result = (page: Page): Locator => page.locator(".summaryDialog");

  async function finish(page: Page, size: Size, rating: { readonly now: number; readonly change: number } | null): Promise<void> {
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "card-e2e-token"));
    const me = { user: { id: "x", publicKey: "f".repeat(32), username: "Marta", avatar: "avatar-05" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language: "en" };
    const table = await openRoomTable(page, LAST, [], { "/auth/me": me, "/league/rating": { rating } });
    table.show({ ...LAST, ended: true });
    await expect(async () => {
      await page.locator(".victorySkip").click({ timeout: 250, force: true }).catch(() => undefined);
      await expect(result(page)).toBeVisible({ timeout: 250 });
    }).toPass({ timeout: 20_000 });
  }

  for (const size of [...SIZES, { width: 1366, height: 650 }])
    test(`says in one line how it has moved the rating, over the way out, in every look (${size.width}x${size.height})`, async ({ page }) => {
      await finish(page, size, { now: 1191, change: 7 });
      const line = result(page).getByText("Rating 1,191 (+7)", { exact: true });
      const out = result(page).getByRole("button", { name: "OK", exact: true });
      await expect(line).toBeInViewport({ ratio: 0.99 });
      await expect(out).toBeInViewport({ ratio: 0.99 });
      const [words, scores, button] = [(await line.boundingBox())!, (await result(page).locator(".finalScores").boundingBox())!, (await out.boundingBox())!];
      expect(words.y).toBeGreaterThanOrEqual(scores.y + scores.height);
      expect(words.y + words.height).toBeLessThanOrEqual(button.y);
      expect(await line.evaluate((element) => element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).fontSize)), "one line").toBeLessThan(2);
      for (const look of ["", "winter", "confetti", "crystal-cave"]) {
        await page.evaluate((theme) => void (theme === "" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = theme)), look);
        await shoot(page, `rating-${look || "standard"}-${size.height}`);
        await expect(out).toBeInViewport({ ratio: 0.99 });
      }
    });

  test("has no line for a game that did not count", async ({ page }) => {
    const asked = page.waitForResponse((response) => new URL(response.url()).pathname === "/league/rating");
    await finish(page, COMPUTER, null);
    await asked;
    await expect(result(page).locator(".ratingMoved")).toHaveCount(0);
  });
});

test("against the computer no picture is a button", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".playerProfileWrap").filter({ visible: true })).toHaveCount(4);
  expect(await page.locator(".openPlayer").count()).toBe(0);
});

test.describe("on the real server", () => {
  test.skip(!CUP_RUN || !CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, "needs CUP_E2E=1, CLASSIC_E2E=1 and E2E_DATABASE_URL for the server's side");
  test.setTimeout(160_000);

  interface Account {
    readonly id: string;
    readonly name: string;
    readonly token: string;
  }
  const suffix = `${Date.now()}`.slice(-6);
  /** Letters alone may be in a tag, and no two teams have the same. */
  const letters = suffix.slice(-4).replace(/\d/gu, (digit) => "KLMNPRSTVZ"[Number(digit)]!);
  const team = { name: `Owls ${letters}`, tag: letters, crest: "1-11-1-1-2-1-v1" };
  let database: Client;
  let marta: Account;
  let ben: Account;
  /** Sits nowhere, so is not taken back to a seat. */
  let cody: Account;

  /** Written into the database, signed in: the server lets one address register five an hour. */
  async function account(name: string, avatar: string): Promise<Account> {
    const [id, token, username, now] = [randomUUID(), randomUUID(), `${name}${suffix}`, Date.now()];
    await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', $3, $4, $4)", [id, username, avatar, now]);
    await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
    return { id, name: username, token };
  }

  /** Marta wears a frame, has a trophy and numbers to show, and has founded a team; Ben is in none and keeps his numbers to himself. */
  test.beforeAll(async () => {
    database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
    await database.connect();
    marta = await account("marta", "avatar-04");
    ben = await account("ben", "avatar-06");
    cody = await account("cody", "avatar-08");
    for (const { id } of [marta, ben]) {
      await database.query("INSERT INTO user_stats (user_id, games_played, wins, losses, updated_at) VALUES ($1, 1200, 900, 300, 1)", [id]);
      await database.query("INSERT INTO classic_user_stats (user_id, games, place1, left_games, rated_games, rated_wins, last_rated_win_at, updated_at) VALUES ($1, 80, 60, 20, 60, 31, 1, 1)", [id]);
    }
    await database.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, -1, 'store_purchase', 'frame.gold-casino', 1)", [randomUUID(), marta.id]);
    await database.query("INSERT INTO user_loadout (user_id, loadout, updated_at) VALUES ($1, $2, 1)", [marta.id, JSON.stringify({ frame: "frame.gold-casino" })]);
    // Both are in the league, on a level from which nobody goes down, and are rated: a week, a pause of two, and this week.
    for (const { id } of [marta, ben]) {
      await database.query("INSERT INTO league_players (user_id, level, best_level, updated_at) VALUES ($1, 2, 5, 1)", [id]);
      for (const [ago, before, online] of [[3, 1000, 20_000], [0, 1020, 14_000]] as const) await database.query("INSERT INTO rating_weeks (user_id, week, before, online) VALUES ($1, $2, $3, $4)", [id, league.weekOf(Date.now() - ago * 7 * 86_400_000), before, online]);
    }
    await database.query("INSERT INTO user_profile (user_id, public_stats) VALUES ($1, false)", [ben.id]);
    await database.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, 1)", [marta.id, TEAM_PRICE]);
    const founded = await fetch(`${serverOrigin}/teams/create`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${marta.token}` },
      body: JSON.stringify({ pressId: randomUUID(), ...team })
    });
    expect(founded.status, await founded.text()).toBe(200);
  });
  test.afterAll(() => database.end());

  /** Everything a browser is sent, to look for account ids in. */
  const sent = new Map<Page, string[]>();

  async function visit(browser: Browser, one: Account | null, path: string, size: Size = COMPUTER): Promise<Page> {
    const context = await browser.newContext({ viewport: size, reducedMotion: "reduce", hasTouch: size === PHONE, isMobile: size === PHONE });
    if (one !== null) await context.addInitScript((token) => localStorage.setItem("domino-poker-auth-token", token), one.token);
    const page = await context.newPage();
    const heard: string[] = [];
    sent.set(page, heard);
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => heard.push(String(payload))));
    page.on("response", async (response) => {
      if (response.url().startsWith(serverOrigin) && (response.headers()["content-type"] ?? "").includes("json")) heard.push(await response.text().catch(() => ""));
    });
    await page.goto(path);
    return page;
  }

  const opener = (page: Page, name: string): Locator => page.getByRole("button", { name: `Profile of ${name}`, exact: true }).filter({ visible: true }).first();

  /** The league on that card: everybody, a guest too, reads her level and rating, and of him the level alone. */
  async function seeLeague(page: Page, one: Account): Promise<void> {
    const place = page.locator(".playerCardDialog").getByRole("group", { name: "Weekly League" });
    await expect(place).toContainText("Level 2", { timeout: 2_000 });
    await expect(place).toContainText("Best 5");
    await expect(place.getByRole("img", { name: "Rating over the last weeks: from 1,020 to 1,034" })).toHaveCount(one === marta ? 1 : 0);
  }

  /** Marta's card with her things, or Ben's without his numbers; closed again. */
  async function seeCard(page: Page, one: Account, shot?: string, from: Locator = opener(page, one.name)): Promise<void> {
    const card = page.locator(".playerCardDialog");
    // A turn that comes at the table closes the card: it is opened again.
    await expect(async () => {
      if (!(await card.isVisible())) await from.click({ timeout: 1_000 });
      await expect(card.getByRole("heading", { name: one.name })).toBeVisible({ timeout: 2_000 });
      await expect(card.locator(".cardTrophy", { hasText: "Classic Champion" }).locator("img")).toBeVisible({ timeout: 2_000 });
      if (one === marta) {
        await expect(card).toContainText("75%", { timeout: 2_000 });
        await expect(card.locator(".avatarFramed")).toHaveCount(1, { timeout: 2_000 });
        await expect(card.getByRole("group", { name: "Teams" })).toHaveText(`${team.name} [${team.tag}]`, { timeout: 2_000 });
        // The server's own picture of the crest, not the sign that stands in for one.
        await expect(card.locator(".cardTeam img")).toHaveJSProperty("complete", true, { timeout: 2_000 });
        expect(await card.locator(".cardTeam img").evaluate((crest: HTMLImageElement) => crest.naturalWidth)).toBeGreaterThan(100);
        await expect(card.locator(".cardTrophy", { hasText: "Team Founder" }).locator("img")).toBeVisible({ timeout: 2_000 });
      } else {
        await expect(card.locator(".cardTeam")).toHaveCount(0);
        await expect(card).not.toContainText("Team Founder", { timeout: 2_000 });
        await expect(card).toContainText("This player keeps their stats private", { timeout: 2_000 });
        await expect(card).not.toContainText("75%", { timeout: 2_000 });
      }
      await seeLeague(page, one);
    }).toPass({ timeout: 45_000 });
    if (shot !== undefined) await shoot(page, shot);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  }

  async function seeNote(page: Page, name: string, what: string): Promise<void> {
    const note = page.locator(".playerNoteDialog").getByText(what, { exact: true });
    // It is closed by a turn too.
    await expect(async () => {
      if (!(await note.isVisible())) await opener(page, name).click({ timeout: 1_000 });
      await expect(note).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });
    await page.keyboard.press("Escape");
    await expect(page.locator(".playerNoteDialog")).toHaveCount(0);
  }

  async function close(...pages: readonly Page[]): Promise<void> {
    for (const page of pages) {
      const all = sent.get(page)!.join("\n");
      const own = page === pages[0] ? marta.id : ben.id;
      for (const { id } of [marta, ben]) if (id !== own) expect(all.includes(id), "another's account id was sent").toBe(false);
      await page.context().close();
    }
  }

  test("a room of Domino Poker: its list, its chat, its seats and its table", async ({ browser }) => {
    const hers = await visit(browser, marta, "/");
    await hers.getByRole("button", { name: "Multiplayer", exact: true }).first().click();
    await hers.getByRole("button", { name: /Create room/ }).first().click();
    await hers.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
    const his = await visit(browser, ben, "/");
    await his.getByRole("button", { name: "Multiplayer", exact: true }).first().click();
    const words = his.getByRole("textbox", { name: "Online chat" });
    await words.fill("good luck");
    // They stay in the field until the server is there.
    await expect(async () => {
      await his.getByRole("button", { name: "Send", exact: true }).click();
      await expect(words).toHaveValue("", { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await seeCard(his, ben, "real-lobby-chat", his.locator(".mpChatId").getByRole("button", { name: `Profile of ${ben.name}` }));
    // The list calls the host by their name.
    // Rooms of other specs may still be there.
    const created = sent.get(hers)!.find((message) => message.startsWith('{"type":"ROOM_CREATED"'))!;
    const { id: roomId, hostDisplayId: host } = (JSON.parse(created) as { room: { id: string; hostDisplayId: string } }).room;
    const room = his.locator(".mpRoomRow", { hasText: host });
    await seeCard(his, marta, "real-room-list", room.locator(".mpRoomName").getByRole("button", { name: /^Profile of / }));
    await room.getByRole("button", { name: "Join", exact: true }).click();
    await his.getByRole("button", { name: "Choose seat" }).first().click();
    await expect(hers.locator(".mpSeatCard.isFilled")).toHaveCount(2);
    const guests = await visit(browser, null, "/", PHONE);
    await guests.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first().click();
    await guests.locator(".mplRow", { hasText: roomId.replace(/-/gu, "").slice(0, 6).toUpperCase() }).locator(".mplRowBtn:not(.start)").click();
    await guests.getByRole("button", { name: "Choose seat" }).first().click();
    await expect(hers.locator(".mpSeatCard.isFilled")).toHaveCount(3);
    await seeCard(hers, ben);
    await seeCard(hers, marta);
    await hers.getByRole("button", { name: "Fill bots", exact: true }).click();
    await hers.getByRole("button", { name: "Start", exact: true }).click();

    for (const page of [hers, his, guests]) await expect(page.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
    await seeCard(guests, marta, "real-mp-table");
    await seeCard(his, marta, "real-mp-table");
    await seeCard(hers, ben, "real-mp-table-private");
    const guest = await hers.locator(".openPlayer").evaluateAll((buttons, known) => buttons.map((button) => button.getAttribute("aria-label")!).filter((label) => !known.some((name) => label.endsWith(name)) && !/AI/u.test(label)), [marta.name, ben.name]);
    expect(guest).toHaveLength(1);
    await seeNote(hers, guest[0]!.replace("Profile of ", ""), "Guest");
    await close(hers, his, guests);
  });

  test("a room of Classic Domino: its list, its table and its chat", async ({ browser }) => {
    const hers = await visit(browser, marta, "/#classic-rooms");
    await hers.getByRole("button", { name: "Create room" }).first().click();
    await hers.getByRole("button", { name: "Create", exact: true }).click();
    await expect(hers.getByText("Waiting for 3 more players")).toBeVisible();
    const his = await visit(browser, ben, "/#classic-rooms", PHONE);
    await seeCard(his, marta, "real-classic-list");
    await his.getByRole("listitem", { name: `${marta.name}'s room` }).getByRole("button", { name: "Sit at seat 2" }).click();
    for (const seat of [3, 4]) await hers.getByRole("button", { name: `Add a bot at seat ${seat}` }).click();
    // Whose turn comes first is the deal's to say: her tiles are there whoever has it.
    for (const page of [hers, his]) await expect(page.locator(".classicHandTile").first()).toBeVisible({ timeout: 60_000 });
    await seeCard(hers, ben, "real-classic-table");
    await seeCard(his, marta, "real-classic-table");
    await seeNote(hers, "AI 4", "Bot");
    await close(hers, his);
  });

  test("both leaderboards: the card takes the list's place and gives it back", async ({ browser }) => {
    // The server keeps a list for half a minute: one asked for before Marta came is not hers.
    await expect.poll(async () => (await fetch(`${serverOrigin}/auth/leaderboard`)).text(), { timeout: 45_000, intervals: [2_000] }).toContain(marta.name);
    for (const [path, size] of [["/", COMPUTER], ["/", PHONE], ["/#classic-rooms", COMPUTER]] as const) {
      const page = await visit(browser, cody, path, size);
      if (path !== "/") await page.getByRole("button", { name: "Back to lobby" }).click();
      await expect(async () => {
        if (!(await opener(page, marta.name).isVisible())) await page.locator(".lobbyLeaderboardButton").click({ timeout: 1_000 });
        await expect(opener(page, marta.name)).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      if (size === PHONE) {
        // The picture is small: a finger 19 px beside its middle still opens it, and 13 px over or under it opens no neighbour's.
        const reached = await opener(page, marta.name).evaluate((button) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return [[-19, 0], [19, 0], [0, -13], [0, 13]].map(([dx, dy]) => document.elementFromPoint(x + width / 2 + dx!, y + height / 2 + dy!) === button);
        });
        expect(reached).toEqual([true, true, true, true]);
      }
      await seeCard(page, marta, path === "/" ? "real-leaderboard" : "real-classic-leaderboard");
      await expect(opener(page, marta.name)).toBeFocused();
      await page.context().close();
    }
  });
});
