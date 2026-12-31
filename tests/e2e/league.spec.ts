import type { league, Parcel } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";

import { locales, type Locale } from "../../apps/web/lib/i18n";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { TOP_GIFTS } from "../../apps/web/lib/league/topGifts";
import { daysOf, groupOf, myLeague, newcomer, NOT_DRAWN, personRow, todayCounted, type Open } from "../../apps/web/test/league/answers";
import { keyOf } from "../../apps/web/test/publicKey";
import { endOf, HALF_A_DAY, TODAY } from "../../apps/web/test/league/leagueServer";
import { serverPort } from "./ports";
import { mockSocial } from "./social-mocks";
import { test } from "./strong-computer";

// The league's window as it stands in a browser: whatever the language and the size of the screen, no word lies on another
// and none is cut off.

const COMPUTER = { width: 1366, height: 768 };
const LARGE = { width: 1920, height: 1080 };
const NARROW = { width: 360, height: 740 };
const PHONE = { width: 390, height: 844 };
type Said = readonly [Open, league.LeagueGroupTable];

/** 25 people with names of 20 characters, and the three bots. */
const FULL: league.LeagueGroupTable = (() => {
  const group = groupOf(25);
  return { ...group, rows: group.rows.map((row) => (row.kind === "person" ? { ...row, player: { ...row.player, name: `Long_Name_Of_Char_${String(row.place).padStart(2, "0")}` } } : row)) };
})();
const LONG: Said = [myLeague({ points: 1_203, bestWeek: 1_212, standing: { place: 12, people: 25 } }), FULL];
const OVER: Said = [myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) }), groupOf(23, { isOver: true })];

/** The page of an account whose league the server tells so, by a clock that is right. */
async function open(page: Page, said: Said, language: Locale = "en"): Promise<void> {
  await answer(page, said, language);
  await page.goto("/#league");
  await page.reload();
  await expect(page.locator(".lgStairs")).toBeVisible({ timeout: 60_000 });
}

/** The server remembers which week was seen, which gifts were opened and what is worn. Given back: what the page has told it, by the address. */
async function answer(page: Page, [me, group]: Said, language: Locale, parcels: readonly Parcel[] = []): Promise<(path: string) => readonly unknown[]> {
  const late = Date.now() - me.serverNow;
  let closed = me.closed;
  const told: { readonly path: string; readonly body: unknown }[] = [];
  const opened = (): readonly unknown[] => heard("/parcels/open").map((body) => (body as { readonly ref: string }).ref);
  const heard = (path: string): readonly unknown[] => told.filter((one) => one.path === path).map(({ body }) => body);
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "league-e2e", publicKey: keyOf("league-e2e"), username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language },
    "/store/owned": { owned: [] },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
    "/league/me": { ...me, serverNow: me.serverNow + late, dayEndsAt: me.dayEndsAt + late, weekEndsAt: me.weekEndsAt + late },
    "/league/group": group,
    "/league/seen": { read: true },
    "/parcels/open": { awarded: 0, balance: 5_000 }
  };
  await page.addInitScript((locale) => {
    localStorage.setItem("domino-poker-auth-token", "e2e");
    localStorage.setItem("domino-poker-locale", locale);
  }, language);
  await page.unrouteAll();
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const [path, isPost] = [new URL(route.request().url()).pathname, route.request().method() === "POST"];
      if (path === "/league/seen" && isPost) closed = null;
      if (isPost || route.request().method() === "PUT") told.push({ path, body: route.request().postDataJSON() });
      const now: Readonly<Record<string, () => unknown>> = {
        "/league/me": () => ({ ...(answers["/league/me"] as Open), closed }),
        "/parcels": () => ({ parcels: parcels.filter(({ ref }) => !opened().includes(ref)) }),
        "/store/loadout": () => ({ loadout: {}, public: {}, saved: true, ...(heard("/store/loadout").at(-1) as object | undefined) })
      };
      const said = now[path]?.() ?? answers[path];
      return route.fulfill({ status: said === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "*" }, body: JSON.stringify(said ?? {}) });
    }
  );
  return heard;
}

