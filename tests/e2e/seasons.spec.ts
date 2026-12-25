import { ownedWithRewards, SEASON_SETS, seasonAt, seasonSet, type SeasonId } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";
import { test } from "./strong-computer";

// The Store's Club tab: the collection of the season it is, whole on every screen, in a scene
// of its own that stands still where less motion is asked for. The season is the server's: in
// most tests the test plays the server, in the last one it is the real one, whatever its clock.

/** A folder to also write pictures to. */
const shots = process.env.SHOP_SHOTS_DIR;

interface Size {
  readonly width: number;
  readonly height: number;
}
const PHONE: Size = { width: 390, height: 844 };
const SIZES: readonly Size[] = [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, PHONE, { width: 320, height: 568 }];

/** A day in each season, and the last evening of winter. */
const DAYS = {
  winter: Date.UTC(2026, 11, 23, 9),
  spring: Date.UTC(2027, 3, 10, 9),
  summer: Date.UTC(2027, 6, 1, 9),
  autumn: Date.UTC(2027, 9, 20, 9)
} as const satisfies Record<SeasonId, number>;
const LAST_EVENING = Date.UTC(2027, 1, 28, 18, 47, 20);

const WORDS = {
  en: { winter: "Winter collection", spring: "Spring collection", summer: "Summer collection", autumn: "Autumn collection", club: "Club" },
  lv: { winter: "Ziemas kolekcija", spring: "Pavasara kolekcija", summer: "Vasaras kolekcija", autumn: "Rudens kolekcija", club: "Klubs" }
} as const;

interface Player {
  readonly owned?: readonly string[];
  readonly loadout?: Readonly<Record<string, string>>;
  /** The seasons whose look is ready, and with it the whole collection to be sold; none without it. */
  readonly ready?: readonly SeasonId[];
  /** What the server says to the purchase of a whole collection. */
  readonly sell?: (order: { readonly season: SeasonId; readonly price: number }) => Promise<object>;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

/** The Store of a signed-in player, as a server whose clock says `now` answers for it. */
async function openStore(page: Page, size: Size, language: string, now: number, { owned = [], loadout = {}, ready = [], sell }: Player = {}): Promise<Locator> {
  await page.setViewportSize(size);
  await page.addInitScript((seasons) => {
    localStorage.setItem("domino-poker-auth-token", "seasons-e2e-token");
    Object.assign(window, { __seasons: seasons });
  }, ready);
  const { id: season, endsAt: seasonEndsAt } = seasonAt(now);
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "seasons-e2e", publicKey: "x", username: "shopper", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 12_345_678, language },
    "/store/owned": { owned, season, seasonEndsAt, serverNow: now },
    "/store/loadout": { loadout, public: loadout, saved: true }
  };
  await page.route(
    (url) => Number(url.port) === serverPort,
    async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const path = new URL(route.request().url()).pathname;
      const answer = path === "/store/buy-set" ? await sell?.(route.request().postDataJSON() as { season: SeasonId; price: number }) : answers[path];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/");
  return enterStore(page);
}

async function enterStore(page: Page): Promise<Locator> {
  const store = page.locator(".storeDialog");
  // A busy development server shows the page a while before its buttons work.
  await expect(async () => {
    if (!(await store.isVisible())) await page.locator(".lobbyStoreButton").click({ timeout: 1_000 });
    await expect(store).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await store.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return store;
}

const pickTab = (store: Locator, name: string) => store.getByRole("tab", { name, exact: true }).click();
const card = (store: Locator, name: string) => store.locator(".shopCard").filter({ has: store.page().getByText(name, { exact: true }) });

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** What of the club is outside it, cut off, or lies over another part of it. */
function misplaced(club: Locator): Promise<string[]> {
  return club.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    const parts = [...element.querySelectorAll<HTMLElement>("h3, .clubWords p, .shopCard, .clubArena")].filter((part) => part.getClientRects().length > 0);
    const boxes = parts.map((part) => ({ name: `${part.className || part.tagName} ${part.textContent}`, box: part.getBoundingClientRect(), part }));
    const outside = boxes.filter(({ box }) => box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1).map(({ name }) => `outside: ${name}`);
    const cut = [...element.querySelectorAll<HTMLElement>(".shopCardName, .shopCardPrice")].filter((part) => getComputedStyle(part).position !== "absolute" && part.scrollWidth > part.clientWidth + 1).map((part) => `cut: ${part.textContent}`);
    const over = boxes.flatMap(({ name, box }, at) =>
      boxes.slice(at + 1).filter(({ box: other }) => Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1).map((other) => `${name} over ${other.name}`)
    );
    return [...outside, ...cut, ...over];
  });
}

