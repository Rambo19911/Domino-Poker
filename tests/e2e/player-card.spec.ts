import { TROPHY_IDS, type league, type TeamOnCard } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DEFAULT_GLASS_SETTINGS, glassCss, withPreset } from "../../apps/web/lib/glass/settings";
import { locales } from "../../apps/web/lib/i18n";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { SCENE_LOOKS } from "../../apps/web/lib/theme";
import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { serverPort } from "./ports";
import { readings } from "./readable";
import { openRoomTable } from "./room-table";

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
/** Of the account's own link. */
const CODE = "K7QM2X";
const LONG = "Long_Name_Of_20_Char";
/** As wide as a name can be. */
const WIDE = "W".repeat(20);
const TEAM: TeamOnCard = { name: "Night Owls", tag: "OWL", crest: "1-11-1-1-2-1-v1" };
/** As wide as the name of a team and its tag can be. */
const WIDE_TEAM: TeamOnCard = { ...TEAM, name: "WWWWWWWWW WWWWWWWWWW", tag: "WWWW" };
/** A shield as wide and as high as the widest crest is in its picture. */
const CREST = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M4 4H96V60Q96 84 50 97Q4 84 4 60Z" fill="#2459bd"/></svg>';
const WORN = { banner: "banner.highroller", frame: "frame.royal-velvet", plate: "plate.gold", title: "title.trump-hunter" };
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};
const WORDS = {
  en: { open: "My player card", share: "Share your link", empty: "Empty", none: "No trophies yet", hidden: "This player keeps their stats private", failed: "This profile didn't load.", patron: "Patron" },
  lv: { open: "Mana spēlētāja kartīte", share: "Dalīties ar saiti", empty: "Tukša", none: "Vēl nav trofeju", hidden: "Šī spēlētāja statistika ir privāta", failed: "Šo profilu neizdevās ielādēt.", patron: "Mecenāts" }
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
  readonly team?: TeamOnCard | undefined;
  /** What every account is told of the player and the league. */
  readonly league?: league.LeaguePlayerCard;
  readonly stats: { readonly wins: number; readonly winRate: number; readonly games: number; readonly classicWins: number };
  /** The card's answer is an error. */
  broken: boolean;
}

const MONDAY = Date.UTC(2026, 9, 12);
/** The rating after each week; null: a week in which nothing moved it. */
const weeksOf = (ratings: readonly (number | null)[]) => ratings.flatMap((rating, nr) => (rating === null ? [] : [{ week: new Date(MONDAY + nr * 7 * 86_400_000).toISOString().slice(0, 10).replaceAll("-", ""), rating }]));
const inLeague = (ratings: readonly (number | null)[], level = 7, bestLevel = 9): league.LeaguePlayerCard => ({ league: { level, bestLevel }, rating: { now: ratings.at(-1)!, weeks: weeksOf(ratings) } });
const TWELVE = [1012, 1030, 1024, 1051, 1078, 1070, 1102, 1131, 1124, 1156, 1168, 1184];
/** The rating's line in each of its forms. */
const LINES = { twelve: TWELVE, one: [1016], hole: [1012, 1030, 1024, null, null, 1070, null, 1131, 1124, 1156, 1168, 1184], falling: [1184, 1150, 1149, 1120] };

const EMPTY: Account = { username: "Jana", loadout: {}, publicStats: true, showcase: null, earned: [], stats: { wins: 0, winRate: 0, games: 0, classicWins: 0 }, broken: false };
const FULL: Account = { ...EMPTY, username: "Marta", loadout: WORN, earned: TROPHY_IDS, patron: true, team: TEAM, league: inLeague(TWELVE, 10, 10), stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 } };
const SOME = TROPHY_IDS.filter((_, at) => at < 2);

