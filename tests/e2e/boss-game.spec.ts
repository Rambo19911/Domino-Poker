import { expect, test, type Locator, type Page } from "@playwright/test";

import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { shopMessagesOf } from "../../apps/web/lib/store/texts";
import { locales, type Locale } from "../../apps/web/lib/i18n";
import { serverPort } from "./ports";

// A game against the bosses at the real table, with the real bots: each boss has its face and
// its frame at its seat, its name fits everywhere it is written, in every language, and the
// results show the same faces. The browser's Back asks first, and leads to the arena. The
// challenge is made one round long, so that a whole game fits in a test.
//
// BOSS_SHOTS_DIR names a folder to also write pictures of every step to, in all sizes.

const shots = process.env.BOSS_SHOTS_DIR;

const COMPUTER = { width: 1920, height: 1080 };
const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const SMALL_PHONE = { width: 320, height: 640 };
type Size = typeof COMPUTER;
const isPhone = ({ width }: Size): boolean => width < 768;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };

const arena = (page: Page): Locator => page.getByRole("region", { name: "Boss Arena" });

/** The arena of an account whose first challenge is one round long, its server played by the test. */
async function openArena(page: Page, size: Size, language: Locale = "en", username = "Marta"): Promise<void> {
  await page.setViewportSize(size);
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "boss-e2e", publicKey: "x", username, avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language },
    "/weekly/tasks": weeklyTasks({ boss30: { exactRounds: 1 } })
  };
  await page.addInitScript((code) => {
    localStorage.setItem("domino-poker-auth-token", "boss-e2e-token");
    localStorage.setItem("domino-poker-locale", code);
  }, language);
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/#boss-arena");
  await expect(arena(page).getByRole("progressbar").first()).toBeVisible();
}

async function startGame(page: Page): Promise<void> {
  // A busy development server shows the page a while before its buttons work.
  await expect(async () => {
    await arena(page).locator(".bossChallenge button").first().click({ timeout: 1_000 });
    await expect(page.locator(".gameShell")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.locator(".playerProfileWrap, .mpmProfileWrap")).toHaveCount(4);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
}

async function shoot(page: Page, name: string, size: Size, language: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}-${size.width}-${language}.png` });
}

const question = (page: Page): Locator => page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
const mine = (page: Page): Locator => page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();

/** Answers what the game asks until `there` is on the page. */
async function playTo(page: Page, there: Locator, timeout: number): Promise<void> {
  await expect(async () => {
    if ((await there.count()) === 0) await ((await question(page).count()) > 0 ? question(page) : mine(page)).click({ timeout: 250 }).catch(() => undefined);
    expect(await there.count()).toBeGreaterThan(0);
  }).toPass({ timeout, intervals: [100] });
}

const namesIn = (language: Locale): string[] => {
  const { bossArchitect, bossWarden, bossRaider } = shopMessagesOf(language);
  return [bossArchitect, bossWarden, bossRaider];
};

const BOSSES = [
  { face: "architect", frame: "astrolabe" },
  { face: "warden", frame: "clockwork" },
  { face: "raider", frame: "molten-obsidian" }
] as const;

for (const size of shots === undefined ? [COMPUTER, PHONE] : [COMPUTER, LAPTOP, PHONE, SMALL_PHONE])
  for (const language of shots === undefined ? (["en"] as const) : (["en", "lv"] as const))
    test(`a game against the bosses from the arena and back to it (${size.width}px, ${language})`, async ({ page }) => {
      test.setTimeout(240_000);
      await openArena(page, size, language);
      await startGame(page);
      const seats = await page.locator(".playerProfileWrap, .mpmProfileWrap").evaluateAll((wraps) =>
        wraps.map((wrap) => {
          const face = wrap.querySelector<HTMLImageElement>(".profileAvatarImage, .mpmProfileAvatar");
          const { width } = face!.getBoundingClientRect();
          return { face: face!.getAttribute("src"), frame: wrap.querySelector(".frameImg")?.getAttribute("src") ?? "", sharp: face!.naturalWidth >= 2 * width };
        })
      );
      for (const { face, frame } of BOSSES) {
        // The moving face takes the still one's place as soon as it has come.
        const seat = seats.find((one) => one.face === `/assets/shop/boss/${face}-face.webp` || one.face === `/assets/live/boss/${face}-face-idle.avif`);
        expect(seat?.frame, face).toContain(`/frame/${frame}`);
        expect(seat?.sharp, `${face} is sharp on a dense screen`).toBe(true);
      }
      await expect(question(page)).toBeVisible({ timeout: 60_000 });
      await shoot(page, "1-bid", size, language);

      const trick = page.locator(isPhone(size) ? ".mpmTrickTile" : ".playedTileWithLabel");
      await playTo(page, trick.nth(2), 120_000);
      await shoot(page, "2-trick", size, language);
      await playTo(page, page.locator(".summaryDialog table"), 200_000);
      const faces = (rows: string) => page.locator(rows).evaluateAll((all) => all.map((row) => row.querySelector(".resultFace")?.getAttribute("src")?.split("/").at(-1)));
      expect((await faces(".summaryDialog tbody tr")).slice(1)).toEqual(BOSSES.map(({ face }) => `${face}-face.webp`));
      await shoot(page, "3-round", size, language);
      expect(await cutIn(page, ".summaryDialog")).toEqual([]);
      await page.locator(".summaryDialog .primaryButton").click();
      await expect(page.locator(".finalScores")).toBeVisible({ timeout: 10_000 });
      expect((await page.locator(".finalScores dt").allTextContents()).sort()).toEqual(["Marta", ...namesIn(language)].sort());
      expect((await faces(".finalScores > div")).filter((face) => face?.endsWith("-face.webp"))).toHaveLength(3);
      await page.waitForTimeout(400);
      await shoot(page, "4-end", size, language);
      expect(await cutIn(page, ".summaryDialog")).toEqual([]);
      // The game is over: there is nothing left to ask about, by the button or by the browser's Back.
      if (isPhone(size)) await page.goBack();
      else await page.locator(".summaryDialog .primaryButton").click();
      await expect(arena(page)).toBeVisible();
      await expect(page.locator(".gameShell, .exitDialog")).toHaveCount(0);
    });

/** What in a window is wider than its room, or off the screen. */
const cutIn = (page: Page, selector: string): Promise<string[]> =>
  page.locator(selector).last().evaluate((dialog) =>
    [dialog, ...dialog.querySelectorAll<HTMLElement>("table, td, th, dt, dd, dl > div, button")].flatMap((part) => {
      const box = part.getBoundingClientRect();
      const off = box.left < -0.5 || box.right > window.innerWidth + 0.5;
      return off || part.scrollWidth > part.clientWidth + 1 ? [`${part.tagName}: ${part.textContent!.slice(0, 40)}`] : [];
    })
  );

for (const size of [COMPUTER, PHONE])
  test(`a boss's name fits in every language wherever the table writes it (${size.width}px)`, async ({ page }) => {
    await openArena(page, size);
    await startGame(page);
    const everywhere = isPhone(size) ? [".mpmSummaryNameText"] : [".profileName", ".scorePlayerName > span"];
    for (const { code } of locales) {
      for (const place of everywhere) {
        // As it is written while the boss is to play: that is the widest.
        const cut = await page.locator(place).evaluateAll((elements, names) =>
          elements.flatMap((element) =>
            names.filter((name) => {
              const { textContent, classList } = element;
              const wasActive = classList.contains("activeName");
              element.textContent = name;
              if (element.matches(".profileName")) classList.add("activeName");
              const holder = element.matches(".scorePlayerName > span") ? element.parentElement! : element;
              const isCut = holder.scrollWidth > holder.clientWidth;
              element.textContent = textContent;
              classList.toggle("activeName", wasActive);
              return isCut;
            })
          ), namesIn(code));
        expect(cut, `${code}, ${place}`).toEqual([]);
      }
    }
  });

