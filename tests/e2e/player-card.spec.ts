import { TROPHY_IDS } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { serverPort } from "./ports";

// The player's own card, opened from the profile: its measures, that everything on it is
// seen and nothing is cut off from a big screen to the narrowest phone, in two languages,
// whatever is worn, and that the keyboard reaches and leaves it. What it shows and how it
// is changed is told by the client's own tests. The server is played by the test.

/** A folder to also write pictures to. */
const shots = process.env.CARD_SHOTS_DIR;

const SIZES = [
  { width: 1920, height: 1080, card: 480 },
  { width: 1366, height: 768, card: 480 },
  { width: 390, height: 844, card: 366 },
  { width: 320, height: 568, card: 296 }
] as const;
const KEY = "0123456789abcdef0123456789abcdef";
const LONG = "Long_Name_Of_20_Char";
const WORN = { banner: "banner.highroller", frame: "frame.royal-velvet", plate: "plate.gold", title: "title.trump-hunter" };
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};
const WORDS = {
  en: { open: "My player card", empty: "Empty", none: "No trophies yet", hidden: "This player keeps their stats private", failed: "This profile didn't load.", patron: "Patron" },
  lv: { open: "Mana spēlētāja kartīte", empty: "Tukša", none: "Vēl nav trofeju", hidden: "Šī spēlētāja statistika ir privāta", failed: "Šo profilu neizdevās ielādēt.", patron: "Mecenāts" }
} as const;

/** What the server keeps of the account. */
interface Account {
  username: string;
  loadout: Record<string, string>;
  publicStats: boolean;
  showcase: string[] | null;
  readonly earned: readonly string[];
  /** Gave to the cup that is on. */
  readonly patron?: true | undefined;
  /** The step of the Domino Tree. */
  readonly tree?: number;
  readonly stats: { readonly wins: number; readonly winRate: number; readonly games: number; readonly classicWins: number };
  /** The card's answer is an error. */
  broken: boolean;
}

const EMPTY: Account = { username: "Jana", loadout: {}, publicStats: true, showcase: null, earned: [], stats: { wins: 0, winRate: 0, games: 0, classicWins: 0 }, broken: false };
const FULL: Account = { ...EMPTY, username: "Marta", loadout: WORN, earned: TROPHY_IDS, patron: true, stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 } };
const SOME = TROPHY_IDS.filter((_, at) => at < 2);

function answerOf(asked: string, account: Account, language: string): unknown {
  const { username, loadout, publicStats, showcase, earned, stats, patron, tree } = account;
  switch (asked) {
    case "/auth/me":
      return { user: { id: "card-e2e", publicKey: KEY, username, avatar: "avatar-02" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language };
    case "/store/owned":
      return { owned: Object.values(loadout) };
    case "/store/loadout":
      return { loadout, public: loadout, saved: true };
    case "/profile/me":
      return account.broken ? undefined : { publicStats, showcase, earned };
    case `/profile/${KEY}`:
      return account.broken ? undefined : { username, avatar: "avatar-02", loadout, trophies: showcase ?? earned, ...(patron ? { patron } : {}), ...(tree ? { tree } : {}), ...(publicStats ? { stats } : {}) };
    default:
      return undefined;
  }
}

async function openProfile(page: Page, size: { readonly width: number; readonly height: number }, account: Account, language: keyof typeof WORDS = "en"): Promise<Locator> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "card-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const path = new URL(request.url()).pathname;
      if (path === "/profile/me" && request.method() === "PUT") Object.assign(account, request.postDataJSON());
      const answer = answerOf(path, account, language);
      return route.fulfill({ status: answer === undefined ? 500 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "x" }) });
    }
  );
  await page.goto("/");
  const profile = page.locator(".authDialog");
  await expect(async () => {
    if (!(await profile.isVisible())) await page.locator(".lobbyProfile").click({ timeout: 1_000 });
    await expect(profile).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  return profile;
}

async function openCard(page: Page, size: { readonly width: number; readonly height: number }, account: Account, language: keyof typeof WORDS = "en"): Promise<Locator> {
  const profile = await openProfile(page, size, account, language);
  const opener = profile.getByRole("button", { name: WORDS[language].open });
  await expect(opener).toBeInViewport({ ratio: 0.99 });
  await shoot(page, `profile-${language}`, size);
  await opener.click();
  const card = page.locator(".playerCardDialog");
  await expect(card.locator(account.broken ? ".cardFailed" : ".cardHead")).toBeVisible();
  await card.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  await card.locator("img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
  return card;
}

async function shoot(page: Page, name: string, { width }: { readonly width: number }): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** What reaches past the card's sides, or is wider than the box it is written in. */
function cutOff(card: Locator): Promise<string[]> {
  return card.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("h2, p, button, img, span, dt, dd, li")].flatMap((part) => {
      if (part.closest(".gSwitch, .srOnly") !== null) return [];
      const box = part.getBoundingClientRect();
      const outside = box.left < edge.left - 0.5 || box.right > edge.right + 0.5;
      return outside || part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline" ? [`${part.tagName}.${part.className}: ${part.textContent}`] : [];
    });
  });
}