function answerOf(asked: string, account: Account, language: string): unknown {
  const { username, loadout, publicStats, showcase, earned, stats, patron, tree, team, league } = account;
  switch (asked) {
    case "/auth/me":
      return { user: { id: "card-e2e", publicKey: KEY, username, avatar: "avatar-02" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language };
    case "/store/owned":
      return { owned: Object.values(loadout) };
    case "/store/loadout":
      return { loadout, public: loadout, saved: true };
    case "/friends":
      return { friends: [], asked: [], asking: [], blocked: [], code: CODE };
    case "/profile/me":
      return account.broken ? undefined : { publicStats, showcase, earned };
    case `/profile/${KEY}`:
      return account.broken ? undefined : { username, avatar: "avatar-02", loadout, trophies: showcase ?? earned, ...(patron ? { patron } : {}), ...(tree ? { tree } : {}), ...(team ? { team } : {}), ...(publicStats ? { stats } : {}) };
    case `/league/player/${KEY}`:
      return league ?? { league: null, rating: null };
    default:
      return undefined;
  }
}

async function openProfile(page: Page, size: { readonly width: number; readonly height: number }, account: Account, language: keyof typeof WORDS = "en"): Promise<Locator> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "card-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    async (route) => {
      if (account.broken) account.broken = !(await isMended(page));
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/teams/crest/")) return route.fulfill({ headers: CORS, contentType: "image/svg+xml", body: CREST });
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

/** The lobby asks for the card by itself too: the server answers again from the press on "Try again" on, and not before it. */
const mendWithPress = (page: Page): Promise<void> =>
  page.evaluate(() => document.addEventListener("click", ({ target }) => {
    if ((target as Element).closest(".cardFailed button") !== null) document.documentElement.dataset.mended = "";
  }, true));
const isMended = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.dataset.mended !== undefined);

async function openCard(page: Page, size: { readonly width: number; readonly height: number }, account: Account, language: keyof typeof WORDS = "en"): Promise<Locator> {
  const profile = await openProfile(page, size, account, language);
  const opener = profile.getByRole("button", { name: WORDS[language].open });
  await expect(opener).toBeInViewport({ ratio: 0.99 });
  await shoot(page, `profile-${language}`, size);
  await opener.click();
  const card = page.locator(".playerCardDialog");
  // While it loads a head stands there too, and is drawn anew with the answer.
  await expect(card.locator(account.broken ? ".cardFailed" : ".playerCard[aria-busy='false'] .cardHead")).toBeVisible();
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
      if (part.closest(".gSwitch, .srOnly") !== null || part.getClientRects().length === 0) return [];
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
      await expect(card.locator(".cardLeague")).toBeVisible({ visible: size.width > 359 });
      expect(await cutOff(card)).toEqual([]);
      const scroller = card.locator(".playerCard");
      expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      expect(await scroller.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
      // With all of that the own link still has its place, large enough for a finger. There is nothing else to do with oneself.
      const share = card.locator(".cardActions").getByRole("button");
      await expect(share).toHaveText(words.share);
      await expect(share).toBeInViewport({ ratio: 1 });
      expect((await share.boundingBox())!.height).toBeGreaterThanOrEqual(40);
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
      const account: Account = { ...EMPTY, team: TEAM };
      const card = await openCard(page, size, account, language);
      await expect(card.getByText(words.none)).toBeVisible();
      expect(await card.locator(".playerCard").evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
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
      if (size.height > 600) await expect(back).toBeInViewport({ ratio: 1 });
      await back.click();
      await expect(card.getByRole("listitem").nth(1)).toHaveText("Cup Champion");
    });

    test(`a card that did not load (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const account = { ...FULL, broken: true };
      const card = await openCard(page, size, account, language);
      await expect(card.getByRole("alert")).toContainText(words.failed);
      expect(await cutOff(card)).toEqual([]);
      await shoot(page, `failed-${language}`, size);
      await mendWithPress(page);
      await card.getByRole("alert").getByRole("button").click();
      await expect(card.getByRole("heading")).toHaveText("Marta");
      expect(await card.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    });
  }
}

for (const size of SIZES.filter(({ height }) => height > 600))
  test(`in a season, which takes a part of the window's height, every trophy and all there is to choose from are seen at once (${size.width}x${size.height})`, async ({ page }) => {
    const card = await openCard(page, size, { ...FULL, tree: 5 });
    const scrolls = () => card.locator(".playerCard").evaluate((element) => element.scrollHeight - element.clientHeight);
    await page.evaluate(() => void (document.documentElement.dataset.theme = "winter"));
    expect(await card.evaluate((element) => Number.parseFloat(getComputedStyle(element.closest(".modalBackdrop")!).paddingTop)), "the snow has its room").toBeGreaterThan(20);
    await expect.poll(scrolls).toBeLessThanOrEqual(0);
    await shoot(page, "winter", size);
    await card.getByRole("listitem").first().getByRole("button").click();
    await expect(card.getByRole("button", { name: "OK" })).toBeVisible();
    await expect.poll(scrolls).toBeLessThanOrEqual(0);
    await shoot(page, "winter-trophies", size);
  });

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

