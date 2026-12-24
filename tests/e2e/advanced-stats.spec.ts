import type { AdvancedStats } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { locales } from "../../apps/web/lib/i18n";
import { serverPort } from "./ports";

// The advanced statistics in the profile: from a big screen to the narrowest phone nothing is
// cut off or reaches past the window, in the languages with the longest words too, and the chart
// can be read by finger and by keyboard. What the numbers are is told by the client's and the
// server's own tests. The server is played by the test.

/** A folder to also write pictures to. */
const shots = process.env.LAB_SHOTS_DIR;

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
] as const;
const PHONES = [{ width: 320, height: 568 }, { width: 360, height: 740 }, { width: 390, height: 844 }] as const;
interface Size {
  readonly width: number;
  readonly height: number;
}
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Monday 21 December 2026. */
const THIS_WEEK = Date.UTC(2026, 11, 21);

/** `weeks`: games and wins of single player and multiplayer, the oldest of the twelve first. */
function statsOf(weeks: readonly (readonly [number, number, number, number])[], bids: readonly (readonly [number, number])[], bots: readonly (readonly [number, number])[]): AdvancedStats {
  const counted = (scale: number) => Array.from({ length: 8 }, (_, bid) => ({ played: Math.round((bids[bid]?.[0] ?? 0) * scale), made: Math.round((bids[bid]?.[1] ?? 0) * scale) }));
  const against = (kind: number) => ({ games: bots[kind]?.[0] ?? 0, wins: bots[kind]?.[1] ?? 0 });
  return {
    bids: { sp: counted(1), mp: counted(0.25) },
    weeks: Array.from({ length: 12 }, (_, i) => {
      const [games, wins, mpGames, mpWins] = weeks[i] ?? [0, 0, 0, 0];
      return { start: THIS_WEEK - (11 - i) * WEEK, sp: { games, wins }, mp: { games: mpGames, wins: mpWins } };
    }),
    bots: { medium: against(0), hard: against(1), epic: against(2), bosses: against(3) }
  };
}

const NONE = [0, 0, 0, 0] as const;
const FULL = statsOf(
  [[14, 5, 3, 1], [18, 7, 4, 1], [9, 2, 2, 1], [22, 10, 5, 2], [16, 7, 3, 0], [2, 2, 0, 0], NONE, [19, 9, 6, 2], [24, 11, 4, 2], [21, 11, 5, 3], [26, 13, 6, 3], [12, 7, 3, 2]],
  [[1412, 1243], [961, 682], [740, 429], [380, 171], [96, 31], [23, 5], [6, 1], [0, 0]],
  [[1240, 769], [612, 269], [188, 58], [34, 6]]
);
const LITTLE = statsOf([NONE, NONE, NONE, NONE, NONE, NONE, NONE, [3, 1, 0, 0], NONE, NONE, [4, 2, 1, 1], [1, 1, 0, 0]], [[14, 11], [22, 15], [9, 4], [3, 0]], [[7, 3], [1, 1]]);
const ONE = statsOf([NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, [3, 2, 0, 0]], [[4, 3], [6, 4], [2, 1]], [[3, 2]]);
const NOTHING = statsOf([], [], []);
const FREE = {
  bidAccuracy: { met: 2562, exceeded: 402, missed: 654 },
  spByDifficulty: { medium: { p1: 402, p2: 367, p3: 260, p4: 211 }, hard: { p1: 140, p2: 129, p3: 180, p4: 163 }, epic: { p1: 34, p2: 30, p3: 72, p4: 86 } },
  mpPlacement: { p1: 9, p2: 8, p3: 12, p4: 12 }
};