/** Words that lie on others, are cut off, or stand outside of the window. */
const faults = (page: Page, dialog = ".leagueDialog"): Promise<string[]> =>
  page.locator(dialog).evaluate((window) => {
    const words: { readonly text: string; readonly box: DOMRect }[] = [];
    const found: string[] = [];
    const rim = window.getBoundingClientRect();
    /** What a part that scrolls leaves in sight. */
    const seen = (part: Element, box: DOMRect): DOMRect => {
      const scroller = part.closest(".lgRows, .lgPane");
      if (scroller === null || getComputedStyle(scroller).overflowY === "visible") return box;
      const clip = scroller.getBoundingClientRect();
      const [top, bottom] = [Math.max(box.top, clip.top), Math.min(box.bottom, clip.bottom)];
      return new DOMRect(box.x, top, box.width, Math.max(0, bottom - top));
    };
    const texts = document.createTreeWalker(window, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const [part, text] = [node.parentElement!, node.textContent!.trim()];
      if (text === "" || part.closest(".srOnly") !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const whole of range.getClientRects()) {
        const box = seen(part, whole);
        if (box.height === 0) continue;
        if (box.left < rim.left || box.right > rim.right) found.push(`outside: ${text}`);
        for (const other of words) {
          // The end of a name that is cut off, which is told of below.
          if (other.text === text) continue;
          const wide = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
          const high = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
          // The boxes of two lines reach a little into each other: the letters do not.
          if (wide > 1 && high > 0.35 * Math.min(box.height, other.box.height)) found.push(`"${text}" on "${other.text}"`);
        }
        words.push({ text, box });
      }
    }
    for (const part of window.querySelectorAll<HTMLElement>(".lgName, .lgHead h2, .uiButton, .lgBand p, .lgRowHead > *")) if (part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline") found.push(`cut off: ${part.textContent}`);
    const [stay, up] = [...window.querySelectorAll(".lgMarks > span, .lgMarks > [data-up] > span")].map((mark) => mark.getBoundingClientRect());
    if (stay !== undefined && up !== undefined && up.left - stay.right < 6) found.push("the two marks read as one");
    for (const part of [window, ...window.querySelectorAll(".lgPane, .lgRows")]) if (part.scrollWidth > part.clientWidth) found.push(`${part.className} is too wide`);
    return found;
  });

for (const size of [COMPUTER, LARGE, NARROW]) {
  test(`25 people with names of 20 characters, before and after the own game, in every language at ${size.width} px`, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize(size);
    await mockSocial(page);
    const found: string[] = [];
    for (const { code } of locales) {
      for (const said of [LONG, OVER]) {
        await open(page, said, code);
        await expect(page.locator(".lgHead h2")).toHaveText(leagueTexts(code)("title"));
        found.push(...(await faults(page)).map((fault) => `${code}: ${fault}`));
      }
    }
    expect(found).toEqual([]);
  });
}

test("on a computer the list opens at the player, and all of the rest stands still", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  await open(page, LONG);
  const rows = page.locator(".lgRows");
  await expect(rows.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
  expect(await rows.evaluate((list) => [list.scrollTop % 40, list.scrollTop > 0])).toEqual([0, true]);
  expect(await page.locator(".leagueDialog, .lgPane").evaluateAll((parts) => parts.map((part) => part.scrollHeight - part.clientHeight))).toEqual([0, 0]);
});

test("the own tile is the largest, and stands in the light on its column", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  await open(page, OVER);
  const tiles = await page.locator(".lgStairs li").evaluateAll((steps) =>
    steps.map((step) => {
      const [tile, column] = [step.querySelector(".lgTile")!, step.querySelector(".lgColumn")!].map((part) => part.getBoundingClientRect());
      return { width: Math.round(tile!.width), gap: Math.round(column!.top - tile!.bottom), top: tile!.top };
    })
  );
  expect(new Set(tiles.map(({ width }) => width)).size).toBe(2);
  expect(tiles.map(({ width }) => width).indexOf(Math.max(...tiles.map(({ width }) => width)))).toBe(6);
  for (const { gap } of tiles) expect(Math.abs(gap)).toBeLessThanOrEqual(1);
  expect(Math.min(...tiles.map(({ top }) => top))).toBeGreaterThan((await page.locator(".lgPane").boundingBox())!.y);
});

for (const [who, said, rows] of [
  ["a person alone with the three bots", [newcomer({ standing: { place: 1, people: 1 } }), { ...groupOf(1), rows: [personRow("Marta", 1, 163, { isMe: true, today: { state: "notPlayed" } }), ...groupOf(1).rows.slice(1)] }], 4],
  ["who has not begun the week", [myLeague({ standing: null, points: 0, days: daysOf([]) }), NOT_DRAWN], 0]
] as const satisfies readonly (readonly [string, Said, number])[]) {
  test(`${who} has a whole window at each size`, async ({ page }) => {
    for (const size of [COMPUTER, LARGE, PHONE, NARROW]) {
      await page.setViewportSize(size);
      await open(page, said);
      await expect(page.locator(".lgRows > .lgRow")).toHaveCount(rows);
      expect(await faults(page), `${size.width}`).toEqual([]);
    }
  });
}