test("the browser's Back asks before it leaves a game against the bosses, as often as it is pressed, and leads to the arena", async ({ page }) => {
  await openArena(page, PHONE);
  await page.goto("/");
  await page.locator("[data-boss-branch]:visible").click();
  await startGame(page);
  const exit = page.locator(".exitDialog");
  const points = page.locator(".mpmSummary");
  await expect(question(page)).toBeVisible({ timeout: 60_000 });
  const before = await points.innerText();
  // Once, and then twice in a row, each time to stay.
  for (const presses of [1, 2]) {
    for (let press = 0; press < presses; press += 1) {
      await page.goBack();
      await expect(exit).toBeVisible();
      await expect.poll(() => page.evaluate(() => (history.state as { bossGame?: boolean } | null)?.bossGame)).toBe(true);
    }
    await expect(exit).toHaveCount(1);
    await exit.getByRole("button", { name: "Cancel" }).click();
    await expect(exit).toHaveCount(0);
    expect(await points.innerText()).toBe(before);
  }
  // The game goes on from where it was.
  await question(page).click();
  await expect(page.locator(".bidDialog")).toHaveCount(0);

  await page.goBack();
  await exit.getByRole("button", { name: "Exit" }).click();
  await expect(arena(page)).toBeVisible();
  await expect(page.locator(".gameShell")).toHaveCount(0);
  await page.goBack();
  await expect(arena(page)).toHaveCount(0);
  await expect(page.locator("[data-boss-branch]:visible")).toBeVisible();

  // Loaded again in the middle of a game, the page is the arena, one step from the lobby as ever.
  await page.locator("[data-boss-branch]:visible").click();
  await startGame(page);
  await page.reload();
  await expect(arena(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (history.state as { bossGame?: boolean } | null)?.bossGame)).toBeUndefined();
  await page.goBack();
  await expect(arena(page)).toHaveCount(0);
});

test("the table of a plain game's round keeps inside its window beside the longest name, and its points can be read", async ({ page }) => {
  test.setTimeout(240_000);
  await openArena(page, PHONE, "en", "Long_Name_Of_20_Char");
  await page.goto("/");
  await page.locator(".compactPlayButton:visible").click();
  await expect(page.locator(".mpmProfileWrap")).toHaveCount(4);
  await playTo(page, page.locator(".summaryDialog table"), 200_000);
  const points = page.locator(".summaryDialog td.positive").first();
  await expect(points).toBeVisible();
  for (const size of [SMALL_PHONE, PHONE]) {
    await page.setViewportSize(size);
    expect(await cutIn(page, ".summaryDialog"), `${size.width}px`).toEqual([]);
    await shoot(page, "5-plain-round", size, "en");
  }
  const contrast = await points.evaluate((cell) => {
    const light = (color: string): number => {
      const [r, g, b] = color.match(/[\d.]+/gu)!.slice(0, 3).map((part) => {
        const share = Number(part) / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [words, ground] = [getComputedStyle(cell).color, getComputedStyle(cell.closest("table")!).backgroundColor].map(light) as [number, number];
    return (Math.max(words, ground) + 0.05) / (Math.min(words, ground) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
});