/** `null`: the account does not own them. */
async function openStatistics(page: Page, size: Size, stats: AdvancedStats | null, language = "en"): Promise<Locator> {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "lab-e2e-token"));
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "lab-e2e", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" }, stats: { wins: 17, losses: 24, gamesPlayed: 41 }, rankBadge: null, balance: 500, language },
    "/store/owned": { owned: stats === null ? [] : ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst", "bot.sage.grandmaster-lab"] },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
    "/stats": FREE,
    "/stats/advanced": stats ?? undefined,
    "/review/recent": { games: [] }
  };
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const answer = answers[new URL(request.url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/");
  const profile = page.locator(".authDialog");
  await expect(async () => {
    if (!(await profile.isVisible())) await page.locator(".lobbyProfile").click({ timeout: 1_000 });
    await expect(profile).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await profile.getByRole("tab").nth(2).click();
  const lab = profile.locator(".lab");
  await expect(lab.locator(stats === null ? ".labOffer" : ".labTable").first()).toBeVisible();
  await lab.evaluate((element) => element.scrollIntoView({ block: "start" }));
  return lab;
}

async function shoot(page: Page, name: string, { width }: { readonly width: number }): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** What is wider than its place, or reaches past the sides of the part. */
function cutOff(lab: Locator): Promise<string[]> {
  return lab.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("h3, h4, p, button, th, td, span, svg")].flatMap((part) => {
      if (part.closest(".srOnly") !== null || part.textContent === "") return [];
      const range = document.createRange();
      range.selectNodeContents(part);
      const box = range.getBoundingClientRect();
      const cell = part.closest("th, td")?.getBoundingClientRect() ?? edge;
      const outside = Math.min(cell.left, edge.left) > box.left + 1 || box.right > edge.right + 1 || (box.width > 0 && box.right > cell.right + 1);
      return outside ? [`${part.tagName}.${part.className}: ${part.textContent}`] : [];
    });
  });
}

