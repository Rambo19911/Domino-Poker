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
    // The line to the whole collection has no room of its own: it may stand on the empty edge of a card, and on nothing that is seen.
    const line = element.querySelector(".clubWords .setLink")?.getBoundingClientRect();
    const under = [...element.querySelectorAll<HTMLElement>("h3, .clubWords p > *, .shopCardArt img")].filter((part) => {
      const box = part.getBoundingClientRect();
      return line !== undefined && Math.min(box.right, line.right) - Math.max(box.left, line.left) > 1 && Math.min(box.bottom, line.bottom) - Math.max(box.top, line.top) > 1;
    });
    if (line !== undefined && (line.left < edge.left || line.right > edge.right)) outside.push("outside: the line");
    return [...outside, ...cut, ...over, ...under.map((part) => `the line over ${part.className || part.tagName}`)];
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
    await expect(store.locator(".shopCard")).toHaveCount(16);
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
    const parts = [...element.querySelectorAll<HTMLElement>("h3, p:not(.srOnly), .setLink, .setBeside, .setParts li, .shopPreviewScreen, .shopItemUnder, .uiButton")].filter((part) => part.getClientRects().length > 0);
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

  const line = (store: Locator) => store.locator(".clubWords .setLink");
  /** The pictures of the look in the panel: how many, and how many times wider than high the lowest is. */
  const screensIn = async (store: Locator) => {
    const shapes = await panelOf(store).locator(".shopPreviewScreen:visible").evaluateAll((all) => all.map((screen) => screen.clientWidth / screen.clientHeight));
    return { count: shapes.length, widest: Math.max(...shapes) };
  };

  // The longest line there is, and the owner's own.
  for (const language of ["fr", "lv"])
    for (const size of [{ width: 1920, height: 907 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }, PHONE]) {
      test(`the club has a line that leads to it, and its goods stand where they stood (${size.width}x${size.height}, ${language})`, async ({ context }) => {
        const goods = async (seasons: readonly SeasonId[]) => {
          const page = await context.newPage();
          const store = await openStore(page, size, language, DAYS.winter, { ready: seasons });
          await store.locator("#shop-tab-club").click();
          await expect(line(store)).toHaveCount(seasons.length);
          await expect(store.locator(".club .shopCard")).toHaveCount(4);
          // Until its picture is there a card is narrower.
          await store.locator(".club img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
          return { store, boxes: await store.locator(".club .shopCard, .clubArena, .clubScene").evaluateAll((all) => all.map((each) => JSON.stringify(each.getBoundingClientRect()))) };
        };
        const without = await goods([]);
        const { store, boxes } = await goods(ready);
        expect(boxes).toEqual(without.boxes);
        // In a low club it stands beside the days left, in the place of the sentence on the season's return.
        const [days, sentence] = [store.locator(".clubWords p > :first-child"), store.locator(".clubWords p > :last-child")];
        const low = size.height < 800;
        await expect(sentence).toBeVisible({ visible: !low });
        const middleOf = async (part: Locator) => part.boundingBox().then((box) => box!.y + box!.height / 2);
        expect(Math.abs((await middleOf(days)) - (await middleOf(line(store)))) < 3).toBe(low);
        expect(await misplaced(store.locator(".club"))).toEqual([]);
        await shoot(store.page(), `set-line-${language}`, size);
        await card(store, "Winter Frost").click();
        await line(store).click();
        await expect(line(store)).toHaveAttribute("aria-pressed", "true");
        await expect(panelOf(store).locator(".setBeside")).toBeVisible();
      });
    }

  // Also where the line has a row of its own, and as the club is while no season's look is ready.
  for (const seasons of [ready, []])
    for (const size of [{ width: 1120, height: 700 }, { width: 1280, height: 607 }, { width: 1024, height: 640 }, { width: 900, height: 700 }])
      test(`the club's goods lie on nothing in a low window (${size.width}x${size.height}, ${seasons.length === 0 ? "without" : "with"} the line)`, async ({ page }) => {
        const store = await openStore(page, size, "lv", DAYS.winter, { ready: seasons });
        await store.locator("#shop-tab-club").click();
        await expect(line(store)).toHaveCount(seasons.length);
        await store.locator(".club img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
        expect(await misplaced(store.locator(".club"))).toEqual([]);
      });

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
          await expect(buttons).toHaveCount(2);
          for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
          expect(await misplacedInPanel(panel)).toEqual([]);
          // Never two strips: where there is no room for both screens there is one.
          expect((await screensIn(store)).widest).toBeLessThan(3.2);
          await panel.locator(".shopBuy").click();
          await expect(panel.locator(".shopCancel")).toBeVisible();
          await expect(buttons).toHaveCount(2);
          for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
          expect(await misplacedInPanel(panel)).toEqual([]);
          // The goods as a whole: nine themes are three rows, and a low window scrolls them.
          expect(await misplaced(store.locator(".shopScroll > :first-child"))).toEqual([]);
        }
        await shoot(page, `set-ask-${language}`, size);
      });
    }

  test("shows both screens where there is room, and one whole where there is not", async ({ page }) => {
    const store = await openStore(page, { width: 1920, height: 907 }, "en", DAYS.winter, { ready });
    await pickTab(store, "Club");
    expect((await screensIn(store)).count).toBe(2);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(async () => (await screensIn(store)).count).toBe(1);
    const [preview, screen] = [panelOf(store).locator(".shopPreview"), panelOf(store).locator(".shopPreviewScreen").first()];
    expect(await screen.evaluate((element) => element.clientHeight)).toBe(await preview.evaluate((element) => element.clientHeight));
  });

  for (const size of [PHONE, { width: 320, height: 568 }])
    for (const language of ["lv", "de", "it", "hu", "ro"])
      test(`fits into the strip of a phone, which the line opens (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const store = await openStore(page, size, language, DAYS.winter, { ready });
        await store.locator("#shop-tab-club").click();
        await expect(panelOf(store)).toHaveCount(0);
        await line(store).click();
        const strip = panelOf(store);
        const [tryOn, buy] = [strip.locator(".setTry"), strip.locator(".shopBuy")];
        for (const button of [tryOn, buy]) await expect(button).toBeInViewport({ ratio: 1 });
        expect(await misplacedInPanel(strip)).toEqual([]);
        expect(await misplaced(store.locator(".club"))).toEqual([]);
        // In one row: trying on is as wide as its word, and what costs coins has the rest.
        const [free, paid] = [(await tryOn.boundingBox())!, (await buy.boundingBox())!];
        expect(free.y).toBe(paid.y);
        const word = await tryOn.evaluate((button) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return range.getBoundingClientRect().width;
        });
        expect(free.width - word).toBeLessThan(20);
        expect(Math.round(free.width + paid.width)).toBe(size.width - 24 - 8);
        await shoot(page, `set-strip-${language}`, size);
        await buy.click();
        await expect(strip.locator(".shopCancel")).toBeInViewport({ ratio: 1 });
        await expect(tryOn).toHaveCount(0);
        expect(await misplacedInPanel(strip)).toEqual([]);
        await strip.locator(".shopPanelClose").click();
        await expect(strip).toHaveCount(0);
        await expect(line(store)).toBeFocused();
        await expect(line(store)).toBeInViewport({ ratio: 1 });
      });

  test("is one of the cards among the themes of a phone, with how much of it the player has", async ({ page }) => {
    const store = await openStore(page, PHONE, "lv", DAYS.winter, { owned: [FRAME], ready });
    await goToThemes(store);
    await expect(look(store).locator('[data-tag="part"]')).toBeInViewport({ ratio: 1 });
  });

  for (const size of [{ width: 1280, height: 720 }, PHONE, { width: 320, height: 568 }])
    test(`each of its goods has a line that leads to it (${size.width}x${size.height})`, async ({ page }) => {
      const store = await openStore(page, size, "fr", DAYS.winter, { ready });
      await store.locator("#shop-tab-club").click();
      for (const good of ["Winter Frost", "Crystal Palace"]) {
        await card(store, good).click();
        await expect(panelOf(store).locator(".setLink")).toBeInViewport({ ratio: 1 });
        expect(await misplacedInPanel(panelOf(store))).toEqual([]);
      }
      await panelOf(store).locator(".setLink").click();
      await expect(panelOf(store).locator(".setTry")).toBeVisible();
      await expect(line(store)).toBeFocused();
    });

  /** The four goods, each in its own section. */
  const HOMES = [["tiles", "tile_back", "Sapphire Frost"], ["identity", "avatar_frame", "Sapphire Frost"], ["identity", "banner", "Crystal Palace"], ["table", "medallion", "Winter Frost"]] as const;

  // With the line to the collection, and as the Store is while no season's look is ready.
  for (const seasons of [ready, []])
    test(`the picture of each of its goods gives way to the words and buttons under it, and only where it has to (${seasons.length === 0 ? "without" : "with"} the line)`, async ({ page }) => {
      const store = await openStore(page, { width: 1920, height: 910 }, "fr", DAYS.winter, { ready: seasons });
      const panel = panelOf(store);
      const preview = () =>
        panel.evaluate((element) => {
          const box = element.querySelector<HTMLElement>(".shopPreview")!;
          const feet = [...box.querySelectorAll("*")].map((part) => part.getBoundingClientRect().bottom);
          return { height: box.offsetHeight, toName: Math.round(element.querySelector(".shopItemName")!.getBoundingClientRect().top - Math.max(...feet)) };
        });
      for (const [tab, kind, name] of HOMES) {
        await page.setViewportSize({ width: 1920, height: 910 });
        await store.locator(`#shop-tab-${tab}`).click();
        await store.locator(`#shop-section-tab-${kind}`).click();
        await card(store, name).first().click();
        await expect(panel.locator(`.shopPreview[data-kind="${kind}"]`)).toBeVisible();
        await expect(panel.locator(".setLink")).toHaveCount(seasons.length);
        const { height } = await preview();
        expect(height, kind).toBe({ tile_back: 250, avatar_frame: 250, banner: 160, medallion: 283 }[kind]);
        await page.setViewportSize({ width: 1280, height: 720 });
        for (const state of ["at rest", "asked"]) {
          if (state === "asked") await panel.locator(".shopBuy").click();
          expect(await misplacedInPanel(panel), `${kind} ${state}`).toEqual([]);
          expect((await preview()).toName, `${kind} ${state}`).toBeGreaterThan(10);
        }
      }
    });

  test("the strip says what went wrong in the place of that line", async ({ page }) => {
    // The test's server sells nothing alone.
    const store = await openStore(page, { width: 320, height: 568 }, "de", DAYS.winter, { ready });
    await store.locator("#shop-tab-club").click();
    await card(store, "Winter Frost").click();
    const strip = panelOf(store);
    await expect(strip.locator(".setLink")).toBeVisible();
    for (let press = 0; press < 2; press++) await strip.locator(".shopBuy").click();
    await expect(strip.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await expect(strip.locator(".setLink")).toBeHidden();
    expect(await misplacedInPanel(strip)).toEqual([]);
  });

  test("can be tried on: the Store and the lobby are drawn in it, and nothing is kept", async ({ page }) => {
    const store = await openStore(page, SIZES[1]!, "en", DAYS.winter, { ready });
    const drawn = page.locator("html");
    await pickTab(store, "Club");
    await panelOf(store).getByRole("button", { name: "Try on" }).click();
    await expect(drawn).toHaveAttribute("data-theme", "winter");
    await shoot(page, "set-tried-en", SIZES[1]!);
    await panelOf(store).getByRole("button", { name: "Take off" }).click();
    await expect(drawn).not.toHaveAttribute("data-theme");
    await panelOf(store).getByRole("button", { name: "Try on" }).click();
    await store.getByRole("button", { name: "Close" }).click();
    await expect(store).toHaveCount(0);
    await expect(drawn).not.toHaveAttribute("data-theme");
    expect(await page.evaluate(() => localStorage.getItem("domino-poker-theme"))).toBeNull();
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