for (const size of [...SIZES, NARROW])
  test(`a title with a sign of its own moves nothing in the lobby or on the card, and is whole (${size.width}x${size.height})`, async ({ page }) => {
    const account: Account = { ...FULL, tree: 5, loadout: { ...WORN, title: "title.house-master" } };
    const lookedAt = async () => {
      const card = await openCard(page, size, account);
      return { title: card.locator(".cardTitle"), places: await page.locator(".lobbyProfile :is(.lobbyProfileName, .lobbyProfileTitle, .coinBalance), .cardNameLine, .cardTitle, .cardTrophies").evaluateAll((all) => all.map((part) => [part.className, part.getBoundingClientRect().y, part.getBoundingClientRect().height])) };
    };
    const { places } = await lookedAt();
    for (const [look, name] of [["the-host", "The Host"], ["grand-champion", "Grand Champion"], ["the-solver", "The Solver"]] as const) {
      account.loadout = { ...WORN, title: `reward.title.${look}` };
      const worn = await lookedAt();
      expect(worn.places, name).toEqual(places);
      await expect(worn.title).toHaveText(name);
      // The narrowest phone ends the longest one in "…".
      const isWhole = size.width >= 360 || look !== "grand-champion";
      expect(await worn.title.evaluate((element) => element.scrollWidth <= element.clientWidth || getComputedStyle(element).overflow === "visible"), name).toBe(isWhole);
      const [words, tree] = [(await (isWhole ? worn.title.locator(".titleLook") : worn.title).boundingBox())!, (await page.locator(".cardTree").boundingBox())!];
      expect(words.x + words.width, name).toBeLessThan(tree.x);
      await shoot(page, look, size);
    }
  });