for (const size of SIZES) {
  for (const language of ["en", "lv"] as const) {
    const words = WORDS[language];

    test(`the card has its size and shows all of itself (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const account = { ...FULL };
      const card = await openCard(page, size, account, language);
      await expect(card.getByRole("img", { name: words.patron })).toBeVisible();
      const box = (await card.boundingBox())!;
      expect(box.width).toBeCloseTo(size.card, 0);
      expect(box.x).toBeCloseTo((size.width - box.width) / 2, 0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      await expect(card.getByRole("listitem")).toHaveCount(TROPHY_IDS.length);
      expect(await cutOff(card)).toEqual([]);
      const scroller = card.locator(".playerCard");
      expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      expect(await scroller.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
      await shoot(page, `full-${language}`, size);
      await card.getByRole("switch").scrollIntoViewIfNeeded();
      await expect(card.getByRole("switch")).toBeInViewport();
      if (size.height <= 600) await shoot(page, `full-end-${language}`, size);
      await expect(card.getByRole("button").first()).toBeInViewport({ ratio: 1 });

      await card.getByRole("switch").click({ force: true });
      await expect(card.getByText(words.hidden)).toBeVisible();
      await expect.poll(() => account.publicStats).toBe(false);
      expect(await cutOff(card)).toEqual([]);
      await shoot(page, `private-${language}`, size);
    });

    test(`the card of a new player, and of one with a long name (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const account = { ...EMPTY };
      const card = await openCard(page, size, account, language);
      await expect(card.getByText(words.none)).toBeVisible();
      await expect(card.getByRole("button", { name: words.empty })).toHaveCount(TROPHY_IDS.length);
      expect(await cutOff(card)).toEqual([]);
      await shoot(page, `empty-${language}`, size);

      Object.assign(account, { username: LONG, loadout: { ...WORN, title: "title.tile-alchemist", plate: "plate.aurora", banner: "banner.vault" } });
      await page.reload();
      await openCard(page, size, account, language);
      await expect(card.getByRole("heading")).toHaveText(LONG);
      expect(await cutOff(card)).toEqual([]);
      // The name stands under the banner, whatever picture that is.
      const [name, banner] = await Promise.all([card.getByRole("heading").boundingBox(), card.locator(".cardBanner").boundingBox()]);
      expect(name!.y).toBeGreaterThanOrEqual(banner!.y + banner!.height);
      await shoot(page, `long-${language}`, size);
    });

    test(`all the trophies, and what those not earned take (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const account: Account = { ...FULL, earned: SOME, showcase: [SOME[1]!] };
      const card = await openCard(page, size, account, language);
      await card.getByRole("listitem").nth(3).getByRole("button").click();
      await expect(card.getByRole("button", { disabled: true })).toHaveCount(TROPHY_IDS.length - SOME.length);
      expect(await cutOff(card)).toEqual([]);
      await card.getByRole("button", { name: "Cup Champion" }).click();
      await expect.poll(() => account.showcase).toEqual([SOME[1], SOME[0]]);
      await shoot(page, `trophies-${language}`, size);
      const back = card.getByRole("button", { name: "OK" });
      await back.click();
      await expect(card.getByRole("listitem").nth(1)).toHaveText("Cup Champion");
    });

    test(`a card that did not load (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const account = { ...FULL, broken: true };
      const card = await openCard(page, size, account, language);
      await expect(card.getByRole("alert")).toContainText(words.failed);
      expect(await cutOff(card)).toEqual([]);
      await shoot(page, `failed-${language}`, size);
      account.broken = false;
      await card.getByRole("alert").getByRole("button").click();
      await expect(card.getByRole("heading")).toHaveText("Marta");
      expect(await card.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    });
  }
}

const TREES = [
  { tree: 5, name: "Domino Tree: Star Tree", part: 1 },
  { tree: 1, name: "Domino Tree: Seedling", part: 0.5 }
] as const;

/** The most common narrow phone: wide enough for the card's larger measures. */
const NARROW = { width: 360, height: 800 } as const;

for (const size of [...SIZES, NARROW])
  for (const { tree, name, part } of TREES)
    test(`the tree stands beside the longest name and a bought title, over neither (${size.width}x${size.height}, step ${tree})`, async ({ page }) => {
      const card = await openCard(page, size, { ...FULL, username: LONG, loadout: { ...WORN, title: "title.tile-alchemist" }, tree });
      const picture = card.getByRole("img", { name });
      await shoot(page, `tree-${tree}`, size);
      const boxes = async (...parts: readonly Locator[]) => (await Promise.all(parts.map((each) => each.boundingBox()))).map((box) => ({ ...box!, right: box!.x + box!.width, bottom: box!.y + box!.height }));
      const [stands, avatar, line, title, close, trophies, whole] = await boxes(
        picture, card.locator(".cardPerson .lobbyProfileAvatarWrap"), card.locator(".cardNameLine"), card.locator(".cardTitle"),
        card.getByRole("button", { name: "Close" }), card.locator(".cardTrophies"), card
      );
      expect(stands!.height).toBeCloseTo((size.width <= 480 ? 104 : 126) * part, 0);
      expect(stands!.bottom).toBeCloseTo(avatar!.bottom, 0);
      expect(avatar!.width).toBeCloseTo(avatar!.height, 0);
      expect(stands!.right).toBeLessThan(whole!.right);
      expect(stands!.y).toBeGreaterThanOrEqual(close!.bottom);
      expect(stands!.bottom).toBeLessThanOrEqual(trophies!.y);
      for (const words of [line!, title!]) {
        expect(words.x).toBeGreaterThan(avatar!.right);
        expect(words.right).toBeLessThan(stands!.x);
      }
      // The narrowest phone ends it in "…", as it does a long name.
      if (size.width >= 360) expect(await card.locator(".cardTitle").evaluate((element) => element.scrollWidth - element.clientWidth), "all of the title is read").toBeLessThanOrEqual(0);
      await expect(card.getByRole("img", { name: "Patron" })).toBeVisible();

      await card.getByRole("listitem").first().getByRole("button").click();
      await shoot(page, `tree-trophies-${tree}`, size);
      // There the banner is lower, for the whole list to be seen: no room for a tree under the way out.
      if (size.width < 360) return expect(picture).toHaveCount(0);
      const [crown, way] = await boxes(picture, card.getByRole("button", { name: "Close" }));
      expect(crown!.y).toBeGreaterThanOrEqual(way!.bottom);
    });

// Common names, not the longest: these are whole beside any tree.
const NEIGHBOURS = [
  { username: "Marta", patron: true },
  { username: "Aleksandra", patron: undefined }
] as const;

for (const size of [NARROW, SIZES[2]])
  for (const { username, patron } of NEIGHBOURS)
    test(`on a phone the tree is higher with every step, and ${username} on a plate${patron ? " with the seal" : ""} is read beside it (${size.width}x${size.height})`, async ({ page }) => {
      const account: Account = { ...FULL, username, patron, loadout: { ...WORN, title: "title.tile-alchemist" } };
      const heights: number[] = [];
      for (const tree of [1, 2, 3, 4, 5]) {
        Object.assign(account, { tree });
        const card = await openCard(page, size, account);
        const { width, height } = (await card.locator(".cardTree").boundingBox())!;
        expect(width).toBeLessThanOrEqual(92);
        expect.soft(await cutOff(card), `step ${tree}`).toEqual([]);
        await shoot(page, `beside-${username}-${tree}`, size);
        heights.push(Math.round(height));
      }
      expect(heights).toEqual([52, 75, 87, 97, 104]);
    });

test("the keyboard opens the card, stays on it, and goes back the way it came", async ({ page }) => {
  await openProfile(page, SIZES[1], { ...FULL });
  const card = page.locator(".playerCardDialog");
  const opener = page.getByRole("button", { name: "My player card" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(card.getByRole("switch")).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(card.getByRole("switch")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  const first = card.getByRole("listitem").first().getByRole("button");
  await expect(first).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Cup Champion", pressed: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".authDialog")).toHaveCount(0);
  await expect(page.locator(".lobbyProfile")).toBeFocused();
});

test.describe("on a dense screen", () => {
  test.use({ deviceScaleFactor: 2 });

  for (const size of SIZES.slice(1, 3))
    test(`no picture is drawn larger than it is (${size.width}x${size.height})`, async ({ page }) => {
      const card = await openCard(page, size, { ...FULL });
      const enlarged = await card.locator("img").evaluateAll((images) =>
        images.flatMap((each) => {
          const image = each as HTMLImageElement;
          if (image.currentSrc.endsWith(".svg")) return [];
          const { width, height } = image.getBoundingClientRect();
          const times = 2 * Math.max(width / image.naturalWidth, height / image.naturalHeight);
          // The banners are 800 px wide: a computer's card would need 960.
          if (image.closest(".cardBanner") !== null && width > 400) return [];
          return times > 1.001 ? [`${image.currentSrc.split("/").at(-1)} ${times.toFixed(2)}`] : [];
        })
      );
      expect(enlarged).toEqual([]);
      await shoot(page, "dense", size);
    });
});