for (const size of SIZES) {
  test.describe(`the club at ${size.width}x${size.height}`, () => {
    for (const language of ["en", "lv"] as const) {
      test(`shows each season's collection whole, without scrolling (${language})`, async ({ context }) => {
        for (const season of ["winter", "spring", "summer", "autumn"] as const) {
          const page = await context.newPage();
          const store = await openStore(page, size, language, DAYS[season]);
          await pickTab(store, WORDS[language].club);
          const club = store.locator(".club");
          await expect(club.getByRole("heading")).toHaveText(WORDS[language][season]);
          await expect(club.locator(".shopCard")).toHaveCount(4);
          const pictures = await club.locator("img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode().then(() => "", () => (image as HTMLImageElement).src))));
          expect(pictures.filter((src) => src !== ""), season).toEqual([]);
          expect(await misplaced(club), season).toEqual([]);
          await expect(club).toBeInViewport({ ratio: 1 });
          expect(await store.locator(".shopScroll").evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
          await shoot(page, `club-${season}-${language}`, size);
          await page.close();
        }
      });
    }

    test("has the same panel and purchase as any tab", async ({ page }) => {
      const store = await openStore(page, size, "en", DAYS.summer);
      await pickTab(store, "Club");
      await card(store, "Imperial Eclipse").click();
      const panel = store.getByRole("complementary");
      await expect(panel.getByRole("heading")).toHaveText("Imperial Eclipse");
      await expect(panel.getByRole("button", { name: "Buy · 150,000" })).toBeInViewport({ ratio: 1 });
      expect(await misplaced(store.locator(".club"))).toEqual([]);
      await shoot(page, "club-picked-summer-en", size);
    });
  });
}

for (const size of [SIZES[1]!, PHONE]) {
  test(`the last day is counted in hours, and what is worn says so (${size.width}x${size.height})`, async ({ page }) => {
    const store = await openStore(page, size, "lv", LAST_EVENING, { owned: ["emblem.snowflake"], loadout: { medallion: "emblem.snowflake" } });
    await pickTab(store, "Klubs");
    await expect(store.locator(".clubWords p")).toHaveText(/^Beidzas pēc 05:1[12]:\d\d\. Atgriežas katru decembri\.$/u);
    await expect(card(store, "Winter Frost")).toHaveAttribute("data-state", "worn");
    expect(await misplaced(store.locator(".club"))).toEqual([]);
    await shoot(page, "club-last-day-lv", size);
  });

  test(`among the backs are this season's and the player's own, each with its mark (${size.width}x${size.height})`, async ({ page }) => {
    const store = await openStore(page, size, "en", DAYS.winter, { owned: ["back.golden-sunburst"] });
    await pickTab(store, "Backs");
    await expect(store.locator(".shopCard")).toHaveCount(15);
    for (const [name, season] of [["Sapphire Frost", "Winter"], ["Golden Sunburst", "Summer"]] as const) {
      const mark = card(store, name).locator('[data-tag="season"]');
      await mark.scrollIntoViewIfNeeded();
      await expect(mark).toHaveText(season);
      expect((await mark.boundingBox())!.width).toBeGreaterThanOrEqual(20);
    }
    await shoot(page, "backs-winter-en", size);
    await card(store, "Golden Sunburst").click();
    await expect(store.getByRole("complementary").getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
    await shoot(page, "backs-owned-off-season-en", size);
  });

  test(`a guest sees the season of the device's own clock, and is asked for an account (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(DAYS.spring);
    await page.goto("/");
    const store = await enterStore(page);
    await pickTab(store, "Club");
    await expect(store.locator(".club").getByRole("heading")).toHaveText("Spring collection");
    await card(store, "Emerald Sanctuary").click();
    await expect(store.getByRole("button", { name: "Create a free account to buy" })).toBeEnabled();
    await shoot(page, "club-guest-spring-en", size);
  });
}

/** What in the panel is outside it, cut off or squeezed, and how far it scrolls: there is no scrollbar to say that there is more. */
function misplacedInPanel(panel: Locator): Promise<string[]> {
  return panel.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    const parts = [...element.querySelectorAll<HTMLElement>("h3, p:not(.srOnly), .setBeside, .setParts li, .shopPreviewScreen, .shopItemUnder, .uiButton")].filter((part) => part.getClientRects().length > 0);
    const outside = parts.filter((part) => {
      const box = part.getBoundingClientRect();
      return box.left < edge.left || box.right > edge.right || box.top < edge.top || box.bottom > edge.bottom;
    });
    const cut = parts.filter((part) => part.scrollWidth > part.clientWidth + 1);
    const hidden = element.scrollHeight - element.clientHeight;
    return [...outside.map((part) => `outside: ${part.className}`), ...cut.map((part) => `cut: ${part.textContent}`), ...(hidden > 0 ? [`scrolls by ${hidden}`] : [])];
  });
}

test.describe("a season's whole collection", () => {
  const [, FRAME] = SEASON_SETS.winter as [string, string, string, string];
  const ready = ["winter"] as const;
  const panelOf = (store: Locator) => store.getByRole("complementary");
  const goToThemes = (store: Locator) => store.locator("#shop-tab-table").click();
  /** The collection among the themes: the one card there of a season. */
  const look = (store: Locator) => store.locator('.shopCard:has(:is([data-tag="season"], [data-tag="part"]))');

  // The longest words there are.
  for (const language of ["lv", "de", "hu", "ro"])
    for (const size of [{ width: 1920, height: 910 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }]) {
      test(`has all it says and both its buttons in view, in the club and among the themes (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const store = await openStore(page, size, language, DAYS.winter, { ready });
        const panel = panelOf(store);
        const buttons = panel.locator(".shopItemButtons .uiButton");
        for (const go of [() => store.locator("#shop-tab-club").click(), async () => (await goToThemes(store), await look(store).click())]) {
          await go();
          await expect(panel.locator(".setParts img")).toHaveCount(4);
          await expect(buttons).toHaveCount(1);
          await expect(buttons).toBeInViewport({ ratio: 1 });
          expect(await misplacedInPanel(panel)).toEqual([]);
          await buttons.click();
          await expect(buttons).toHaveCount(2);
          for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
          expect(await misplacedInPanel(panel)).toEqual([]);
          expect(await misplaced(store.locator(".shopScroll"))).toEqual([]);
        }
        await shoot(page, `set-ask-${language}`, size);
      });
    }

  for (const language of ["lv", "de", "hu", "ro"])
    test(`fits into the strip of a phone (${language})`, async ({ page }) => {
      const store = await openStore(page, PHONE, language, DAYS.winter, { owned: [FRAME], ready });
      await goToThemes(store);
      await expect(look(store).locator('[data-tag="part"]')).toBeInViewport({ ratio: 1 });
      await look(store).click();
      const buttons = panelOf(store).locator(".shopItemButtons .uiButton");
      await expect(buttons).toBeInViewport({ ratio: 1 });
      expect(await misplacedInPanel(panelOf(store))).toEqual([]);
      await buttons.click();
      await expect(buttons).toHaveCount(2);
      expect(await misplacedInPanel(panelOf(store))).toEqual([]);
      await shoot(page, `set-strip-${language}`, PHONE);
    });

  test("is bought once for the price on the button, however often that is pressed, and can then be put on", async ({ page }) => {
    const orders: object[] = [];
    let answer = (): void => {};
    const waits = new Promise<void>((resolve) => (answer = resolve));
    const { price } = seasonSet("winter", []);
    const store = await openStore(page, SIZES[1]!, "en", DAYS.winter, {
      ready,
      sell: async (order) => {
        orders.push(order);
        await waits;
        return { owned: true, alreadyOwned: false, balance: 12_345_678 - price };
      }
    });
    await pickTab(store, "Club");
    const panel = panelOf(store);
    await panel.getByRole("button", { name: "Buy all · 855,000 (instead of 950,000)" }).click();
    await panel.getByRole("button", { name: "Confirm · 855,000" }).dblclick();
    await expect(panel.getByRole("button", { name: "Buying…" })).toBeDisabled();
    answer();
    await expect(panel.getByRole("button", { name: "Bought" })).toBeVisible();
    await expect(panel.locator(".setBeside")).toHaveText("4 of 4");
    await expect(store.getByLabel(/^Gold balance/u)).toHaveAccessibleName("Gold balance: 11490678");
    await expect(panel.getByRole("button", { name: "Equip" })).toBeEnabled();
    expect(orders).toEqual([{ season: "winter", price: 855_000 }]);
    await goToThemes(store);
    await expect(look(store)).toHaveCount(1);
  });

  test("shows which of the goods the player has, and what is saved in the colour of coins", async ({ page }) => {
    const store = await openStore(page, SIZES[1]!, "en", DAYS.winter, { owned: [FRAME], ready });
    await pickTab(store, "Club");
    const strengths = await panelOf(store).locator(".setParts img").evaluateAll((goods) => goods.map((good) => Number(getComputedStyle(good).opacity)));
    expect(strengths).toEqual([0.5, 1, 0.5, 0.5]);
    await expect(panelOf(store).locator(".setTick")).toHaveCount(1);
    const colourOf = (part: Locator) => part.evaluate((element) => getComputedStyle(element).color);
    const season = await store.locator(".clubArena svg").evaluate((arrow) => getComputedStyle(arrow).stroke);
    expect(await colourOf(panelOf(store).locator(".setBeside"))).toBe(season);
    const other = await page.context().newPage();
    const nothingYet = await openStore(other, SIZES[1]!, "en", DAYS.winter, { ready });
    await pickTab(nothingYet, "Club");
    const saved = await colourOf(panelOf(nothingYet).locator(".setBeside"));
    expect([season, await colourOf(panelOf(nothingYet).locator(".shopItemName"))]).not.toContain(saved);
  });

  test("is the theme of who has all of it, in July too", async ({ page }) => {
    const store = await openStore(page, SIZES[1]!, "en", DAYS.summer, { owned: ownedWithRewards(SEASON_SETS.winter, undefined, ready), ready });
    await goToThemes(store);
    await expect(look(store)).toHaveCount(1);
    await look(store).click();
    await expect(panelOf(store).locator(".setTick")).toHaveCount(4);
    await expect(panelOf(store).getByRole("button", { name: "Equip" })).toBeEnabled();
    await shoot(page, "set-whole-en", SIZES[1]!);
  });
});

test("the club leads to the Boss Arena", async ({ page }) => {
  const store = await openStore(page, PHONE, "en", DAYS.autumn);
  await pickTab(store, "Club");
  await store.getByRole("button", { name: /^Boss Arena/u }).click();
  await expect(store).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Boss Arena" })).toBeVisible();
});

for (const motion of ["reduce", "no-preference"] as const) {
  test.describe(`with ${motion === "reduce" ? "less motion asked for" : "motion"}`, () => {
    test.use({ contextOptions: { reducedMotion: motion } });

    test(`the snow ${motion === "reduce" ? "hangs still" : "falls"}`, async ({ page }) => {
      const store = await openStore(page, SIZES[1]!, "en", DAYS.winter);
      await pickTab(store, "Club");
      const flakes = store.locator(".club .driftPiece");
      const places = () => flakes.evaluateAll((all) => all.map((flake) => Math.round(flake.getBoundingClientRect().top * 10)));
      await expect(flakes.first()).toBeAttached();
      await page.waitForTimeout(300);
      const before = await places();
      await page.waitForTimeout(700);
      const moved = (await places()).filter((top, at) => top !== before[at]).length;
      if (motion === "reduce") expect(moved).toBe(0);
      else expect(moved).toBeGreaterThan(before.length / 2);
    });
  });
}

test("the real server names the season, sells by it, and the Store shows the same", async ({ page, request }) => {
  const username = `s${Date.now()}`.slice(0, 16);
  const registered = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "seasons-e2e-1", email: `${username}@example.com` } });
  expect(registered.ok()).toBe(true);
  const { token } = (await registered.json()) as { token: string };
  const headers = { authorization: `Bearer ${token}` };
  const answer = (await (await request.get(`${serverOrigin}/store/owned`, { headers })).json()) as { season: SeasonId; seasonEndsAt: number; serverNow: number };
  expect({ id: answer.season, endsAt: answer.seasonEndsAt }).toEqual(seasonAt(answer.serverNow));

  const buy = async (itemId: string) => {
    const bought = await request.post(`${serverOrigin}/store/buy`, { headers, data: { itemId } });
    return { status: bought.status(), ...((await bought.json()) as object) };
  };
  for (const [season, itemId] of [["winter", "banner.crystal-palace"], ["spring", "banner.sanctuary"], ["summer", "banner.eclipse"], ["autumn", "banner.amber-oak"]] as const) {
    // A new account has too few coins, and is told so only of what is on sale.
    expect(await buy(itemId)).toMatchObject(season === answer.season ? { status: 402, error: "insufficient_coins" } : { status: 409, error: "off_season", season });
  }

  await page.setViewportSize(SIZES[1]!);
  await page.addInitScript((kept) => localStorage.setItem("domino-poker-auth-token", kept), token);
  await page.goto("/");
  const store = await enterStore(page);
  await pickTab(store, "Club");
  await expect(store.locator(".club")).toHaveAttribute("data-season", answer.season);
  await shoot(page, `server-${answer.season}`, SIZES[1]!);
});