for (const size of SIZES) {
  for (const language of process.env.LAB_LANGUAGES?.split(",") ?? ["en", "lv", "uk", "hu", "fi"]) {
    test(`everything is seen and nothing is cut off: ${size.width}, ${language}`, async ({ page }) => {
      const lab = await openStatistics(page, size, FULL, language);
      await shoot(page, `full-${language}`, size);
      expect(await cutOff(lab)).toEqual([]);
      const chart = lab.locator(".labChart");
      await chart.scrollIntoViewIfNeeded();
      const dates = await lab.locator(".labDates span:visible").evaluateAll((all) => all.map((each) => each.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
      for (const [i, date] of dates.entries()) if (i > 0) expect(date.left, "the dates stand apart").toBeGreaterThan(dates[i - 1]!.right + 4);
      await lab.evaluate((element) => element.scrollIntoView({ block: "end" }));
      await shoot(page, `full-end-${language}`, size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling").toBe(true);
    });
  }

  test(`little, one week, nothing, and not owned: ${size.width}`, async ({ page }) => {
    for (const [name, stats] of [["little", LITTLE], ["one", ONE], ["nothing", NOTHING], ["offer", null]] as const) {
      for (const language of ["en", "lv"] as const) {
        await page.unrouteAll();
        const lab = await openStatistics(page, size, stats, language);
        expect(await cutOff(lab), name).toEqual([]);
        await shoot(page, `${name}-${language}`, size);
        await expect(lab.locator(".labChart")).toHaveCount(name === "little" ? 1 : 0);
        await lab.evaluate((element) => element.scrollIntoView({ block: "end" }));
        await shoot(page, `${name}-end-${language}`, size);
      }
    }
  });
}

test("the three tabs keep clear of the way out and of each other, each on one line, in every language", async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  for (const { code } of locales) {
    await page.unrouteAll();
    await openStatistics(page, SIZES[3], NOTHING, code);
    for (const size of [...PHONES, SIZES[1]]) {
      await page.setViewportSize(size);
      const seen = await tabsOf(page);
      if (size.width === 1366) {
        // As it was before the phones' rules: a big screen is not to notice them.
        expect(seen.style, code).toEqual({ size: "15px", padding: "7px 14px", gap: "8px" });
        continue;
      }
      problems.push(...seen.problems.map((problem) => `${code} ${size.width}: ${problem}`));
      for (const tab of [0, 1, 2]) {
        await page.locator(".authDialog").getByRole("tab").nth(tab).click();
        problems.push(...(await tabsOf(page)).problems.map((problem) => `${code} ${size.width}, tab ${tab}: ${problem}`));
      }
      await shoot(page, `tabs-${code}`, size);
    }
  }
  expect(problems).toEqual([]);
});

/** How the row of tabs is laid out, and what is wrong with it. */
function tabsOf(page: Page): Promise<{ readonly problems: string[]; readonly style: { readonly size: string; readonly padding: string; readonly gap: string } }> {
  return page.locator(".authDialog").evaluate((dialog) => {
    const row = dialog.querySelector<HTMLElement>(".settingsTabs")!;
    const tabs = [...row.querySelectorAll<HTMLElement>("[role=tab]")];
    const wayOut = dialog.querySelector(".settingsCloseButton")!.getBoundingClientRect();
    const boxes = tabs.map((tab) => tab.getBoundingClientRect());
    const problems = tabs.flatMap((tab, i) => {
      const box = boxes[i]!;
      const next = boxes[i + 1]?.left ?? wayOut.left;
      return [
        ...(box.right > next + 0.5 ? [`${tab.textContent} reaches what follows it`] : []),
        ...(Math.abs(box.top - boxes[0]!.top) > 1 ? [`${tab.textContent} is on another line`] : []),
        ...(tab.scrollWidth > tab.clientWidth ? [`${tab.textContent} is cut`] : [])
      ];
    });
    if (row.scrollWidth > row.clientWidth) problems.push("the row scrolls");
    const { fontSize, padding } = getComputedStyle(tabs[0]!);
    return { problems, style: { size: fontSize, padding, gap: getComputedStyle(row).columnGap } };
  });
}

test("a finger on the drawing and the arrow keys read out a week", async ({ page }) => {
  const lab = await openStatistics(page, SIZES[2], FULL);
  const readout = lab.locator(".labReadout");
  await expect(readout).toContainText("60%");
  await lab.locator(".labChart").scrollIntoViewIfNeeded();
  const strip = (await lab.locator(".labWeeks button").nth(6).boundingBox())!;
  await page.mouse.click(strip.x + strip.width / 2, strip.y + strip.height / 2);
  await expect(readout).toContainText("No games");
  await page.keyboard.press("ArrowRight");
  await expect(readout).toContainText("Games: 25");
  await page.keyboard.press("End");
  await expect(readout).toContainText("60%");
  await shoot(page, "keyboard", SIZES[2]);
});

test("the dates have no English in them in a language the browser has no month names for", async ({ page }) => {
  const lab = await openStatistics(page, SIZES[1], FULL, "be");
  await expect(lab.locator(".labDates")).toHaveText(/12\.10.*16\.11.*21\.12/u);
  await expect(lab.locator(".labReadout")).toHaveText(/21\.12 . 27\.12/u);
});

test("the switch changes the first two parts, and the row for who does not own them opens the Advisor", async ({ page }) => {
  const lab = await openStatistics(page, SIZES[1], FULL);
  for (const [name, percent] of [["Single Player", "58%"], ["Multiplayer", "67%"]] as const) {
    await lab.getByRole("button", { name }).click();
    await expect(lab.locator(".labReadout")).toContainText(percent);
    await shoot(page, `scope-${name === "Multiplayer" ? "mp" : "sp"}`, SIZES[1]);
  }
  await page.unrouteAll();
  const offer = await openStatistics(page, SIZES[1], null);
  await offer.getByRole("button").click();
  await expect(page.locator(".storeDialog").getByRole("tab", { name: "Advisor" })).toHaveAttribute("aria-selected", "true");
});

/** The contrast of `colour` with the lightest spot that lies under the numbers. */
async function leastContrast(page: Page, lab: Locator, colours: readonly string[]): Promise<number[]> {
  const body = (await page.locator(".authDialogBody").boundingBox())!;
  await lab.evaluate((element) => element.parentElement!.style.setProperty("visibility", "hidden"));
  const ground = (await page.screenshot({ clip: body })).toString("base64");
  await lab.evaluate((element) => element.parentElement!.style.removeProperty("visibility"));
  return page.evaluate(
    async ([picture, asked]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const light = (data: Uint8ClampedArray, at: number): number =>
        [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
          const value = data[at + i]! / 255;
          return sum + share * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
        }, 0);
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let lightest = 0;
      for (let at = 0; at < data.length; at += 4) lightest = Math.max(lightest, light(data, at));
      return asked.map((colour) => {
        context.fillStyle = colour;
        context.fillRect(0, 0, 1, 1);
        return (light(context.getImageData(0, 0, 1, 1).data, 0) + 0.05) / (lightest + 0.05);
      });
    },
    [ground, colours] as const
  );
}

test("the line and the words stand out from what shows through the window, in both games' colours", async ({ page }) => {
  for (const size of [SIZES[0], SIZES[1], SIZES[2]]) {
    await page.unrouteAll();
    const lab = await openStatistics(page, size, FULL);
    const colour = (part: string, property: "color" | "stroke") => lab.locator(part).first().evaluate((element, name) => getComputedStyle(element)[name], property);
    const [quiet, plain, line, pink] = await leastContrast(page, lab, [await colour(".labNote", "color"), await colour(".labHeading", "color"), await colour(".labLine", "stroke"), "#ff5fd6"]);
    if (process.env.LAB_LOOK !== undefined) console.log(size.width, quiet, plain, line, pink);
    expect(quiet).toBeGreaterThan(4.5);
    expect(plain).toBeGreaterThan(4.5);
    expect(line).toBeGreaterThan(3);
    expect(pink).toBeGreaterThan(3);
  }
});
