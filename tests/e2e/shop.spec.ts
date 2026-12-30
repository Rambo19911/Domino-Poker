import { getFullSet, isTrump, tileKey } from "@domino-poker/core";
import { ownedWithRewards, publicLoadoutSchema, STORE_CATALOG, vaultString } from "@domino-poker/shared";
import { expect, type Locator, type Page, type Request, type Route } from "@playwright/test";
import { awayFromPlace, mixedLooks, watchLooks } from "./looks";
import { serverPort } from "./ports";
import { test } from "./strong-computer";

// The store's window: a shop window on a computer, the whole screen on a phone. Its
// sizes, that nothing in it is cut off, that the keyboard reaches and leaves it, and what
// an item goes through from its price to being worn. The server is played by the test.

/** A folder to also write pictures of the items to. */
const shots = process.env.SHOP_SHOTS_DIR;

const PHONE = { width: 390, height: 844 };
const SIZES = [
  { width: 1920, height: 1080, window: { width: 1280, height: 900 } },
  { width: 1366, height: 768, window: { width: 1280, height: 691 } },
  { ...PHONE, window: PHONE }
] as const;
const BALANCE = 12_345_678;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

/** What the server keeps of the account: it outlives a reload of the page. */
interface Account {
  balance: number;
  owned: string[];
  loadout: Record<string, string>;
  /** Whether the player has ever chosen what to wear. */
  saved: boolean;
  readonly username?: string;
}

const newAccount = (balance = BALANCE): Account => ({ balance, owned: [], loadout: {}, saved: false });

interface Setup {
  readonly language?: string;
  readonly account?: Account;
  /** Everything of the catalogue on sale, and not only what is ready. */
  readonly wholeCatalogue?: boolean;
}

async function openStore(
  page: Page,
  size: { readonly width: number; readonly height: number },
  { language = "en", account = newAccount(), wholeCatalogue = false }: Setup = {}
): Promise<Locator> {
  await openLobby(page, size, { language, account, wholeCatalogue });
  return enterStore(page);
}

async function openLobby(
  page: Page,
  size: { readonly width: number; readonly height: number },
  { language = "en", account = newAccount(), wholeCatalogue = false }: Setup = {}
): Promise<void> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.addInitScript(() => window.localStorage.setItem("domino-poker-auth-token", "shop-e2e-token"));
  if (wholeCatalogue) await page.route(/\.js(\?|$)/u, sellEverything);
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const answer = answerOf(request, account, language);
      return route.fulfill({
        status: answer === undefined ? 404 : 200,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(answer ?? { error: "not_found" })
      });
    }
  );
  await page.goto("/");
}

async function enterStore(page: Page): Promise<Locator> {
  const dialog = page.locator(".storeDialog");
  // A busy development server shows the page a while before its buttons work.
  await expect(async () => {
    if (!(await dialog.isVisible())) await storeButton(page).click({ timeout: 1_000 });
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  // It grows a little as it comes in.
  await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return dialog;
}

/** The items that wait for their own release are hidden in the catalogue the page is built with. */
async function sellEverything(route: Route): Promise<void> {
  // A busy development server at times drops a connection.
  const response = await route.fetch({ maxRetries: 3 });
  await route.fulfill({ response, body: (await response.text()).replace(/hidden:\s*(?:true|!0)/gu, "hidden: false") });
}

/** What the others see of the account: the engravings follow from what it owns. */
const publicOf = ({ loadout, owned }: Account) => ({ ...publicLoadoutSchema.parse(loadout), vault: vaultString(owned) });

const PRICES = new Map(STORE_CATALOG.map((item) => [item.id, item.price]));

function answerOf(request: Request, account: Account, language: string): unknown {
  const asked = `${request.method()} ${new URL(request.url()).pathname}`;
  const body = request.postDataJSON() as { itemId: string; loadout: Record<string, string> } | null;
  switch (asked) {
    case "GET /auth/me":
      return {
        user: { id: "shop-e2e", publicKey: "x", username: account.username ?? "shopper", avatar: "avatar-01" },
        stats: { wins: 3, losses: 1, gamesPlayed: 4 },
        rankBadge: null,
        balance: account.balance,
        language
      };
    case "GET /store/owned":
      return { owned: ownedWithRewards(account.owned) };
    case "POST /store/buy":
      if (body === null) return undefined;
      account.balance -= PRICES.get(body.itemId) ?? 0;
      account.owned.push(body.itemId);
      return { owned: true, alreadyOwned: false, balance: account.balance };
    case "PUT /store/loadout":
      account.loadout = body?.loadout ?? {};
      account.saved = true;
      return { loadout: account.loadout, public: publicOf(account), saved: true };
    case "GET /store/loadout":
      return { loadout: account.loadout, public: publicOf(account), saved: account.saved };
    default:
      return undefined;
  }
}

async function shoot(page: Page, name: string, { width }: { readonly width: number }): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

const storeButton = (page: Page): Locator => page.locator(".lobbyStoreButton");

/** What reaches past the window's edge or is wider than the box it is written in. */
function cutOff(dialog: Locator): Promise<string[]> {
  return dialog.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("h2, button, img, span, p")].flatMap((part) => {
      // What is for a screen reader alone is not drawn.
      if (part.closest('[aria-hidden="true"]') !== null && part.tagName !== "IMG") return [];
      // Its pictures have a wide clear rim. What is seen of them is asked in decor-store.spec.ts.
      if (part.closest(".decor") !== null) return [];
      if (part.getClientRects().length === 0) return [];
      const box = part.getBoundingClientRect();
      if (box.width <= 1 && part.tagName !== "IMG") return [];
      const outside = box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1;
      const clipped = part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== "visible";
      return outside || clipped ? [`${part.tagName}.${part.className}`] : [];
    });
  });
}

for (const size of SIZES) {
  test.describe(`the store at ${size.width}x${size.height}`, () => {
    for (const language of ["en", "lv"]) {
      test(`has its size, its balance and nothing cut off (${language})`, async ({ page }) => {
        const dialog = await openStore(page, size, { language });
        const box = await dialog.evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return { left, top, width, height };
        });
        expect(box.width).toBeCloseTo(size.window.width, 0);
        expect(Math.abs(box.height - size.window.height)).toBeLessThanOrEqual(1);
        expect(box.left).toBeCloseTo((size.width - box.width) / 2, 0);
        expect(box.top).toBeCloseTo((size.height - box.height) / 2, 0);

        await expect(dialog.locator(".coinBalance")).toBeInViewport({ ratio: 1 });
        await expect(dialog.locator(".coinBalance")).toHaveAttribute("aria-label", new RegExp(`${BALANCE}$`, "u"));
        await expect(dialog.getByRole("tab")).toHaveText(language === "lv" ? ["Kauliņi", "Identitāte", "Galds", "Padomnieks", "Seifs", "Materiāli", "Muguriņas"] : ["Tiles", "Identity", "Table", "Advisor", "Vault", "Materials", "Backs"]);
        await expect(dialog.locator(".vaultPick")).toHaveCount(28);
        expect(await cutOff(dialog)).toEqual([]);

        await pickTab(dialog, language === "lv" ? "Materiāli" : "Materials");
        await expect(dialog.locator(".shopCard")).toHaveCount(8);
        expect(await cutOff(dialog)).toEqual([]);

        await pickTab(dialog, language === "lv" ? "Galds" : "Table");
        await expect(dialog.locator(".shopCard").last()).toBeInViewport({ ratio: 1 });
        expect(await cutOff(dialog)).toEqual([]);

        await pickTab(dialog, language === "lv" ? "Padomnieks" : "Advisor");
        const levels = dialog.locator(".shopCard");
        await expect(levels).toHaveCount(5);
        for (const level of await levels.all()) await expect(level).toBeInViewport({ ratio: 1 });
        const boxes = await levels.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON() as DOMRect));
        expect(new Set(boxes.map(({ top }) => top)).size).toBe(1);
        for (const { width } of boxes) {
          expect(width).toBeGreaterThanOrEqual(size.width === PHONE.width ? 60 : 132);
          expect(width).toBeLessThanOrEqual(size.width === PHONE.width ? 70 : 132);
        }
        expect(await cutOff(dialog)).toEqual([]);
        expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      });
    }

    test("takes the focus, keeps it, and gives it back on Escape", async ({ page }) => {
      const dialog = await openStore(page, size);
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(close).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("tab", { name: "Tiles" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.locator(".shopBody :focus")).toHaveCount(1);
      await page.keyboard.press("Tab");
      await expect(close).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(storeButton(page)).toBeFocused();
    });
  });
}

