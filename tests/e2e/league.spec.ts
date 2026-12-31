import type { league } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { locales, type Locale } from "../../apps/web/lib/i18n";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { daysOf, groupOf, myLeague, newcomer, NOT_DRAWN, personRow, todayCounted, type Open } from "../../apps/web/test/league/answers";
import { keyOf } from "../../apps/web/test/publicKey";
import { serverPort } from "./ports";
import { mockSocial } from "./social-mocks";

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
async function open(page: Page, [me, group]: Said, language: Locale = "en"): Promise<void> {
  const late = Date.now() - me.serverNow;
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "league-e2e", publicKey: keyOf("league-e2e"), username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language },
    "/store/owned": { owned: [] },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
    "/league/me": { ...me, serverNow: me.serverNow + late, dayEndsAt: me.dayEndsAt + late, weekEndsAt: me.weekEndsAt + late },
    "/league/group": group
  };
  await page.addInitScript((locale) => {
    localStorage.setItem("domino-poker-auth-token", "e2e");
    localStorage.setItem("domino-poker-locale", locale);
  }, language);
  await page.unrouteAll();
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, body: JSON.stringify(answer ?? {}) });
    }
  );
  await page.goto("/#league");
  await page.reload();
  await expect(page.locator(".lgStairs")).toBeVisible({ timeout: 60_000 });
}

/** Words that lie on others, are cut off, or stand outside of the window. */
const faults = (page: Page): Promise<string[]> =>
  page.locator(".leagueDialog").evaluate((window) => {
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
      if (text === "") continue;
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
    const [stay, up] = [...window.querySelectorAll(".lgMarks > span")].map((mark) => mark.getBoundingClientRect());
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