for (const size of [SIZES[1], SIZES[2]])
  test(`a title with a look of its own is read whole at the table, in a circle, over a nameplate and over a frame (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const [title, name] of [["reward.title.the-host", "The Host"], ["reward.title.grand-champion", "Grand Champion"], ["reward.title.the-solver", "The Solver"]] as const) {
      const people = [{}, { plate: "plate.gold" }, { frame: "frame.gold-casino" }, {}].map((worn) => ({ loadout: { ...worn, title } }));
      await openRoomTable(page, { done: 3, hand: [[5, 3]], trick: [], turn: 0 }, [], {}, people);
      const words = page.locator(".titleLook");
      await expect(words).toHaveText(Array(4).fill(name), { timeout: 15_000 });
      const cut = await words.evaluateAll((all) =>
        all.flatMap((element, seat) => {
          const letters = document.createRange();
          letters.selectNodeContents(element);
          const { left, right, bottom } = letters.getBoundingClientRect();
          const line = element.parentElement!;
          if (getComputedStyle(line).overflow !== "visible" && line.scrollWidth > line.clientWidth) return [`seat ${seat}: the line is too short`];
          const circle = element.closest(".playerProfile, .mpmProfile")?.getBoundingClientRect();
          if (circle === undefined) return [];
          // The lowest letters are where the circle is narrowest.
          const [radius, down] = [circle.width / 2, bottom - circle.top - circle.height / 2];
          const half = Math.sqrt(Math.max(0, radius ** 2 - down ** 2));
          const middle = circle.left + radius;
          return left >= middle - half && right <= middle + half ? [] : [`seat ${seat}: ${Math.round(right - left)} px of words in ${Math.round(2 * half)} px of the circle`];
        })
      );
      expect.soft(cut, name).toEqual([]);
      await shoot(page, `seats-${title.split(".").at(-1)}`, size);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });

/**
 * How well the letters of a title are read where they stand: the contrast of what is lightest there, or darkest, with
 * what is behind them. `readings` cannot tell it: it asks for the colour of the letters, and these are drawn by a
 * picture behind them.
 */
async function letters(page: Page, title: Locator): Promise<number> {
  await expect(title).toBeInViewport({ ratio: 1 });
  const clip = await title.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element.firstChild!);
    const { x, y, width, height } = words.getBoundingClientRect();
    return { x, y, width, height };
  });
  const png = (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
  return page.evaluate(async (source) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${source}` });
    await image.decode();
    const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    const linear = (part: number): number => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4);
    const light = Array.from({ length: data.length / 4 }, (_, nth) => 0.2126 * linear(data[nth * 4]!) + 0.7152 * linear(data[nth * 4 + 1]!) + 0.0722 * linear(data[nth * 4 + 2]!)).sort((a, b) => a - b);
    const [darkest, behind, lightest] = [0.05, 0.5, 0.95].map((part) => light[Math.floor(light.length * part)]! + 0.05) as [number, number, number];
    return Math.max(lightest / behind, behind / darkest);
  }, png);
}

/** The light behind an item that is picked leaves every title there about 4; the halo of Glass over these letters left them less than 2. */
const READ = 3;

for (const size of [SIZES[1], SIZES[2]])
  test(`a title of gold letters is read in every window with Glass on (${size.width}x${size.height})`, async ({ page }) => {
    const read = async (where: string, title: Locator) => expect.soft(await letters(page, title), where).toBeGreaterThan(READ);
    await page.addInitScript(() => localStorage.setItem("domino-poker-glass", "on"));
    const card = await openCard(page, size, { ...FULL, loadout: { banner: WORN.banner, title: "reward.title.the-host" } });
    await expect(page.locator("html")).toHaveAttribute("data-glass", "on");
    await read("the card", card.locator(".titleLook"));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await read("the lobby", page.locator(".lobbyProfile .titleLook"));

    await page.locator(".lobbyStoreButton").click();
    const store = page.locator(".storeDialog");
    await store.getByRole("tab", { name: "Identity" }).click();
    await store.getByRole("tab", { name: "Titles", exact: true }).click();
    await store.locator(".shopCard").last().click();
    await read("the store's item", store.locator(".shopCard .titleLook"));
    await read("the store's stage", store.locator(".shopPreview .titleLook"));
    // A phone shows a banner without the words on it.
    if (size.width < 640) return;
    await store.getByRole("tab", { name: "Banners", exact: true }).click();
    await store.locator(".shopCard").first().click();
    await read("the store's stage for a banner", store.locator(".shopPreview .titleLook"));
  });