test("Play leads to the table, and the browser's Back from there to the window", async ({ page }) => {
  await page.routeWebSocket((url) => Number(url.port) === serverPort && url.pathname === "/ws", () => undefined);
  await open(page, [myLeague(), groupOf(23)]);
  const play = page.getByRole("button", { name: "Play today's 7 rounds" });
  const window = page.locator(".leagueDialog");
  await expect(async () => {
    await play.click({ timeout: 1_000 });
    await expect(window).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  await page.goBack();
  await expect(window.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toBe("");
});

/** In a window that is there to be read at one look: nothing of it needs to be scrolled to either. */
async function allInSight(page: Page, dialog: string): Promise<string[]> {
  const hidden = await page.locator(dialog).evaluate((window) => window.scrollHeight - window.clientHeight);
  return [...(hidden > 0 ? [`${hidden} px are out of sight`] : []), ...(await faults(page, dialog))];
}

// ---- how the week has ended ----

type Closed = NonNullable<Open["closed"]>;
const LAST_WEEK = "20261221";
const RESULT: NonNullable<Closed["result"]> = {
  week: LAST_WEEK, level: 9, newLevel: 10, outcome: "up", place: 1, people: 25, hasWon: true, points: 1_203, isBest: true,
  prize: { done: 5, days: 5, earned: 100_000, whole: 100_000 }, topWeeks: 12, rating: { now: 1_012, change: 12 }
};
const PRIZE: Parcel = { ref: "p", kind: "egg", coins: 100_000, item: null, why: { of: "leagueWeek", week: LAST_WEEK, level: 9, days: 7 } };
/** The weeks with the most to say, each of its kind. */
const WEEKS = {
  up: [10, { week: LAST_WEEK, result: RESULT, away: null }],
  heldBack: [7, { week: LAST_WEEK, result: { ...RESULT, level: 7, newLevel: 7, outcome: "heldBack", place: 6, hasWon: false }, away: null }],
  down: [6, { week: LAST_WEEK, result: { ...RESULT, level: 7, newLevel: 6, outcome: "down", place: 21, hasWon: false, isBest: false, topWeeks: 0 }, away: null }],
  away: [6, { week: "20270118", result: { ...RESULT, level: 7, newLevel: 8 }, away: { weeks: 12, from: 8, to: 6 } }]
} as const satisfies Readonly<Record<string, readonly [number, Closed]>>;
const weekEnd = (page: Page) => page.locator(".weekEnd");

async function openAfter(page: Page, week: keyof typeof WEEKS, language: Locale = "en"): Promise<void> {
  const [level, closed] = WEEKS[week];
  await answer(page, [myLeague({ level, bestLevel: Math.max(8, level), closed }), groupOf(23)], language, [PRIZE]);
  // A page that is loaded twice may have shown it the first time.
  await page.goto("about:blank");
  await page.goto("/#league");
  await expect(weekEnd(page)).toBeVisible({ timeout: 60_000 });
}

for (const size of [COMPUTER, NARROW]) {
  test(`every word of a week that has ended is in sight in every language at ${size.width} px`, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize(size);
    await mockSocial(page);
    const found: string[] = [];
    for (const { code } of locales) {
      for (const week of ["up", "heldBack", "down", "away"] as const) {
        await openAfter(page, week, code);
        await expect(weekEnd(page).locator(".wePrize small")).toBeVisible();
        found.push(...(await allInSight(page, ".weekEnd")).map((fault) => `${code}, ${week}: ${fault}`));
      }
    }
    expect(found).toEqual([]);
  });
}

test("the end of a week is shown once, and the league is behind it", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  await openAfter(page, "down");
  await expect(page.locator(".leagueDialog")).toHaveCount(0);
  await expect(async () => {
    await weekEnd(page).getByRole("button", { name: "Continue" }).click({ timeout: 1_000 });
    await expect(weekEnd(page)).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  await expect(page.locator(".leagueDialog .lgStairs")).toBeVisible();
  await page.reload();
  await expect(page.locator(".lgStairs")).toBeVisible({ timeout: 60_000 });
  await expect(weekEnd(page)).toHaveCount(0);
});

// ---- the first time on the highest level ----

const FIRST: Closed = { week: LAST_WEEK, result: { ...RESULT, topWeeks: 1 }, away: null };
const GIFTS = Object.values(TOP_GIFTS).map(({ id }): Parcel => ({ ref: id, kind: "egg", coins: 0, item: id, why: { of: "newThing" } }));
const firstTop = (page: Page) => page.locator(".firstTop");

async function openFirstTop(page: Page, language: Locale = "en"): Promise<Awaited<ReturnType<typeof answer>>> {
  const heard = await answer(page, [myLeague({ level: 10, closed: FIRST }), groupOf(23)], language, GIFTS);
  await page.goto("about:blank");
  await page.goto("/#league");
  await expect(firstTop(page)).toBeVisible({ timeout: 60_000 });
  return heard;
}

for (const size of [COMPUTER, LARGE, PHONE, NARROW]) {
  test(`every word of the first time on 0-0 stands under the marble and in sight in every language at ${size.width} px`, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize(size);
    await mockSocial(page);
    const found: string[] = [];
    for (const { code } of locales) {
      await openFirstTop(page, code);
      await expect(firstTop(page).getByRole("button")).toHaveCount(2);
      found.push(...(await allInSight(page, ".firstTop")).map((fault) => `${code}: ${fault}`));
      const places = await firstTop(page).evaluate((scene) => {
        const [stand, words, emblem, medal, ...rest] = [".ftStand", "h2[data-part]", ".ftGifts img", ".ftMedal", ".ftGifts", ".ftAnswers"].map((part) => scene.querySelector(part)!.getBoundingClientRect());
        return { over: stand!.bottom - words!.top, under: Math.max(...rest.map(({ bottom }) => bottom)) - window.innerHeight, emblem: emblem!.width / medal!.width };
      });
      if (places.over > 1 || places.under > 0) found.push(`${code}: ${JSON.stringify(places)}`);
      expect(places.emblem, "the emblem is no larger than the medal").toBeLessThan(0.8);
    }
    expect(found).toEqual([]);
  });
}

for (const size of [COMPUTER, PHONE]) {
  test(`the first time on 0-0 fills the whole window at ${size.width} px, whatever the player wears`, async ({ page }) => {
    await page.setViewportSize(size);
    await mockSocial(page);
    await openFirstTop(page);
    for (const theme of ["emerald", "luminous", "crystal-cave", "winter", "spring", "summer", "autumn"]) {
      const { x, y, width, height } = await firstTop(page).evaluate((scene, name) => {
        document.documentElement.dataset.theme = name;
        return scene.getBoundingClientRect();
      }, theme);
      expect([x, y, width, height], theme).toEqual([0, 0, size.width, size.height]);
    }
  });
}

test("what the first time on 0-0 brings is opened and put on there, and then the week is told", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  await mockSocial(page);
  const heard = await openFirstTop(page);
  await expect.poll(() => heard("/parcels/open")).toHaveLength(3);
  await expect(async () => {
    await firstTop(page).getByRole("button", { name: "Equip" }).click({ timeout: 1_000 });
    await expect(firstTop(page)).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  expect(heard("/store/loadout").at(-1)).toEqual({ loadout: { title: TOP_GIFTS.title.id, medallion: TOP_GIFTS.emblem.id } });
  await expect(weekEnd(page).getByRole("heading", { name: "You go up to level 10" })).toBeVisible();
  expect(heard("/parcels/open")).toHaveLength(3);
});

// ---- the result of the day ----

/** The page at the end of today's game, whose points are counted. */
async function openDayEnd(page: Page, language: Locale = "en", people = 23): Promise<void> {
  await answer(page, [myLeague({ points: 464, days: daysOf([118, 131, 96], todayCounted(119)) }), groupOf(people, { isOver: true })], language);
  await page.goto("/");
  await page.evaluate((endsAt) => sessionStorage.setItem("domino-poker-screen", `league-table ${endsAt}`), Date.now() + HALF_A_DAY);
  await page.reload();
  await expect(page.locator(".lgResult")).toBeVisible({ timeout: 60_000 });
}

/** The league's line, at a game that is over. */
const endTheGame = (page: Page): Promise<void> =>
  page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      const send = (message: object): void => ws.send(JSON.stringify(message));
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { readonly type: string; readonly clientTime?: number };
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type !== "LEAGUE_OPEN") return;
        send({ type: "LEAGUE_TABLE", day: TODAY, serverNow: Date.now(), dayEndsAt: Date.now() + HALF_A_DAY, view: endOf(41) });
        send({ type: "LEAGUE_OVER", day: TODAY, points: 41 });
      });
    }
  );