test("an item stands on the window without a box, and is most of the place it takes", async ({ page }) => {
  const dialog = await openStore(page, SIZES[1], { account: { ...newAccount(), username: "Boss" } });
  for (const [tab, section, least] of [["Tiles", "Materials", 0.7], ["Tiles", "Backs", 0.7], ["Identity", "Frames", 0.7], ["Identity", "Titles", 0.25], ["Identity", "Nameplates", 0.4]] as const) {
    await pickTab(dialog, tab);
    await pickTab(dialog, section);
    const item = dialog.locator('.shopCard[aria-pressed="false"]').last();
    await item.scrollIntoViewIfNeeded();
    const seen = await item.evaluate((element) => {
      const drawn = [element, element.querySelector(".shopCardArt")!].map((box) => {
        const { backgroundColor, backgroundImage, borderTopWidth, boxShadow } = getComputedStyle(box);
        return { backgroundColor, backgroundImage, borderTopWidth, boxShadow };
      });
      const thing = element.querySelector(".shopCardArt > *")!.getBoundingClientRect();
      return { drawn, share: thing.height / element.getBoundingClientRect().height };
    });
    const nothing = { backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none", borderTopWidth: "0px", boxShadow: "none" };
    expect(seen.drawn, section).toEqual([nothing, nothing]);
    expect(seen.share, section).toBeGreaterThan(least);
  }
});

const pickTab = (dialog: Locator, name: string) => dialog.getByRole("tab", { name, exact: true }).click();
const card = (dialog: Locator, name: string) => dialog.locator(".shopCard").filter({ has: dialog.page().getByText(name, { exact: true }) });
const panel = (dialog: Locator) => dialog.getByRole("complementary");

test("an item is bought and worn, and is still worn after a reload", async ({ page }) => {
  const account = newAccount();
  const dialog = await openStore(page, SIZES[0], { account, wholeCatalogue: true });
  await pickTab(dialog, "Backs");
  await card(dialog, "Obsidian Hex").click();
  // The second half of a double click neither buys again nor wears.
  await panel(dialog).getByRole("button", { name: "Buy · 20,000" }).dblclick();
  await expect(panel(dialog).getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  expect(account).toEqual({ balance: BALANCE - 20_000, owned: ["back.obsidian-hex"], loadout: {}, saved: false });
  await panel(dialog).getByRole("button", { name: "Equip", exact: true }).click();
  await expect(panel(dialog).getByRole("button", { name: "Equipped" })).toBeDisabled();
  await expect.poll(() => account.loadout).toEqual({ back: "back.obsidian-hex" });

  await page.reload();
  await enterStore(page);
  await pickTab(dialog, "Backs");
  await expect(card(dialog, "Obsidian Hex")).toContainText("Equipped");
});

test("a dear item is not bought by a double click", async ({ page }) => {
  const account = newAccount();
  const dialog = await openStore(page, SIZES[1], { account, wholeCatalogue: true });
  await pickTab(dialog, "Backs");
  await card(dialog, "Crimson Deco").click();
  const buy = panel(dialog).getByRole("button", { name: "Buy · 450,000" });
  await buy.dblclick();
  await expect(panel(dialog).getByText("Spend 450,000? Purchases can't be refunded.")).toBeVisible();
  await panel(dialog).getByRole("button", { name: "Cancel" }).click();
  await expect(buy).toBeFocused();
  // Nor by a key held down: the focus goes to the button that takes it back.
  await page.keyboard.press("Enter");
  await expect(panel(dialog).getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(account.owned).toEqual([]);
  await panel(dialog).getByRole("button", { name: "Confirm · 450,000" }).click();
  await expect(panel(dialog).getByRole("button", { name: "Equip", exact: true })).toBeFocused();
  expect(account.owned).toEqual(["back.crimson-deco"]);
});

test.describe("a theme", () => {
  const LOW = [{ width: 1120, height: 700 }, { width: 1536, height: 728 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }];
  for (const size of [...LOW, { width: 390, height: 844 }])
    test(`is seen on two screens, one under the other and both over its name (${size.width}x${size.height})`, async ({ page }) => {
      const dialog = await openStore(page, size, { language: "en" });
      await pickTab(dialog, "Table");
      await expect(dialog.locator('.shopGrid[data-kind="theme"]')).toBeVisible();
      // One that the game does not draw yet has a still picture and no screens.
      const cards = dialog.locator(".shopCard").filter({ hasNot: page.locator('img[src^="/assets/teams/bonus/"]') });
      // The first is the standard look, whose two pictures stand in the same places.
      for (let at = 0; at < (await cards.count()); at++) {
        await cards.nth(at).click();
        await expect(cards.nth(at)).toHaveAttribute("aria-pressed", "true");
        await panel(dialog).locator(".shopPreviewScreen img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
        const [over, under, name] = await panel(dialog).locator(".shopPreviewScreen, .shopItemName").evaluateAll((all) => all.map((each) => each.getBoundingClientRect().toJSON() as DOMRect));
        expect(over!.bottom, `card ${at}`).toBeLessThan(under!.top);
        if (size.width > 480) expect(under!.bottom, `card ${at}`).toBeLessThan(name!.top);
        expect(under!.height, `card ${at}`).toBeCloseTo(over!.height, 0);
      }
    });

  for (const size of [...LOW, { width: 1280, height: 607 }])
    test(`gives way to its name and to the buttons under it (${size.width}x${size.height})`, async ({ page }) => {
      const dialog = await openStore(page, size, { language: "lv" });
      await pickTab(dialog, "Galds");
      await card(dialog, "Twilight").click();
      const buttons = panel(dialog).locator(".shopItemButtons .uiButton");
      for (const count of [1, 2]) {
        await expect(buttons).toHaveCount(count);
        for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
        const name = (await panel(dialog).locator(".shopItemName").boundingBox())!;
        for (const screen of await panel(dialog).locator(".shopPreviewScreen:visible").all()) {
          const { y, width, height } = (await screen.boundingBox())!;
          expect(y + height).toBeLessThan(name.y);
          // Never two strips: where there is no room for both there is one.
          expect(width / height).toBeLessThan(3.2);
        }
        if (count === 1) await buttons.click();
      }
    });

  const theme = (page: Page) => page.locator("html");
  const RAIN = "rain";

  test("changes the page behind the store, and is on the account's other device too", async ({ page, browser }) => {
    const account: Account = { ...newAccount(), owned: ["theme.rain"], saved: true };
    const dialog = await openStore(page, SIZES[0], { account });
    await pickTab(dialog, "Table");
    await card(dialog, "Rain Drops").click();
    await panel(dialog).getByRole("button", { name: "Equip", exact: true }).click();
    await expect(theme(page)).toHaveAttribute("data-theme", RAIN);
    await expect.poll(() => account.loadout).toEqual({ theme: "theme.rain" });

    const other = await browser.newContext();
    const phone = await other.newPage();
    await openLobby(phone, PHONE, { account });
    await expect(theme(phone)).toHaveAttribute("data-theme", RAIN);
    await other.close();
  });

  test("brings what moves on its pictures at once, and takes it along: with every theme, back to the standard look, and as the account comes in", async ({ page }) => {
    const themes = STORE_CATALOG.filter(({ kind }) => kind === "theme");
    const account: Account = { ...newAccount(), owned: themes.map(({ id }) => id), saved: true };
    await watchLooks(page);
    const dialog = await openStore(page, SIZES[0], { account });
    await pickTab(dialog, "Table");
    const equip = panel(dialog).getByRole("button", { name: "Equip", exact: true });
    for (const { id, name } of themes) {
      await card(dialog, name).click();
      await equip.click();
      await expect(theme(page)).toHaveAttribute("data-theme", id.replace("theme.", ""));
    }
    await dialog.locator(".shopCard").first().click();
    await equip.click();
    await expect(theme(page)).not.toHaveAttribute("data-theme");
    await expect(page.locator(".lobbyShell > .backgroundMotion")).toHaveAttribute("data-look", "default");
    expect(await mixedLooks(page)).toEqual([]);

    // Now the look is on the account only: the page begins with the standard one.
    account.loadout = { theme: "theme.bubbles" };
    await page.reload();
    await expect(page.locator(".lobbyShell > .backgroundMotion")).toHaveAttribute("data-look", "bubbles");
    expect(await mixedLooks(page)).toEqual([]);
  });

  test("moves in the preview of the standard look too, each thing on its own small screen", async ({ page }) => {
    const dialog = await openStore(page, SIZES[0]);
    await pickTab(dialog, "Table");
    await dialog.locator(".shopCard").first().click();
    const layers = dialog.locator(".shopPreviewScreen > .backgroundMotion");
    await expect(layers).toHaveCount(2);
    for (const layer of await layers.all()) expect(Math.max(...(await awayFromPlace(layer)))).toBeLessThan(0.5);
  });

  test("that the browser kept from before moves to the account", async ({ page }) => {
    const account: Account = { ...newAccount(), owned: ["theme.rain"] };
    await page.addInitScript(() => window.localStorage.setItem("domino-poker-theme", "rain"));
    await openLobby(page, SIZES[1], { account });
    await expect.poll(() => account).toMatchObject({ loadout: { theme: "theme.rain" }, saved: true });
    await expect(theme(page)).toHaveAttribute("data-theme", RAIN);
  });

  test("is changed in the profile, which leads to the others in the store", async ({ page }) => {
    const account: Account = { ...newAccount(), owned: ["theme.rain"], saved: true };
    await openLobby(page, PHONE, { account });
    await page.locator(".lobbyProfile").first().click();
    const profile = page.locator(".authDialog");
    await profile.getByRole("tab", { name: "Personalization" }).click();
    await profile.getByText("Rain Drops").click();
    await expect(theme(page)).toHaveAttribute("data-theme", RAIN);
    await profile.getByRole("button", { name: "More in the Store" }).click();
    await expect(page.locator(".storeDialog").getByRole("tab", { name: "Themes" })).toHaveAttribute("aria-selected", "true");
    await expect(profile).toHaveCount(0);
  });

  for (const size of SIZES) {
    test(`is bought without scrolling its panel (${size.width}x${size.height})`, async ({ page }) => {
      const dialog = await openStore(page, size);
      await pickTab(dialog, "Table");
      await card(dialog, "Twilight").click();
      await expect(panel(dialog).getByRole("button", { name: "Buy · 200,000" })).toBeInViewport({ ratio: 1 });
      expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe("a frame", () => {
  for (const size of SIZES) {
    const phone = size.width === PHONE.width;

    for (const language of ["en", "lv"]) {
      test(`is shown on the player as the table will show it (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const dialog = await openStore(page, size, { language });
        await pickTab(dialog, language === "lv" ? "Identitāte" : "Identity");
        await card(dialog, "Casino Gold").click();
        const preview = panel(dialog).locator(".shopPreview");
        await expect(preview.locator(".frameImg")).toBeVisible();
        const drawn = await preview.evaluate((element) => {
          const box = (part: Element | null) => part?.getBoundingClientRect() ?? new DOMRect();
          const [whole, frame, circle] = [box(element), box(element.querySelector(".frameImg")), box(element.querySelector(".framedCircle"))];
          return { frame: frame.width, circle: circle.width, name: box(element.querySelector(".profileName")).width, inside: frame.top >= whole.top - 0.5 && frame.bottom <= whole.bottom + 0.5 };
        });
        expect(drawn.frame).toBeCloseTo(phone ? 72 : 238, 0);
        expect(Math.abs(drawn.circle - drawn.frame * 0.707)).toBeLessThanOrEqual(3);
        expect(drawn.inside).toBe(true);
        expect(drawn.name > 0, "a name is written where it can be read").toBe(!phone);
        await shoot(page, `frame-${language}`, size);
        // The standard look, which is always the first.
        await dialog.locator(".shopCard").first().click();
        await expect(preview.locator(".playerProfile img")).toBeVisible();
        await expect(preview.locator(".frameImg")).toHaveCount(0);
        await shoot(page, `frame-default-${language}`, size);
      });
    }

    test(`is bought without scrolling its panel, and is worn in the lobby at once (${size.width}x${size.height})`, async ({ page }) => {
      const account = newAccount();
      const dialog = await openStore(page, size, { account });
      await pickTab(dialog, "Identity");
      await card(dialog, "Brushed Steel").click();
      const buy = panel(dialog).getByRole("button", { name: "Buy · 15,000" });
      await expect(buy).toBeInViewport({ ratio: 1 });
      expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
      await buy.click();
      await expect(page.locator(".lobbyProfile .frameImg")).toHaveCount(0);
      await panel(dialog).getByRole("button", { name: "Equip", exact: true }).click();
      await expect(page.locator(".lobbyProfile .frameImg")).toHaveAttribute("src", /brushed-steel/u);
      await shoot(page, "frame-worn", size);
      await dialog.locator(".shopCard").first().click();
      await panel(dialog).getByRole("button", { name: "Equip", exact: true }).click();
      await expect(page.locator(".lobbyProfile .frameImg")).toHaveCount(0);
    });
  }
});

test.describe("a tile back", () => {
  for (const size of SIZES) {
    const phone = size.width === PHONE.width;

    for (const language of ["en", "lv"]) {
      test(`is shown as the others at the table see it (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const account: Account = { ...newAccount(), owned: ["frame.gold-casino"], loadout: { frame: "frame.gold-casino" }, saved: true };
        const dialog = await openStore(page, size, { language, account });
        await pickTab(dialog, language === "lv" ? "Muguriņas" : "Backs");
        await card(dialog, "Midnight Diamond").click();
        const preview = panel(dialog).locator(".shopPreview");
        await expect(preview.locator(".hiddenTile img").first()).toBeVisible();
        const drawn = await preview.evaluate((element) => {
          const whole = element.getBoundingClientRect();
          const seen = [...element.querySelectorAll(".hiddenTile, .frameImg")].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
          return {
            tiles: [...element.querySelectorAll(".hiddenTile img")].map((tile) => tile.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ width, height }) => Math.round((width / height) * 100)),
            avatar: (element.querySelector(".frameImg")?.getBoundingClientRect().width ?? 0) > 0,
            inside: seen.every(({ left, right, top, bottom }) => left >= whole.left && right <= whole.right && top >= whole.top - 0.5 && bottom <= whole.bottom + 0.5)
          };
        });
        expect(drawn).toEqual({ tiles: phone ? [56] : [56, 56], avatar: !phone, inside: true });
        const buy = panel(dialog).getByRole("button", { name: language === "lv" ? /^Pirkt/u : /^Buy/u });
        await expect(buy).toBeInViewport({ ratio: 1 });
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
        expect(await cutOff(panel(dialog))).toEqual([]);
        await shoot(page, `back-${language}`, size);
        // The standard look, which is always the first.
        await dialog.locator(".shopCard").first().click();
        await expect(preview.locator(".hiddenTileSide").first()).toBeVisible();
        await expect(preview.locator(".hiddenTile img")).toHaveCount(0);
        // Its card shows it too, as large as the backs beside it.
        const [own, beside] = await dialog.locator(".shopCardArt > .hiddenTile, .shopCardArt > img").evaluateAll((backs) => backs.map((back) => back.getBoundingClientRect().height));
        expect(Math.abs(own! - beside!)).toBeLessThanOrEqual(1);
        await shoot(page, `back-default-${language}`, size);
      });
    }
  }
});

test.describe("a material", () => {
  for (const size of [...SIZES, { width: 320, height: 640 }]) {
    for (const language of ["en", "lv"]) {
      test(`is shown on tiles of the game in each of their states (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const account = newAccount();
        const dialog = await openStore(page, size, { language, account });
        await pickTab(dialog, language === "lv" ? "Materiāli" : "Materials");
        await expect(dialog.locator(".shopCardArt > .dominoTile")).toHaveCount(8);
        await expect(dialog.locator(".shopCardWord")).toHaveCount(0);
        await shoot(page, `materials-${language}`, size);
        for (const [name, material] of [["Walnut", "walnut"], ["Living Crystal", "living-crystal"], ["Marble", "marble"], ["Forged Gold", "gold"]] as const) {
          await card(dialog, name).click();
          const drawn = await panel(dialog).locator(".shopPreview").evaluate((element) => {
            const whole = element.getBoundingClientRect();
            return [...element.querySelectorAll<HTMLElement>(".dominoTile")].map((tile) => {
              const { left, right, top, bottom, width, height } = tile.getBoundingClientRect();
              return {
                look: `${tile.dataset.mat} ${tile.dataset.st}`,
                inside: left >= whole.left - 0.5 && right <= whole.right + 0.5 && top >= whole.top - 0.5 && bottom <= whole.bottom + 0.5,
                shape: Math.round((width / height) * 100)
              };
            });
          });
          expect(drawn).toEqual(["trump", "ace", "off"].map((state) => ({ look: `${material} ${state}`, inside: true, shape: 56 })));
          await shoot(page, `material-${material}-${language}`, size);
        }
        // The dearest item: its price stands in one line on its card and on the buttons.
        const lines = (words: Locator) => words.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const feet = [...range.getClientRects()].map(({ bottom }) => bottom);
          return Math.max(...feet) - Math.min(...feet) < 10 ? 1 : 2;
        });
        expect(await lines(card(dialog, "Forged Gold").locator(".shopCardPrice"))).toBe(1);
        const buttons = panel(dialog).locator(".shopItemButtons .uiButton");
        await expect(buttons).toHaveCount(1);
        await buttons.click();
        await expect(buttons).toHaveCount(2);
        for (const button of await buttons.all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
          expect((await button.boundingBox())!.height).toBeLessThanOrEqual(46);
        }
        expect(await cutOff(panel(dialog))).toEqual([]);
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
        await shoot(page, `material-confirm-${language}`, size);
        await dialog.locator(".shopCard").first().click();
        await expect(panel(dialog).locator(".shopPreview .dominoTile:not([data-mat])")).toHaveCount(3);
        await shoot(page, `material-default-${language}`, size);
        await page.evaluate(() => void (document.documentElement.dataset.theme = "rain"));
        await shoot(page, `material-rain-${language}`, size);
      });
    }
  }
});

test.describe("a sound pack", () => {
  const WORDS = {
    en: { tab: "Table", section: "Sounds", play: "Play sample", off: "Sound is off", on: "Turn on", equip: "Equip" },
    lv: { tab: "Galds", section: "Skaņas", play: "Atskaņot paraugu", off: "Skaņa izslēgta", on: "Ieslēgt", equip: "Lietot" }
  };
  const scrolled = (dialog: Locator) => panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight);

  for (const size of [...SIZES, { width: 320, height: 640 }]) {
    for (const language of ["en", "lv"] as const) {
      test(`is told by its picture, and heard and bought without scrolling its panel (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const words = WORDS[language];
        const account = { ...newAccount(), owned: ["sound.wood"] };
        const dialog = await openStore(page, size, { language, account });
        const goThere = async () => {
          await pickTab(dialog, words.tab);
          await pickTab(dialog, words.section);
        };
        await goThere();
        await expect(dialog.locator(".shopCard")).toHaveCount(5);
        await expect(dialog.locator(".shopCardArt > .dominoTile")).toHaveCount(4);
        await expect(dialog.locator(".shopCardWord")).toHaveCount(0);
        // Every loudspeaker lies on its own card, clear of the price, where the card has one.
        const marks = await dialog.locator(".shopCard").evaluateAll((cards) =>
          cards.map((each) => {
            const [mark, price, cell] = [".shopSoundMark", ".shopCardPrice", null].map((part) => (part === null ? each : each.querySelector(part)!).getBoundingClientRect());
            return mark!.right <= cell!.right + 1 && mark!.left >= cell!.left && (price!.height === 0 || mark!.bottom <= price!.top + 4);
          })
        );
        expect(marks).toEqual([true, true, true, true, true]);
        await shoot(page, `sounds-${language}`, size);

        for (const name of ["Marble Hall", "Casino Chips", "Crystal Chime"]) {
          await card(dialog, name).click();
          await expect(panel(dialog).getByRole("button", { name: words.play })).toBeInViewport({ ratio: 1 });
          await expect(panel(dialog).locator(".shopBuy")).toBeInViewport({ ratio: 1 });
          expect(await cutOff(dialog)).toEqual([]);
          expect(await scrolled(dialog)).toBeLessThanOrEqual(0);
          await shoot(page, `sound-${name.split(" ")[1]!.toLowerCase()}-${language}`, size);
        }
        await panel(dialog).locator(".shopBuy").click();
        await expect(panel(dialog).locator(".shopItemButtons .uiButton")).toHaveCount(2);
        for (const button of await panel(dialog).locator(".uiButton").all()) await expect(button).toBeInViewport({ ratio: 1 });
        expect(await cutOff(dialog)).toEqual([]);
        expect(await scrolled(dialog)).toBeLessThanOrEqual(0);
        await shoot(page, `sound-confirm-${language}`, size);

        await card(dialog, "Oak Table").click();
        await panel(dialog).getByRole("button", { name: words.equip, exact: true }).click();
        await expect(dialog.locator('.shopCard[data-state="worn"]')).toContainText("Oak Table");
        expect(account.loadout).toEqual({ sound: "sound.wood" });
        await shoot(page, `sound-worn-${language}`, size);

        await page.evaluate(() => window.localStorage.setItem("domino-poker-muted", "true"));
        await page.reload();
        await enterStore(page);
        await goThere();
        await card(dialog, "Marble Hall").click();
        await expect(panel(dialog)).toContainText(words.off);
        await expect(panel(dialog).getByRole("button", { name: words.on })).toBeInViewport({ ratio: 1 });
        await expect(panel(dialog).getByRole("button", { name: words.play })).toHaveCount(0);
        expect(await cutOff(dialog)).toEqual([]);
        expect(await scrolled(dialog)).toBeLessThanOrEqual(0);
        await shoot(page, `sound-off-${language}`, size);
        await panel(dialog).getByRole("button", { name: words.on }).click();
        await expect(panel(dialog).getByRole("button", { name: words.play })).toBeFocused();
      });
    }
  }
});

test.describe("a slam", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  const WORDS = {
    en: { tab: "Table", section: "Slams", again: "Play again", off: "Table effects are off" },
    lv: { tab: "Galds", section: "Sitieni", again: "Atkārtot", off: "Galda efekti ir izslēgti" }
  };
  /** How long after a click each is at its height. */
  const HEIGHT_MS = { "Emerald Wave": 850, "Golden Sparks": 750, "Frost Shatter": 900, "Phoenix Flame": 1050, "Nebula Portal": 1450, Lightning: 1350 };
  const scrolled = (dialog: Locator) => panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight);

  for (const size of [...SIZES, { width: 320, height: 640 }, { width: 320, height: 568 }]) {
    for (const language of ["en", "lv"] as const) {
      test(`is played on a small table, again at each click, and is a still picture with the effects off (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const words = WORDS[language];
        const dialog = await openStore(page, size, { language });
        const goThere = async () => {
          await pickTab(dialog, words.tab);
          await pickTab(dialog, words.section);
        };
        await goThere();
        await expect(dialog.locator(".shopCard")).toHaveCount(8);
        await expect(dialog.locator(".shopCardArt > img")).toHaveCount(7);
        for (const each of await dialog.locator(".shopCard").all()) await expect(each).toBeInViewport({ ratio: 1 });
        const canvas = panel(dialog).locator("canvas");
        await shoot(page, `slams-${language}`, size);

        for (const [name, height] of Object.entries(HEIGHT_MS)) {
          await card(dialog, name).click();
          await expect(canvas).toHaveCount(1);
          const again = panel(dialog).getByRole("button", { name: words.again });
          await expect(again).toBeInViewport({ ratio: 1 });
          await expect(panel(dialog).locator(".shopBuy")).toBeInViewport({ ratio: 1 });
          expect(await cutOff(dialog)).toEqual([]);
          expect(await scrolled(dialog)).toBeLessThanOrEqual(0);
          const [small, button, buy] = await Promise.all([".shopPreview", ".shopSample button", ".shopBuy"].map((part) => panel(dialog).locator(part).evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)));
          expect(button!.top >= small!.bottom || button!.left >= small!.right).toBe(true);
          expect(buy!.top).toBeGreaterThanOrEqual(Math.max(small!.bottom, button!.bottom));
          // It plays by itself, and is over; once is enough to wait for that.
          await expect(canvas).toHaveAttribute("data-on", "");
          if (name === "Golden Sparks") await expect(canvas).not.toHaveAttribute("data-on", { timeout: 10_000 });
          await again.click();
          await expect(canvas).toHaveAttribute("data-on", "");
          // Nothing of it is drawn outside its table.
          const [drawn, table] = await Promise.all([canvas.boundingBox(), panel(dialog).locator(".shopPreview").boundingBox()]);
          expect(drawn).toEqual(table);
          if (shots !== undefined) {
            await page.waitForTimeout(height - 400);
            await shoot(page, `slam-${name.split(" ")[0]!.toLowerCase()}-${language}`, size);
          }
          if (name === "Lightning") {
            await expect(panel(dialog).locator(".revealedTile:not([data-turn]) .dominoTile")).toBeVisible();
            await expect(canvas).not.toHaveAttribute("data-on", { timeout: 10_000 });
            await shoot(page, `slam-lightning-open-${language}`, size);
          }
        }

        await page.evaluate(() => window.localStorage.setItem("domino-poker-table-effects", "off"));
        await page.reload();
        await enterStore(page);
        await goThere();
        await card(dialog, "Phoenix Flame").click();
        await expect(panel(dialog)).toContainText(words.off);
        await expect(panel(dialog).locator(".shopPreviewArt")).toHaveAttribute("src", "/assets/shop/slam/phoenix.webp");
        await expect(canvas).toHaveCount(0);
        await expect(panel(dialog).getByRole("button", { name: words.again })).toHaveCount(0);
        expect(await cutOff(dialog)).toEqual([]);
        expect(await scrolled(dialog)).toBeLessThanOrEqual(0);
        await shoot(page, `slam-off-${language}`, size);
      });
    }
  }
});

test.describe("a victory", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  const WORDS = {
    en: { tab: "Table", section: "Victories", again: "Play again", off: "Table effects are off" },
    lv: { tab: "Galds", section: "Uzvaras", again: "Atkārtot", off: "Galda efekti ir izslēgti" }
  };

  for (const size of [...SIZES, { width: 320, height: 640 }, { width: 320, height: 568 }]) {
    for (const language of ["en", "lv"] as const) {
      test(`is played round the player's own avatar, again at each click, and is a still picture with the effects off (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const words = WORDS[language];
        const dialog = await openStore(page, size, { language });
        const goThere = async () => {
          await pickTab(dialog, words.tab);
          for (const section of await dialog.locator(".shopSections [role=tab]").all()) await expect(section).toBeInViewport({ ratio: 0.98 });
          await pickTab(dialog, words.section);
        };
        await goThere();
        await expect(dialog.locator(".shopCard")).toHaveCount(4);
        for (const each of await dialog.locator(".shopCard").all()) await expect(each).toBeInViewport({ ratio: 1 });
        await shoot(page, `victories-${language}`, size);

        for (const name of ["Coin Rain", "Emerald Fireworks"]) {
          await card(dialog, name).click();
          const preview = panel(dialog).locator(".shopPreview");
          const again = panel(dialog).getByRole("button", { name: words.again });
          await expect(again).toBeInViewport({ ratio: 1 });
          await expect(panel(dialog).locator(".shopBuy")).toBeInViewport({ ratio: 1 });
          expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
          await again.click();
          await expect(preview.locator("canvas")).toHaveCount(1);
          // Once the avatar has come down, it and the words are whole in the picture.
          await page.waitForTimeout(900);
          expect(await cutOff(dialog)).toEqual([]);
          const inside = await preview.evaluate((element) => {
            const whole = element.getBoundingClientRect();
            const parts = [...element.querySelectorAll(".victoryAvatar .playerProfile, .victoryTitle, .victoryName")].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
            return parts.length > 0 && parts.every(({ left, right, top, bottom }) => left >= whole.left && right <= whole.right && top >= whole.top && bottom <= whole.bottom);
          });
          expect(inside).toBe(true);
          await shoot(page, `victory-${name.split(" ")[0]!.toLowerCase()}-${language}`, size);
        }

        await page.evaluate(() => window.localStorage.setItem("domino-poker-table-effects", "off"));
        await page.reload();
        await enterStore(page);
        await goThere();
        await card(dialog, "Coin Rain").click();
        await expect(panel(dialog)).toContainText(words.off);
        await expect(panel(dialog).locator(".shopPreviewArt")).toHaveAttribute("src", "/assets/shop/victory/coin-rain.webp");
        await expect(panel(dialog).locator("canvas")).toHaveCount(0);
        expect(await cutOff(dialog)).toEqual([]);
        await shoot(page, `victory-off-${language}`, size);
      });
    }
  }
});

test.describe("a pack of stickers", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  const WORDS = {
    en: { tab: "Table", section: "Stickers", again: "Play again", confirm: "Confirm", owned: "Owned" },
    lv: { tab: "Galds", section: "Uzlīmes", again: "Atkārtot", confirm: "Apstiprināt", owned: "Pieder" }
  };

  for (const size of [...SIZES, { width: 844, height: 390 }, { width: 320, height: 568 }]) {
    for (const language of ["en", "lv"] as const) {
      test(`shows its four, moves them again at each click, and is bought once (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const words = WORDS[language];
        const dialog = await openStore(page, size, { language });
        await pickTab(dialog, words.tab);
        await pickTab(dialog, words.section);
        const cards = dialog.locator(".shopCard");
        await expect(cards).toHaveCount(4);
        for (const each of await cards.all()) await expect(each.locator("img[data-sticker]")).toHaveCount(4);
        await shoot(page, `stickers-${language}`, size);

        await card(dialog, "Attitude").click();
        const pictures = panel(dialog).locator(".shopPreview img[data-sticker]");
        await expect(pictures).toHaveCount(4);
        const inside = await panel(dialog).locator(".shopPreview").evaluate((element) => {
          const whole = element.getBoundingClientRect();
          return [...element.querySelectorAll("img")].map((image) => image.getBoundingClientRect()).every(({ left, right, top, bottom }) => left >= whole.left - 4 && right <= whole.right + 4 && top >= whole.top - 4 && bottom <= whole.bottom + 4);
        });
        expect(inside).toBe(true);
        const moving = () => pictures.first().evaluate((image) => image.getAnimations().some(({ playState }) => playState === "running"));
        await expect.poll(moving, { timeout: 4_000 }).toBe(false);
        await panel(dialog).getByRole("button", { name: words.again }).click();
        expect(await moving()).toBe(true);
        // In a window as low as a phone on its side every item's panel is scrolled.
        if (size.height > 500) expect(await cutOff(panel(dialog))).toEqual([]);
        await shoot(page, `stickers-attitude-${language}`, size);

        await panel(dialog).locator(".shopBuy").click();
        await panel(dialog).getByRole("button", { name: words.confirm }).click();
        await expect(panel(dialog).getByRole("button", { name: words.owned, exact: true })).toBeDisabled();
        await shoot(page, `stickers-owned-${language}`, size);
      });
    }
  }
});

test.describe("an emblem", () => {
  const WORDS = {
    en: { tab: "Table", section: "Emblems", confirm: "Confirm", worn: "Equipped" },
    lv: { tab: "Galds", section: "Emblēmas", confirm: "Apstiprināt", worn: "Uzvilkts" }
  };

  for (const size of SIZES) {
    for (const language of ["en", "lv"] as const) {
      test(`is shown in the middle of a table, and is bought and put on (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const words = WORDS[language];
        const account = newAccount();
        const dialog = await openStore(page, size, { language, account });
        await pickTab(dialog, words.tab);
        await pickTab(dialog, words.section);
        // The game's own mark, the ten on sale and that of a team's crystal: those of the seasons wait.
        await expect(dialog.locator(".shopCard")).toHaveCount(12);
        await shoot(page, `emblems-${language}`, size);

        await card(dialog, "Wisdom Owl").click();
        const preview = panel(dialog).locator(".shopPreview");
        await expect(preview.locator('.table > img[src$="/emblem/owl.webp"]')).toBeVisible();
        const [round, picture] = await Promise.all([preview, preview.locator(".table > img")].map((part) => part.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)));
        expect([picture!.left >= round!.left, picture!.right <= round!.right, picture!.top >= round!.top, picture!.bottom <= round!.bottom]).toEqual([true, true, true, true]);
        expect(Math.abs(picture!.width - picture!.height)).toBeLessThanOrEqual(1);
        await expect(panel(dialog).locator(".shopBuy")).toBeInViewport({ ratio: 1 });
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
        expect(await cutOff(panel(dialog))).toEqual([]);
        await shoot(page, `emblem-${language}`, size);

        await panel(dialog).locator(".shopBuy").click();
        await panel(dialog).getByRole("button", { name: words.confirm }).click();
        await expect.poll(() => account.owned).toEqual(["emblem.owl"]);
        await shoot(page, `emblem-owned-${language}`, size);
      });
    }
  }
});

test.describe("a banner", () => {
  const WORN = { frame: "frame.gold-casino", plate: "plate.steel", title: "title.club-member" };

  for (const size of [...SIZES, { width: 320, height: 640 }]) {
    const phone = size.width <= 480;

    for (const language of ["en", "lv"]) {
      test(`is a wide picture, shown on the top of the player's own card, and is bought and put on (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const account: Account = { ...newAccount(), username: "Long_Name_Of_20_Char", owned: Object.values(WORN), loadout: WORN, saved: true };
        const dialog = await openStore(page, size, { language, account });
        await pickTab(dialog, language === "lv" ? "Identitāte" : "Identity");
        const section = dialog.getByRole("tab", { name: language === "lv" ? "Baneri" : "Banners" });
        await section.click();
        await expect(section).toBeInViewport({ ratio: 0.98 });
        await expect(dialog.locator(".shopCard")).toHaveCount(6);
        for (const each of await dialog.locator(".shopCard").all()) await expect(each).toBeInViewport({ ratio: 1 });
        const drawn = await dialog.locator(".shopCard").evaluateAll((cards) =>
          cards.map((each) => {
            const picture = each.querySelector(".shopCardArt > :is(img, .cardBanner)")!.getBoundingClientRect();
            return { fills: Math.abs(picture.width - each.clientWidth) <= 1, shape: Math.round((picture.width / picture.height) * 10) };
          })
        );
        expect(drawn).toEqual(Array.from({ length: 6 }, () => ({ fills: true, shape: 40 })));
        expect(new Set(await dialog.locator(".shopCard").evaluateAll((cards) => cards.map((each) => each.getBoundingClientRect().left))).size).toBe(phone ? 2 : 3);
        await shoot(page, `banners-${language}`, size);

        for (const name of ["Obsidian Art Deco", "Golden Vault"]) {
          await card(dialog, name).click();
          const preview = panel(dialog).locator(".shopPreview");
          await expect(preview.locator(".frameImg")).toBeVisible();
          const parts = await preview.evaluate((element) => {
            const whole = element.getBoundingClientRect();
            const all = [...element.querySelectorAll(".cardBanner, .frameImg, .cardName, .cardTitle")].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
            return { seen: all.length, inside: all.every(({ left, right, top, bottom }) => left >= whole.left && right <= whole.right && top >= whole.top && bottom <= whole.bottom) };
          });
          expect(parts).toEqual({ seen: phone ? 2 : 4, inside: true });
          await expect(panel(dialog).locator(".shopBuy")).toBeInViewport({ ratio: 1 });
          expect(await cutOff(panel(dialog))).toEqual([]);
          expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
          await shoot(page, `banner-${name.split(" ")[0]!.toLowerCase()}-${language}`, size);
        }

        await card(dialog, "Cosmic Club").click();
        await panel(dialog).locator(".shopBuy").click();
        await panel(dialog).getByRole("button", { name: language === "lv" ? "Lietot" : "Equip", exact: true }).click();
        await expect(card(dialog, "Cosmic Club")).toHaveAttribute("data-state", "worn");
        await expect.poll(() => account.loadout).toEqual({ ...WORN, banner: "banner.cosmic-club" });
        await dialog.locator(".shopCard").first().click();
        await expect(panel(dialog).locator(".cardBanner img")).toHaveCount(0);
        // Without a picture the standard ground is as wide as one.
        expect(await panel(dialog).locator(".shopPreview").evaluate((element) => Math.abs(element.clientWidth - element.querySelector(".cardBanner")!.getBoundingClientRect().width))).toBeLessThanOrEqual(1);
        await shoot(page, `banner-default-${language}`, size);
      });
    }
  }
});

test.describe("the vault", () => {
  const TILES = getFullSet();
  const engraved = (level: (index: number) => number): string[] => TILES.flatMap((tile, index) => Array.from({ length: level(index) }, (_, at) => `vault.${tileKey(tile)}.${at + 1}`));
  const FULL = engraved(() => 3);
  const HALF = engraved((index) => (index * 3) % 4);
  const tile = (dialog: Locator, key: string) => dialog.locator(`.vaultPick[data-tile="${key}"]`);
  const forge = (dialog: Locator, price: string) => panel(dialog).getByRole("button", { name: new RegExp(`^\\S+ · ${price}`, "u") });

  /** The short side of a tile on the screen, and whether it has the ornament or only the metal's edge. */
  const TILE_AT = [
    { ...SIZES[0], side: 48, ornament: true },
    { width: 1920, height: 945, side: 46, ornament: true },
    { ...SIZES[1], side: 33, ornament: false },
    { ...PHONE, side: 44, ornament: true },
    { width: 320, height: 640, side: 41, ornament: true }
  ] as const;

  for (const { side, ornament, ...size } of TILE_AT) {
    const phone = size.width <= 480;

    for (const language of ["en", "lv"]) {
      test(`shows all 28 tiles as they are engraved (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        test.setTimeout(60_000);
        const name = (what: string) => `vault-${what}-${size.height}-${language}`;
        const account: Account = { ...newAccount(200_000), owned: [...HALF, "mat.walnut"], loadout: language === "lv" ? { material: "mat.walnut" } : {}, saved: true };
        const dialog = await openStore(page, size, { language, account });
        await expect(dialog.locator(".vaultPick")).toHaveCount(28);
        const drawn = await dialog.locator(".vaultPyramid").evaluate((element) => {
          const scroll = element.closest(".shopScroll")!;
          const room = scroll.getBoundingClientRect();
          const tiles = [...element.querySelectorAll<HTMLElement>(".vaultPick .dominoTile")];
          const engravedTile = element.querySelector<HTMLElement>("[data-vault]")!;
          const probe = engravedTile.appendChild(document.createElement("i"));
          probe.style.cssText = `position: absolute; width: ${getComputedStyle(engravedTile, "::before").getPropertyValue("--v-drawing")}`;
          const ornament = probe.offsetWidth > 0;
          probe.remove();
          return {
            ornament,
            sides: [...new Set(tiles.map((each) => Math.round(each.getBoundingClientRect().width)))],
            across: tiles.every((each) => each.getBoundingClientRect().left >= room.left && each.getBoundingClientRect().right <= room.right),
            below: Math.max(...tiles.map((each) => each.getBoundingClientRect().bottom)) - room.bottom,
            sideways: scroll.scrollWidth - scroll.clientWidth
          };
        });
        expect(drawn).toMatchObject({ ornament, sides: [side], across: true, sideways: 0 });
        // A computer shows all seven rows, and so does a phone of the usual height.
        if (size.height !== 640) expect(drawn.below).toBeLessThanOrEqual(0);
        expect(await cutOff(dialog.locator(".vaultTop"))).toEqual([]);
        await shoot(page, name("half"), size);

        await tile(dialog, "5-6").click();
        const offer = panel(dialog).locator(".shopItemButtons .uiButton");
        await expect(offer).toBeInViewport({ ratio: 1 });
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
        expect(await cutOff(panel(dialog))).toEqual([]);
        const { inside, tiles } = await panel(dialog).locator(".shopPreview").evaluate((element) => {
          const whole = element.getBoundingClientRect();
          const all = [...element.querySelectorAll(".dominoTile")].map((each) => each.getBoundingClientRect());
          return { inside: all.every((each) => each.left >= whole.left - 0.5 && each.right <= whole.right + 0.5 && each.bottom <= whole.bottom + 0.5), tiles: all.map(({ width }) => Math.round(width)) };
        });
        expect({ inside, tiles }).toEqual({ inside: true, tiles: phone ? [40, 40] : [92, 92] });
        // The strip at the foot of a phone does not lie over the tile picked.
        await expect(tile(dialog, "5-6")).toBeInViewport({ ratio: 1 });
        await shoot(page, name("picked"), size);
        await offer.click();
        await expect(offer).toHaveCount(2);
        for (const button of await offer.all()) await expect(button).toBeInViewport({ ratio: 1 });
        expect(await cutOff(panel(dialog))).toEqual([]);
        await shoot(page, name("confirm"), size);

        const trumps = dialog.locator(".vaultSet").nth(1);
        await trumps.click();
        await expect(dialog.locator(".vaultPick:not([data-faint])")).toHaveCount(TILES.filter(isTrump).length);
        await shoot(page, name("set"), size);
        await trumps.click();
        await expect(dialog.locator("[data-faint]")).toHaveCount(0);
        await page.evaluate(() => void (document.documentElement.dataset.theme = "rain"));
        await shoot(page, name("rain"), size);
      });

      test(`is seen empty, and finished (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const account = newAccount();
        const dialog = await openStore(page, size, { language, account });
        await expect(dialog.getByRole("progressbar")).toHaveText("0 / 84");
        await tile(dialog, "0-0").click();
        await shoot(page, `vault-empty-${size.height}-${language}`, size);
        account.owned = [...FULL, "mat.marble"];
        account.loadout = { material: "mat.marble" };
        account.saved = true;
        await page.reload();
        await enterStore(page);
        await expect(dialog.getByRole("progressbar")).toHaveText("84 / 84");
        await tile(dialog, "0-0").click();
        await expect(panel(dialog).locator(".shopPreview .dominoTile")).toHaveCount(1);
        await expect(panel(dialog).locator(".shopItemButtons")).toHaveCount(0);
        expect(await cutOff(dialog.locator(".vaultTop"))).toEqual([]);
        const trophy = (await dialog.locator(".vaultTrophy img").boundingBox())!;
        expect([trophy.width, trophy.height]).toEqual([48, 48]);
        // The trophy takes no room from the tiles.
        if (size.height !== 640) expect(await dialog.locator(".shopScroll").evaluate((element) => element.querySelector(".vaultPyramid")!.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(phone ? 200 : 0);
        await shoot(page, `vault-full-${size.height}-${language}`, size);
      });
    }
  }

  /** The last tile of a set, what it costs, and what is said then. `go`: the section of the reward and what it is called there. */
  const COMPLETED = [
    { set: "doubles", last: "6-6", level: 2, needs: (key: string) => key[0] === key[2], price: 120_000, go: { en: "Titles", lv: "Tituli" }, reward: "Lord of Doubles", place: "title" },
    { set: "trumps", last: "1-6", level: 3, needs: (key: string) => key.includes("1") || key === "0-0", price: 380_000 },
    { set: "all", last: "5-6", level: 3, needs: () => true, price: 200_000, go: { en: "Backs", lv: "Muguriņas" }, reward: "Master Vault", place: "back" }
  ] as const;

  for (const { side: _side, ornament: _ornament, ...size } of [...TILE_AT, { width: 900, height: 700, side: 33, ornament: false }]) {
    for (const language of ["en", "lv"] as const) {
      for (const { set, last, level, needs, price, ...given } of COMPLETED) {
        test(`the last tile of a set tells what it gives, and leads to it (${set}, ${size.width}x${size.height}, ${language})`, async ({ page }) => {
          test.setTimeout(60_000);
          const have = TILES.map(tileKey).flatMap((key) => (needs(key) ? Array.from({ length: key === last ? level - 1 : level }, (_, at) => `vault.${key}.${at + 1}`) : []));
          const account: Account = { ...newAccount(), owned: have };
          const dialog = await openStore(page, size, { language, account });
          await tile(dialog, last).click();
          const offer = panel(dialog).locator(".shopItemButtons .uiButton").first();
          await offer.click();
          await offer.click();
          const news = dialog.locator(".vaultNews");
          await expect(news.locator("p")).toHaveCount(1);
          expect(account.balance).toBe(BALANCE - price);
          await expect(news).toBeInViewport({ ratio: 1 });
          // On a phone the pyramid scrolls under the strip, and so past the edge of its room.
          expect(await cutOff(size.width <= 480 ? news : dialog)).toEqual([]);
          // It stands in the panel, and lies over nothing of the vault.
          const over = await news.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return [...document.querySelectorAll<HTMLElement>(".vaultPick, .vaultTop, .shopPanel")].filter((each) => {
              const { left, right, top, bottom } = each.getBoundingClientRect();
              return left < box.right && right > box.left && top < box.bottom && bottom > box.top;
            }).map((each) => each.className);
          });
          expect(over.filter((name) => size.width > 480 || name !== "vaultPick")).toEqual(["shopPanel"]);
          if (set === "doubles") {
            // The next level is asked about in its place, so that both answers are in sight; it is there again after a no.
            await expect(offer).toHaveClass(/shopBuy/u);
            await expect(offer).toBeEnabled();
            await offer.click();
            const cancel = panel(dialog).locator(".shopCancel");
            await expect(cancel).toBeInViewport({ ratio: 1 });
            expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
            await cancel.click();
            await expect(news).toBeInViewport({ ratio: 1 });
          }
          await expect(dialog.locator(".vaultSet[data-done]")).toHaveCount(set === "all" ? 3 : 1);
          await expect(dialog.locator(".vaultTrophy")).toHaveCount(set === "all" ? 1 : 0);
          await expect(dialog.locator(".vaultPick .trumpSpark")).toHaveCount(set === "doubles" ? 0 : 8);
          await shoot(page, `reward-${set}-${size.height}-${language}`, size);
          if (!("go" in given)) return expect(news.getByRole("button")).toHaveCount(0);

          await news.getByRole("button", { name: given.go[language] }).click();
          const own = dialog.locator(".shopCard").last();
          await expect(own).toContainText(given.reward);
          await expect(own).toBeFocused();
          // Scrolled to by whole pixels, it may miss a part of one.
          await expect(own).toBeInViewport({ ratio: 0.99 });
          const words = panel(dialog).locator(".profileTitle");
          if (given.place === "title") expect(await words.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
          await shoot(page, `reward-${set}-owned-${size.height}-${language}`, size);
          await offer.click();
          await expect(own).toHaveAttribute("data-state", "worn");
          await expect.poll(() => account.loadout[given.place]).toMatch(/^reward\./u);
          expect(await cutOff(panel(dialog))).toEqual([]);
          await shoot(page, `reward-${set}-worn-${size.height}-${language}`, size);
          await page.reload();
          await enterStore(page);
          if (given.place === "title") await expect(page.locator(".lobbyProfileTitle")).toHaveText(given.reward);
        });
      }
    }
  }

  for (const size of SIZES)
    test(`a purchase is said in the place and size of the button it was made with (${size.width}x${size.height})`, async ({ page }) => {
      const dialog = await openStore(page, size);
      await tile(dialog, "6-6").click();
      const before = (await forge(dialog, "28,000").boundingBox())!;
      await forge(dialog, "28,000").click();
      const bought = panel(dialog).getByRole("button", { name: "Bought" });
      await expect(bought).toBeVisible();
      const now = (await bought.boundingBox())!;
      for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(now[side] - before[side]), side).toBeLessThan(1);
      await expect(bought).toHaveCount(0);
      await expect(forge(dialog, "120,000")).toBeEnabled();
    });

  test("a tile is forged, changes at once and is still so after a reload; a double click buys one level", async ({ page }) => {
    const account = newAccount();
    const dialog = await openStore(page, SIZES[0], { account });
    await tile(dialog, "3-6").click();
    await forge(dialog, "14,000").dblclick();
    await expect(tile(dialog, "3-6")).toHaveAccessibleName("3-6, Silver");
    await expect(dialog.getByRole("progressbar")).toHaveText("1 / 84");
    await expect(forge(dialog, "65,000")).toBeEnabled();
    expect(account.owned).toEqual(["vault.3-6.1"]);

    await page.reload();
    await enterStore(page);
    await expect(tile(dialog, "3-6")).toHaveAccessibleName("3-6, Silver");
  });

  test("the keyboard alone finds a tile, forges it from 100,000 on with a second yes, and is left on what comes next", async ({ page }) => {
    const account: Account = { ...newAccount(), owned: ["vault.6-6.1"] };
    const dialog = await openStore(page, SIZES[1], { account });
    await dialog.locator(".vaultSet").last().focus();
    await page.keyboard.press("Tab");
    await expect(tile(dialog, "0-0")).toBeFocused();
    for (const key of ["ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
    await expect(tile(dialog, "6-6")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tile(dialog, "6-6")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Tab");
    await expect(forge(dialog, "120,000")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(dialog).getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    // Held down, the key presses again and again: one level is bought, and nothing is asked about the next.
    await page.keyboard.down("Enter");
    await expect(tile(dialog, "6-6")).toHaveAccessibleName("6-6, Ace, Gold");
    await expect(forge(dialog, "380,000")).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(panel(dialog).getByRole("button", { name: "Cancel" })).toHaveCount(0);
    expect(account.owned).toEqual(["vault.6-6.1", "vault.6-6.2"]);
  });

  for (const motion of ["reduce", "no-preference"] as const)
    test(`the tile just forged lights up ${motion === "reduce" ? "not at all where less motion is asked for" : "once, for 0.45 s, and nothing is left running"}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      const dialog = await openStore(page, SIZES[0]);
      await tile(dialog, "5-6").click();
      await page.evaluate(() => {
        const seen: string[] = ((window as unknown as { lit: string[] }).lit = []);
        document.addEventListener("animationstart", (event) => {
          if (event.animationName === "vaultShimmer") seen.push(`${(event.target as Element).closest(".vaultPick, .shopPanel")?.className} ${getComputedStyle(event.target as Element).animationDuration}`);
        });
      });
      await forge(dialog, "14,000").click();
      await expect(tile(dialog, "5-6")).toHaveAccessibleName("5-6, Silver");
      await expect(forge(dialog, "65,000")).toBeEnabled();
      const lit = await page.evaluate(() => (window as unknown as { lit: string[] }).lit);
      expect(lit.sort()).toEqual(motion === "reduce" ? [] : ["shopPanel 0.45s", "vaultPick 0.45s"]);
      // The button that has just come back still changes its colours: those are no animations.
      const running = () => dialog.locator(".shopBody").evaluate((element) => element.getAnimations({ subtree: true }).filter((each) => each instanceof CSSAnimation && each.playState === "running").length);
      await expect.poll(running).toBe(0);
    });
});

test.describe("a title and a nameplate", () => {
  const LONG = "Long_Name_Of_20_Char";
  /** Whether words are cut off in their own box. */
  const cut = (words: Locator) => words.evaluateAll((all) => all.filter((word) => word.scrollWidth > word.clientWidth + 1).map((word) => word.textContent));

  for (const size of SIZES) {
    const phone = size.width === PHONE.width;

    for (const language of ["en", "lv"]) {
      test(`are cards of their own words, shown on the player with all they wear (${size.width}x${size.height}, ${language})`, async ({ page }) => {
        const worn = { frame: "frame.gold-casino", plate: "plate.steel", title: "title.club-member" };
        const account: Account = { ...newAccount(), username: LONG, owned: Object.values(worn), loadout: worn, saved: true };
        const dialog = await openStore(page, size, { language, account });
        const preview = panel(dialog).locator(".shopPreview");
        await pickTab(dialog, language === "lv" ? "Identitāte" : "Identity");

        await pickTab(dialog, language === "lv" ? "Tituli" : "Titles");
        await expect(dialog.locator(".shopCard")).toHaveCount(11);
        // The first is the title earned, in the player's language.
        await expect(dialog.locator(".shopCardWord").first()).toHaveText(language === "lv" ? "Students" : "Student");
        expect(await cut(dialog.locator(".shopCardWord"))).toEqual([]);
        await card(dialog, "Tile Alchemist").click();
        await expect(preview.locator(".profileTitle")).toHaveText("Tile Alchemist");
        await expect(preview.locator(".profileTitle")).toBeVisible();
        await expect(preview.locator(".frameImg")).toBeVisible();
        expect(await cut(preview.locator(".profileTitle"))).toEqual([]);
        // On a phone the strip's avatar is small, but its words are as large as words must be.
        expect(await preview.locator(".profileTitle").evaluate((title) => title.getBoundingClientRect().height)).toBeGreaterThanOrEqual(12);
        await expect(preview.locator('[data-plate="steel"]')).toHaveCount(1);
        const buy = panel(dialog).getByRole("button", { name: language === "lv" ? /^Pirkt/u : /^Buy/u });
        await expect(buy).toBeInViewport({ ratio: 1 });
        expect(await panel(dialog).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
        await shoot(page, `title-${language}`, size);
        await dialog.locator(".shopCard").first().click();
        await expect(preview.locator(".profileTitle")).toHaveText(language === "lv" ? "Students" : "Student");
        await shoot(page, `title-default-${language}`, size);

        await pickTab(dialog, language === "lv" ? "Plāksnītes" : "Nameplates");
        await expect(dialog.locator(".shopCard")).toHaveCount(7);
        await expect(dialog.locator(".shopCardPlate")).toHaveText(Array.from({ length: 7 }, () => LONG));
        await card(dialog, "Aurora").click();
        await expect(preview.locator('[data-plate="aurora"]')).toBeVisible();
        const inside = await preview.evaluate((element) => {
          const [whole, plate] = [element.getBoundingClientRect(), element.querySelector(".plate")!.getBoundingClientRect()];
          return plate.left >= whole.left && plate.right <= whole.right && plate.bottom <= whole.bottom;
        });
        expect(inside).toBe(true);
        await expect(buy).toBeInViewport({ ratio: 1 });
        await shoot(page, `plate-${language}`, size);
        await dialog.locator(".shopCard").first().click();
        await expect(preview.locator(".frameImg")).toBeVisible();
        await expect(preview.locator("[data-plate]")).toHaveCount(0);
        await shoot(page, `plate-default-${language}`, size);
      });
    }

    test(`are bought and seen in the lobby at once (${size.width}x${size.height})`, async ({ page }) => {
      const dialog = await openStore(page, size);
      await pickTab(dialog, "Identity");
      for (const [section, name, price] of [["Titles", "Night Owl", "20,000"], ["Nameplates", "Steel", "50,000"]] as const) {
        await pickTab(dialog, section);
        await card(dialog, name).click();
        await panel(dialog).getByRole("button", { name: `Buy · ${price}` }).click();
        await panel(dialog).getByRole("button", { name: "Equip", exact: true }).click();
        await expect(panel(dialog).getByRole("button", { name: "Equipped" })).toBeDisabled();
        await shoot(page, `bare-${section}`, size);
      }
      await expect(page.locator(".lobbyProfileTitle")).toHaveText("Night Owl");
      await expect(page.locator(".lobbyProfileName")).toHaveAttribute("data-plate", "steel");
      expect(phone ? await dialog.evaluate((element) => element.scrollWidth - element.clientWidth) : 0).toBe(0);
    });
  }
});

test.describe("on a phone the items are small", () => {
  test("five backs in a row, each a quarter of a card and with a price that can be read", async ({ page }) => {
    const dialog = await openStore(page, PHONE, { wholeCatalogue: true });
    await pickTab(dialog, "Backs");
    const cells = await dialog.locator(".shopGrid > li").evaluateAll((elements) =>
      elements.map((element) => {
        const { top, width, height } = element.getBoundingClientRect();
        return { top, area: width * height };
      })
    );
    expect(cells.filter(({ top }) => top === cells[0]?.top)).toHaveLength(5);
    for (const { area } of cells) expect(area).toBeLessThanOrEqual((178 * 152) / 4);
  });

  for (const width of [390, 360, 320]) {
    test(`no price is wider than its cell, in any section (${width}px)`, async ({ page }) => {
      const dialog = await openStore(page, { width, height: 780 }, { wholeCatalogue: true });
      for (const tab of ["Tiles", "Identity", "Table"]) {
        await pickTab(dialog, tab);
        const sections = await dialog.getByRole("tablist", { name: tab }).getByRole("tab").allTextContents();
        // The vault has no prices among its tiles, only in its panel.
        for (const section of sections.filter((name) => name !== "Vault")) {
          await pickTab(dialog, section);
          const prices = await dialog.locator(".shopCardPrice").evaluateAll((elements) =>
            elements.map((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const cell = element.closest("li")?.getBoundingClientRect().width ?? 0;
              return { text: element.textContent, fits: range.getBoundingClientRect().width <= cell, size: Number.parseFloat(getComputedStyle(element).fontSize) };
            })
          );
          expect(prices.length).toBeGreaterThan(0);
          expect(prices.filter(({ fits, size }) => !fits || size < 13), `${tab}, ${section}`).toEqual([]);
        }
      }
    });
  }

  for (const [width, inRow] of [[390, 5], [360, 3]] as const) {
    test(`the levels of the Sage are ${inRow} in a row, and no two prices touch (${width}px)`, async ({ page }) => {
      const dialog = await openStore(page, { width, height: 780 });
      await pickTab(dialog, "Advisor");
      await expect(dialog.locator(".shopCard")).toHaveCount(5);
      const marks = await dialog.locator('.shopCard:not([data-state="soon"]) .shopCardPrice, .shopCard[data-state="soon"] .shopCardTag').evaluateAll((elements) =>
        elements.map((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { left, right, top } = range.getBoundingClientRect();
          return { left, right, top: Math.round(top), size: Number.parseFloat(getComputedStyle(element).fontSize) };
        })
      );
      const first = marks.filter(({ top }) => Math.abs(top - (marks[0]?.top ?? 0)) < 8);
      expect(first).toHaveLength(inRow);
      first.slice(1).forEach(({ left }, at) => expect(left - (first[at]?.right ?? 0)).toBeGreaterThanOrEqual(5));
      for (const { left, right, size } of marks) {
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
        expect(size).toBeGreaterThanOrEqual(13);
      }
    });
  }

  test("the item picked is a strip at the foot, and the last row can be scrolled clear of it", async ({ page }) => {
    const dialog = await openStore(page, PHONE, { wholeCatalogue: true });
    await pickTab(dialog, "Backs");
    await expect(panel(dialog)).toHaveCount(0);
    const last = dialog.locator(".shopCard").last();
    await last.scrollIntoViewIfNeeded();
    await last.click();
    const strip = await panel(dialog).evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
    expect(strip.bottom).toBeCloseTo(PHONE.height, 0);
    expect(strip.height).toBeLessThanOrEqual(PHONE.height * 0.4);
    await expect.poll(() => last.evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(strip.top);
    await page.keyboard.press("Escape");
    await expect(panel(dialog)).toHaveCount(0);
    await expect(last).toBeFocused();
    await expect(dialog).toBeVisible();
  });
});