for (const size of [SIZES[1], SIZES[2]])
  test(`a dark name on a gold plate is read in every window, in winter and with Glass on (${size.width}x${size.height})`, async ({ page }) => {
    const read = async (where: string, name: Locator) => {
      const [words, ...more] = await readings(page, name);
      expect(more).toEqual([]);
      expect.soft(words?.contrast, where).toBeGreaterThan(4.5);
    };
    await page.addInitScript(() => localStorage.setItem("domino-poker-glass", "on"));
    const card = await openCard(page, size, { ...FULL, loadout: { plate: WORN.plate } });
    await expect(page.locator("html")).toHaveAttribute("data-glass", "on");
    await page.evaluate(() => (document.documentElement.dataset.theme = "winter"));
    await read("the card", card.locator(".cardName"));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.locator(".lobbyStoreButton").click();
    const store = page.locator(".storeDialog");
    await store.getByRole("tab", { name: "Identity" }).click();
    await store.getByRole("tab", { name: "Nameplates", exact: true }).click();
    await store.locator('.shopCard:has([data-plate="gold"])').click();
    await read("the store's stage", store.locator(".shopPreview .plate :text-is('Marta')"));
  });

type Box = { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number };
const boxOf = async (part: Locator): Promise<Box> => {
  const { x, y, width, height } = (await part.boundingBox())!;
  return { x, y, right: x + width, bottom: y + height };
};

for (const size of [...SIZES, { width: 1366, height: 650 }, { width: 360, height: 640 }])
  for (const tree of [undefined, 5])
    test(`the team stands between the name and the trophies, whole and over nothing, ${tree ? "with" : "without"} a tree (${size.width}x${size.height})`, async ({ page }) => {
      const account: Account = { ...FULL, username: LONG, ...(tree ? { tree } : {}) };
      for (const team of [TEAM, WIDE_TEAM]) {
        const card = await openCard(page, size, { ...account, team });
        const place = card.getByRole("group", { name: "Teams" });
        await expect(place).toHaveText(`${team.name} [${team.tag}]`);
        await expect(place.locator("img")).toHaveJSProperty("complete", true);
        await shoot(page, `team-${team.tag}-${tree ?? 0}`, size);
        const [crest, words, title, trophies, whole, avatar] = await Promise.all([place.locator("img"), place.locator("p"), card.locator(".cardTitle"), card.locator(".cardTrophies"), card, card.locator(".cardPerson .lobbyProfileAvatarWrap")].map(boxOf));
        // Under the name and its title, over the trophies: where the eye falls, and before any number.
        expect(Math.min(crest!.y, words!.y), team.tag).toBeGreaterThanOrEqual(title!.bottom - 0.5);
        expect(Math.max(crest!.bottom, words!.bottom), team.tag).toBeLessThanOrEqual(trophies!.y + 0.5);
        expect(words!.x, team.tag).toBeGreaterThanOrEqual(crest!.right);
        expect(words!.right, team.tag).toBeLessThanOrEqual(whole!.right);
        // The crest is beside the player's picture, or under it.
        expect(crest!.x >= avatar!.right - 7 || crest!.y >= avatar!.bottom, team.tag).toBe(true);
        if (tree) {
          const stands = await boxOf(card.locator(".cardTree"));
          expect(words!.right <= stands.x || words!.y >= stands.bottom, `${team.tag} lies on the tree`).toBe(true);
        }
        expect(await place.locator("p").evaluate((part) => part.scrollWidth - part.clientWidth), team.tag).toBeLessThanOrEqual(0);
        await page.unrouteAll();
      }
    });

for (const size of SIZES)
  test(`the widest name ends inside the card, with a team and without, whatever plate it is on (${size.width}x${size.height})`, async ({ page }) => {
    for (const team of [TEAM, undefined])
      for (const plate of [undefined, "plate.aurora", "reward.plate.crystal"]) {
        const card = await openCard(page, size, { ...FULL, username: WIDE, team, loadout: { ...WORN, ...(plate === undefined ? { plate: "" } : { plate }) } });
        const [name, badge, whole] = await Promise.all([card.locator(".cardName"), card.getByRole("img", { name: "Patron" }), card].map(boxOf));
        const which = `${plate ?? "no plate"}, ${team ? "a team" : "no team"}`;
        // The crystal plate ends in a point that reaches out so far beside the name.
        const point = plate === "reward.plate.crystal" ? 0.95 * (await card.locator(".cardName").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))) : 0;
        await shoot(page, `wide-${plate ?? "bare"}-${team ? "team" : "alone"}`, size);
        expect(name!.right + point, which).toBeLessThanOrEqual(badge!.x);
        expect(badge!.right, which).toBeLessThanOrEqual(whole!.right - 10);
        await page.unrouteAll();
      }
  });