for (const size of [COMPUTER, NARROW]) {
  test(`every word of the day's result is in sight in every language at ${size.width} px`, async ({ page }) => {
    test.setTimeout(400_000);
    await page.setViewportSize(size);
    await mockSocial(page);
    await endTheGame(page);
    const found: string[] = [];
    for (const { code } of locales) {
      await openDayEnd(page, code);
      await expect(page.locator(".lgNear [aria-current]")).toBeVisible();
      found.push(...(await allInSight(page, ".leagueEnd")).map((fault) => `${code}: ${fault}`));
    }
    expect(found).toEqual([]);
  });
}

for (const size of [COMPUTER, PHONE]) {
  test(`in the day's result the gold line lies under the last who goes up, and no number touches the row's edge, at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await mockSocial(page);
    await endTheGame(page);
    await openDayEnd(page, "en", 6);
    const row = page.locator(".lgNear .lgRow").filter({ has: page.locator(".lgCut") });
    await expect(row.getByRole("cell").first(), "five of the six go up").toHaveText("5");
    const [whole, line] = [(await row.boundingBox())!, (await row.locator(".lgCut").boundingBox())!];
    expect(line.width).toBeGreaterThan(whole.width * 0.8);
    const free = await page.locator(".lgNear [aria-current]").evaluate((own) => {
      const words = document.createRange();
      words.selectNodeContents(own.querySelector("[role=cell]:last-of-type")!);
      return own.getBoundingClientRect().right - words.getBoundingClientRect().right;
    });
    expect(free).toBeGreaterThanOrEqual(6);
  });
}

test.describe("where things may move", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the medal of the new level comes out of the old one and stays where it was, and then the words come", async ({ page }) => {
    await page.setViewportSize(COMPUTER);
    await openAfter(page, "up");
    const medal = weekEnd(page).locator('[data-at="own"] .weMedal');
    await expect(weekEnd(page).locator(".liveFilm")).toBeVisible();
    const before = await medal.boundingBox();
    await expect(weekEnd(page).getByRole("button", { name: "Continue" })).toBeHidden();
    await expect(weekEnd(page).getByRole("heading", { name: "You go up to level 10" })).toBeVisible({ timeout: 10_000 });
    expect(await medal.boundingBox()).toEqual(before);
    await expect(weekEnd(page).locator(".liveFilm")).toHaveCount(0);
  });

  test("on 0-0 for the first time the medal is struck and the trophy lands beside it, and all of it stays where it came to", async ({ page }) => {
    await page.setViewportSize(COMPUTER);
    await mockSocial(page);
    const heard = await openFirstTop(page);
    const scene = firstTop(page).locator(".ftPage");
    await expect(scene).toHaveAttribute("data-is", "plays", { timeout: 10_000 });
    const boxes = () => scene.evaluate((all) => [".ftStand", ".ftTrophy", ".ftWords h2", ".ftGifts img"].map((part) => { const { x, y, width } = all.querySelector(part)!.getBoundingClientRect(); return [x, y, width].map(Math.round); }));
    await expect(firstTop(page).getByRole("button", { name: "Equip" })).toBeVisible({ timeout: 10_000 });
    // By then all has landed, and the scene goes on.
    await expect.poll(() => scene.evaluate((all) => Number(all.getAnimations({ subtree: true })[0]?.currentTime ?? 9_999))).toBeGreaterThan(3_600);
    const before = await boxes();
    await expect(scene).toHaveAttribute("data-is", "stands", { timeout: 10_000 });
    expect(await boxes()).toEqual(before);
    await expect.poll(() => heard("/parcels/open")).toHaveLength(3);
  });

  test("the own row goes to its new place, and stands there", async ({ page }) => {
    await page.setViewportSize(COMPUTER);
    await mockSocial(page);
    await endTheGame(page);
    await openDayEnd(page);
    const own = page.locator(".lgNear [aria-current]");
    await expect(page.locator(".lgNear [data-moves] [aria-current]")).toHaveCount(1);
    const top = async (): Promise<number> => (await own.boundingBox())!.y;
    const first = await top();
    await expect(page.locator(".lgResult b")).toHaveText("119");
    await expect.poll(async () => first - (await top())).toBeGreaterThan(60);
    await expect.poll(() => own.evaluate((row) => row.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running").length)).toBe(0);
    expect(await faults(page, ".leagueEnd")).toEqual([]);
  });
});