/** The narrowest phone goes without the league: all that is under it would be out of sight. */
const NARROWEST = 359;
const LOW = { width: 1366, height: 650 } as const;

for (const size of [...SIZES, LOW, NARROW])
  test(`the league stands with the numbers, whole and over nothing, with a line of any form, in every language (${size.width}x${size.height})`, async ({ page }) => {
    for (const [form, ratings] of Object.entries(LINES)) {
      await page.unrouteAll();
      const card = await openCard(page, size, { ...FULL, tree: 5, league: inLeague(ratings) });
      const place = card.getByRole("group", { name: "Weekly League" });
      if (size.width <= NARROWEST) return expect(place).toHaveCount(0);
      await expect(place).toContainText("Level 7");
      await expect(place).toContainText("Best 9");
      await shoot(page, `league-${form}`, { width: size === LOW ? 650 : size.width });
      const parts = [".cardMedal", ".cardLevel b span", ".cardLevel small", ".cardRating p", ".cardLine"].map((part) => place.locator(part));
      const [medal, level, best, rating, line] = (await Promise.all(parts.map(boxOf))) as [Box, Box, Box, Box, Box];
      const [numbers, whole, foot] = await Promise.all([card.locator(".cardStats"), card, card.locator(".cardSwitch")].map(boxOf)) as [Box, Box, Box];
      // One beside the other, and the line wide enough to be one.
      expect(level.x, form).toBeGreaterThanOrEqual(medal.right - 1);
      expect(rating.x, form).toBeGreaterThan(Math.max(level.right, best.right));
      expect(line.x, form).toBeGreaterThanOrEqual(rating.right);
      expect(line.right - line.x, form).toBeGreaterThan(size.width <= 480 ? 60 : 90);
      expect(line.right, form).toBeLessThanOrEqual(whole.right - 10);
      for (const part of [medal, level, best, rating, line]) {
        expect(part.y >= numbers.bottom - 20 || part.x >= numbers.right, `${form}: on the numbers`).toBe(true);
        expect(part.bottom, form).toBeLessThanOrEqual(foot.y);
      }
      expect(await cutOff(card), form).toEqual([]);
    }
    const card = page.locator(".playerCardDialog");
    for (const { code } of locales) {
      const words = leagueTexts(code);
      const [widest, ...rest] = [words("level", { level: 10 }), words("best", { level: 10 }), words("rating")];
      const room = await card.evaluate((element, texts) => {
        [".cardLevel b span", ".cardLevel small", ".cardRating small"].forEach((part, nth) => (element.querySelector(part)!.textContent = texts[nth]!));
        const [medal, level, ribbon, best, rating, line] = [".cardMedal", ".cardLevel b span", ".cardLevel b", ".cardLevel small", ".cardRating p", ".cardLine"].map((part) => element.querySelector(part)!.getBoundingClientRect());
        // The flat part of the ribbon ends 0.137 of its width before its end; the words have 4 px before them.
        return { beforeTheWords: level!.left + 4 - medal!.right, afterThem: ribbon!.right - 0.137 * ribbon!.width - level!.right, beforeTheRating: rating!.left - Math.max(ribbon!.right, best!.right), line: line!.width };
      }, [widest!, ...rest]);
      expect.soft(room.beforeTheWords, `${code}: under the medal`).toBeGreaterThanOrEqual(0);
      expect.soft(room.afterThem, `${code}: past the ribbon`).toBeGreaterThanOrEqual(0);
      expect.soft(room.beforeTheRating, code).toBeGreaterThanOrEqual(6);
      expect.soft(room.line, code).toBeGreaterThan(50);
    }
  });

for (const size of [SIZES[1], SIZES[2], LOW])
  test(`what the server does not tell of the league has no place on the card (${size.width}x${size.height})`, async ({ page }) => {
    const { league: known, ...others } = FULL;
    const width = size === LOW ? 650 : size.width;
    const middle = ({ x, right }: Box): number => (x + right) / 2;
    const without = await openCard(page, size, others);
    await expect(without.locator(".cardStats")).toBeVisible();
    await expect(without.locator(".cardLeague")).toHaveCount(0);
    await shoot(page, "league-none", { width });
    await page.unrouteAll();

    // Their numbers are private: the level alone. Never in the league, but at online tables: the rating alone.
    const alone = await openCard(page, size, { ...FULL, publicStats: false });
    await expect(alone.locator(".cardLeague > *")).toHaveCount(1);
    await expect(alone.locator(".cardLeague")).toHaveText("Level 10Best 10");
    if (size !== LOW) expect(middle(await boxOf(alone.locator(".cardLevel")))).toBeCloseTo(middle(await boxOf(alone)), 0);
    await shoot(page, "league-private", { width });
    await page.unrouteAll();
    const rated = await openCard(page, size, { ...FULL, league: { ...known!, league: null } });
    await expect(rated.locator(".cardLeague > *")).toHaveCount(1);
    expect((await rated.locator(".cardLine").boundingBox())!.width).toBeGreaterThan(80);
    await shoot(page, "league-rating-alone", { width });
  });

const LOOKS = ["", ...THEME_SLUGS, ...SCENE_LOOKS];

for (const size of [SIZES[1], SIZES[2]])
  test(`the team and the league are read in every look, with Glass off and on (${size.width}x${size.height})`, async ({ page }) => {
    test.setTimeout(120_000);
    const card = await openCard(page, size, { ...FULL, tree: 5 });
    const [off, on] = [DEFAULT_GLASS_SETTINGS, { ...withPreset(DEFAULT_GLASS_SETTINGS, "clear"), enabled: true, quality: "full" as const }].map(glassCss) as [ReturnType<typeof glassCss>, ReturnType<typeof glassCss>];
    for (const [glass, css] of [["off", off], ["on", on]] as const)
      for (const look of LOOKS) {
        await page.evaluate(([theme, { attrs, vars }]) => {
          const root = document.documentElement;
          delete root.dataset.glass;
          Object.assign(root.dataset, attrs);
          for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
          if (theme === "") delete root.dataset.theme;
          else root.dataset.theme = theme;
        }, [look, css] as const);
        const read = await readings(page, card.locator(".cardTeam :is(b, small), .cardLeague :is(b, b span, small)"));
        expect(read.map(({ words }) => words)).toEqual(["Night Owls", expect.stringContaining("OWL"), "Level 10", "Best 10", "1,184", "Rating"]);
        await shoot(page, `look-${look || "standard"}-glass-${glass}`, size);
        for (const { words, contrast } of read) expect.soft(contrast, `${look || "standard"}, glass ${glass}: ${words}`).toBeGreaterThan(4.5);
      }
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
  const share = card.getByRole("button", { name: WORDS.en.share });
  await expect(share).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(share).toBeFocused();
  await page.keyboard.press("Enter");
  const link = page.getByRole("dialog", { name: WORDS.en.share });
  await expect(link.getByRole("textbox")).toHaveValue(new RegExp(`/i/${CODE}$`, "u"));
  // It listens to the keys from when it has the focus.
  await expect.poll(() => link.evaluate((window) => window.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(link).toHaveCount(0);
  await expect(share).toBeFocused();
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
