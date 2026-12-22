import { expect, type Locator, type Page, test } from "@playwright/test";

import { PUBLIC_PAGES } from "../../apps/web/lib/publicPages";
import { PUBLIC_ROUTES } from "../../apps/web/lib/site";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";

type ViewportCase = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly lobbyMode: "desktop" | "compact";
};

const layoutViewports: readonly ViewportCase[] = [
  { name: "full-hd", width: 1920, height: 1080, lobbyMode: "desktop" },
  { name: "laptop", width: 1366, height: 768, lobbyMode: "desktop" },
  { name: "hd", width: 1280, height: 720, lobbyMode: "desktop" },
  { name: "tablet-landscape", width: 1024, height: 768, lobbyMode: "desktop" },
  { name: "compact-tablet", width: 900, height: 650, lobbyMode: "compact" }
];

test.describe("layout regression", () => {
  for (const viewport of layoutViewports) {
    test(`lobby key surfaces fit in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      await expect(page).toHaveTitle(/Domino Poker/);
      await expect(page.locator(".lobbyShell")).toBeVisible();
      await expectInsideViewport(page.locator(".lobbyTopBar"), viewport, "lobby top bar");
      await expectInsideViewport(page.locator(".lobbyContent"), viewport, "lobby content");

      if (viewport.lobbyMode === "compact") {
        await expect(page.locator(".modeWheel")).toBeHidden();
        await expect(page.locator(".compactLobbyPanel")).toBeVisible();
        await expectInsideViewport(page.locator(".compactLobbyPanel"), viewport, "compact lobby panel");
        await expectInsideViewport(page.locator(".compactPlayButton"), viewport, "compact play button");
      } else {
        await expect(page.locator(".modeWheel")).toBeVisible();
        await expect(page.locator(".compactLobbyPanel")).toBeHidden();
        await expectInsideViewport(page.locator(".modeWheel"), viewport, "desktop lobby wheel");
        await expectInsideViewport(page.locator(".playButton:not(.multiplayerButton)"), viewport, "desktop play button");
      }
    });

    test(`game table stage fits in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      await clickVisiblePlayButton(page, viewport.lobbyMode);
      await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();

      await expectInsideViewport(page.locator(".fixedStage"), viewport, "fixed game stage");
      await expectInsideViewport(page.locator(".table"), viewport, "game table");
      await expectInsideViewport(page.locator(".infoPanel"), viewport, "score panel");

      await expect(page.locator(".playerProfile")).toHaveCount(4);
      await expect(page.locator(".humanTileButton")).toHaveCount(7);
      await expect(page.locator(".hiddenTile")).toHaveCount(21);

      await expectAllInsideViewport(page.locator(".playerProfile"), viewport, "player profile");
      await expectAllInsideViewport(page.locator(".humanTileButton"), viewport, "human tile");
      await expectAllInsideViewport(page.locator(".hiddenTile"), viewport, "opponent hidden tile");
    });
  }
});

// The Dealer sign and a turn's clock stand under a seat's numbers, between its circle and its tiles.
test.describe("the numbers beside an avatar", () => {
  for (const viewport of layoutViewports.slice(0, 2)) {
    test(`stay clear of the circles and the tiles in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);
      await clickVisiblePlayButton(page, viewport.lobbyMode);
      await expect(page.locator(".hiddenTile")).toHaveCount(21);
      await expect(page.locator(".playerStats .dealerBadge")).toHaveCount(1);

      // From the lowest line written on an avatar to the ring's inner edge: the ring of a seat that deals or
      // plays is thicker. In a frame, as the bots', the line stands where it does inside the usual ring.
      const lines = await page.locator(".playerProfileWrap").evaluateAll((avatars) =>
        avatars.map((avatar) => {
          const circle = avatar.querySelector<HTMLElement>(".playerProfile")!;
          const scale = avatar.getBoundingClientRect().height / (avatar as HTMLElement).offsetHeight;
          const ring = (avatar.classList.contains("avatarFramed") ? 2 : circle.clientTop) * scale;
          const lowest = Math.max(...[...avatar.querySelectorAll(".profileName, .profileTitle")].map((line) => line.getBoundingClientRect().bottom));
          return avatar.getBoundingClientRect().bottom - ring - lowest;
        })
      );
      expect(lines).toHaveLength(4);
      for (const line of lines) expect(line, "the place of an avatar's lowest line").toBeCloseTo(lines[0]!, 0);
      expect(await seatNumbersOver(page), "as dealt").toEqual([]);

      // The longest words of any language, and in every seat both the sign and the multiplayer clock.
      await page.locator(".playerStats").evaluateAll((blocks) => {
        const row = document.querySelector(".dealerBadge")!.parentElement!.cloneNode(true) as HTMLElement;
        row.querySelector(".dealerBadge")!.textContent = "Раздавальнік";
        row.insertAdjacentHTML("beforeend", '<div class="mpSeatTimer">30s</div>');
        for (const block of blocks) {
          block.querySelectorAll(".statsLabel").forEach((label) => (label.textContent = "Vyhlásené zdvihy"));
          block.querySelector(".dealerBadge")?.parentElement?.remove();
          block.append(row.cloneNode(true));
        }
      });
      expect(await seatNumbersOver(page), "the longest words").toEqual([]);
      // The number is whole inside its block, after a label that was shortened where it had to be.
      const cut = await page.locator(".playerStats").evaluateAll((blocks) =>
        blocks.map((block) => {
          const label = block.querySelector(".statsLabel")!;
          const number = document.createRange();
          number.selectNodeContents(label.parentElement!);
          number.setStartAfter(label);
          const box = number.getBoundingClientRect();
          const inside = box.width > 0 && box.left >= label.getBoundingClientRect().right - 0.5 && box.right <= block.getBoundingClientRect().right + 0.5;
          return { inside, shortened: label.scrollWidth > label.clientWidth };
        })
      );
      // Drawn in the order left, top, right, bottom.
      expect(cut).toEqual([false, true, false, true].map((shortened) => ({ inside: true, shortened })));
    });
  }
});

/** What of the seats' numbers, signs and clocks lies over a tile, or over a circle as round as it is drawn. */
function seatNumbersOver(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const others = [...document.querySelectorAll(".humanTileButton, .hiddenTile, .playerProfile")];
    return [...document.querySelectorAll(".statsLine, .dealerBadge, .mpSeatTimer")].flatMap((part) => {
      const a = part.getBoundingClientRect();
      return others
        .filter((other) => {
          const b = other.getBoundingClientRect();
          if (other.matches(".playerProfile")) {
            const [x, y] = [b.left + b.width / 2, b.top + b.height / 2];
            const nearest = Math.hypot(Math.max(a.left - x, 0, x - a.right), Math.max(a.top - y, 0, y - a.bottom));
            return nearest < b.width / 2 - 0.5;
          }
          return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        })
        .map((other) => `${part.className} over ${other.className}`);
    });
  });
}

// Publiskās navigācijas bloks lobijā (`.lobbyAbout`, plāna 8.3 / 12.2).
//
// Divi izmēri APZINĀTI: virs 820px tas ir `position: absolute` čaulas apakšā, zem tā
// (`public-pages.css` media query) pāriet parastā plūsmā ritināmā čaulā. Tie ir divi
// atšķirīgi izkārtojuma režīmi, tāpēc viens izmērs neko nepierādītu par otru.
//
// Mobilais portrets ir jauns arī pašam failam: līdz šim mazākais bija 900×650.
const publicNavViewports: readonly ViewportCase[] = [
  { name: "hd", width: 1280, height: 720, lobbyMode: "desktop" },
  { name: "mobile-portrait", width: 390, height: 844, lobbyMode: "compact" }
];

test.describe("public navigation in lobby", () => {
  for (const viewport of publicNavViewports) {
    test(`public links stay visible and clear of game controls in ${viewport.name}`, async ({
      page
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      const about = page.locator(".lobbyAbout");
      // Bloks nekad netiek slēpts — `public-pages.css` to nosaka tieši. Nogriezts vai
      // paslēpts teksts būtu slēpšana, ko plāna 8.3 aizliedz.
      await expect(about, "public nav block should exist in every size").toHaveCount(1);

      // Bloks nedrīkst būt NOGRIEZTS: `.lobbyShell` ir `overflow: hidden`, tāpēc viss, kas
      // iziet ārpus čaulas, pazūd neatgriezeniski. Tas ir īstais slēpšanas risks.
      //
      // Prasība "pilnībā skatā" šeit APZINĀTI NETIEK izvirzīta: pie 1280×720 čaula ir 764px
      // augsta (apakšējais padding tur vietu tieši šim blokam), tāpēc dokuments ritinās ~44px
      // un bloks sākas tieši zem locījuma. Tas ir izkārtojuma fakts, ne defekts — mērīts, ne
      // pieņemts. Nogriešana un pārklāšanās ir tas, kas jāsargā.
      await expectInsideContainer(about, page.locator(".lobbyShell"), "public nav block");
      await about.scrollIntoViewIfNeeded();
      await expect(about).toBeVisible();

      // Tieši šīs būves publisko lapu saites (piecas; sešas ar Classic Domino) — KOPU
      // vienādība, nevis skaits un forma: dublētas derīgi izskatošās adreses citādi izietu cauri.
      const hrefs = await about.locator("a[href]").evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("href") ?? "")
      );
      expect([...hrefs].sort(), "lobby public link set").toEqual(
        [...PUBLIC_PAGES.map((item) => PUBLIC_ROUTES.en[item])].sort()
      );

      // KODOLS: jaunās saites nedrīkst pārklāt spēles vadīklas.
      const play = await visiblePlayButton(page);
      await expectNoOverlap(about, play, "public nav block", "play button");
      await expectNoOverlap(about, page.locator(".lobbyTopBar"), "public nav block", "top bar");
    });

    test(`single-player still launches with public links present in ${viewport.name}`, async ({
      page
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      // `main-flow.spec.ts` jau pierāda pilnu SP partiju un `multiplayer-smoke.spec.ts` — MP
      // istabu; tie netiek dublēti. Šeit tiek pierādīts tikai tas, kas ir JAUNS: palaišana
      // joprojām strādā ŠAJOS izmēros, kur publisko saišu bloks ir klāt.
      const play = await visiblePlayButton(page);
      await play.click();
      await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();
    });
  }

  // MP ieejas poga ir DIVAS atšķirīgas pogas (`.multiplayerButton` un
  // `.compactMultiplayerButton`), un līdz šim neviens tests nepieskārās kompaktajai.
  for (const viewport of publicNavViewports) {
    test(`multiplayer entry point stays reachable next to the public links in ${viewport.name}`, async ({
      page
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      const multiplayer = page.getByRole("button", { name: "Multiplayer", exact: true });
      const visible = multiplayer.filter({ visible: true }).first();
      await expect(visible, "no visible multiplayer button").toBeVisible();
      await expectNoOverlap(
        page.locator(".lobbyAbout"),
        visible,
        "public nav block",
        "multiplayer button"
      );

      // Redzamība un nepārklāšanās NAV darbība. `multiplayer-smoke.spec.ts` klikšķina tikai
      // darbvirsmas pogu, tāpēc kompaktā `.compactMultiplayerButton` līdz šim nekad nav bijusi
      // nospiesta nevienā testā. Šeit tā tiek nospiesta un tiek prasīta MP lobija virsma;
      // pilnu istabas izveidi un partiju joprojām sedz `multiplayer-smoke.spec.ts`.
      await visible.click();
      await expect(
        page.getByRole("button", { name: /Create room/ }).first(),
        "multiplayer lobby did not open"
      ).toBeVisible();
    });
  }
});

// The owner's rule for the lobby: no part of it lies over another, at any size.
//
// It is held where the page is first shown AND where it is scrolled to its end: the
// compact lobby is taller than a phone's window (about 830 px in a 640 px one), and a
// top bar that stays in the window while the page scrolls under it ends up over the coin
// and the two plates beside it. The sizes are phones from the smallest up, a tablet held
// upright (the mobile version in a window wider than its column), the two commonest
// laptops' windows, and 1280x720, where the desktop lobby too is 44 px taller than its
// window.
//
// The languages: the two the public section is written in (the block's links are in one
// of them) and Belarusian, whose words under the plates and on the buttons are the longest.
const lobbySizes: readonly (readonly [number, number])[] = [
  [320, 568],
  [320, 640],
  [360, 640],
  [375, 667],
  [375, 812],
  [414, 896],
  [768, 1024],
  [1280, 720],
  [1366, 768],
  [1920, 1080]
];
const lobbyLanguages = ["en", "lv", "be"] as const;

/** The lobby's parts, each by what a player would call it. */
const LOBBY_PARTS: Readonly<Record<string, string>> = {
  "top bar button": ".lobbyTopBar > *",
  "Weekly Cup plate": "[data-cup-branch] .cupBranchBg",
  "Weekly Cup timer": "[data-cup-branch] .cupBranchText",
  "game plate": ".gameBranch .gameBranchBg",
  "game plate words": ".gameBranch .gameBranchText",
  coin: ".compactLobbyLogo, .modeWheelLogo",
  profile: ".lobbyProfile",
  "rounds selector": ".compactRoundSelector",
  "play button": ".compactPlayButton, .compactMultiplayerButton, .playButton",
  "public links": ".lobbyAbout"
};
/** On the wheel a plate's words are written on the plate itself: those two are one part. */
const WRITTEN_ON: Readonly<Record<string, string>> = {
  "Weekly Cup timer": "Weekly Cup plate",
  "game plate words": "game plate"
};

test.describe("no part of the lobby lies over another", () => {
  for (const [width, height] of lobbySizes) {
    test(`at ${width}x${height}, first shown and scrolled to the end`, async ({ page }) => {
      // The lobby of the mobile version: the wheel's panel, in a page that scrolls.
      const compact = width <= 820 || height <= 680;
      await page.setViewportSize({ width, height });
      // In a run with the cup the lobby has its plate and a signed-in profile: the fullest lobby.
      if (CUP_RUN) await mockCup(page, STATES.registered);

      for (const language of lobbyLanguages) {
        await page.addInitScript((code) => window.localStorage.setItem("domino-poker-locale", code), language);
        await page.goto("/");
        await expect(page.locator(".lobbyAbout")).toBeVisible();
        if (CUP_RUN) await expect(page.locator("[data-cup-branch]:visible")).toHaveCount(1);
        const where = `${language} ${width}x${height}`;

        // Measured once the lobby has settled: beside a signed-in profile the other game's
        // plate is drawn at the wheel's right for a moment (about 150 ms, under the profile)
        // before it takes its place above it.
        await expect.poll(() => overlapsOf(page), { message: `${where}, first shown` }).toEqual([]);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        expect(await overlapsOf(page), `${where}, scrolled to the end`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where} scrolls sideways`).toBe(0);

        // The mobile version has the links alone, in a column as wide as the buttons above
        // it; the description is the desktop lobby's.
        await expect(page.locator(".lobbyAboutLinks a"), where).toHaveCount(PUBLIC_PAGES.length);
        await expect(page.locator(".lobbyAboutText"), where).toBeVisible({ visible: !compact });
        if (compact) {
          const play = await page.locator(".compactPlayButton").boundingBox();
          const links = await page.locator(".lobbyAboutLinks").boundingBox();
          expect({ x: links?.x, width: links?.width }, `${where}: the links' column`).toEqual({ x: play?.x, width: play?.width });
        }
      }
    });
  }
});

test("the top bar is in the window above the cup's layer, wherever the page was scrolled to", async ({ page }) => {
  test.skip(!CUP_RUN, "the layer is the Weekly Cup's: a run with CUP_E2E=1");
  // 1280x720: the desktop lobby, 44 px taller than its window. The bar scrolls away with
  // the page; the layer holds to the window, and the bar above it must too.
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockCup(page, STATES.registered);
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY), "the lobby is no taller than the window: nothing to prove").toBeGreaterThan(20);
  const settings = page.locator(".lobbyTopBar > :last-child");
  expect((await settings.boundingBox())?.y, "the bar scrolls away with the page").toBeLessThan(0);

  await page.locator("[data-cup-branch]:visible").click();
  await expect(page.locator(".cupArena")).toBeVisible();
  await expectAllInsideViewport(page.locator(".lobbyTopBar > *"), { name: "hd", width: 1280, height: 720, lobbyMode: "desktop" }, "top bar button above the layer");
});

/** Every pair of the lobby's visible parts whose boxes share more than half a pixel, as "a over b". */
function overlapsOf(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ parts, writtenOn }) => {
      const boxes = Object.entries(parts).flatMap(([part, selector]) =>
        [...document.querySelectorAll<HTMLElement>(selector)]
          .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden")
          .map((element) => ({ part, box: element.getBoundingClientRect() }))
      );
      const found: string[] = [];
      boxes.forEach((a, index) => {
        for (const b of boxes.slice(index + 1)) {
          if (a.part === b.part || writtenOn[a.part] === b.part || writtenOn[b.part] === a.part) continue;
          const shared = {
            width: Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left),
            height: Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
          };
          if (shared.width > 0.5 && shared.height > 0.5) found.push(`${a.part} over ${b.part} by ${Math.round(shared.width)}x${Math.round(shared.height)}`);
        }
      });
      return found;
    },
    { parts: LOBBY_PARTS, writtenOn: WRITTEN_ON }
  );
}

/** Lobijs pārslēdzas starp diviem izkārtojumiem; testam jāstrādā abos. */
async function visiblePlayButton(page: Page): Promise<Locator> {
  const compact = page.locator(".compactPlayButton");
  if (await compact.isVisible()) return compact;
  const desktop = page.locator(".playButton:not(.multiplayerButton)");
  await expect(desktop, "neither compact nor desktop play button is visible").toBeVisible();
  return desktop;
}

/**
 * Elements pilnībā ietilpst konteinerā. Vajadzīgs tur, kur konteineram ir `overflow: hidden`:
 * tad izeja ārpus tā nozīmē neatgriezenisku nogriešanu, ko `toBeVisible()` nepamana.
 */
async function expectInsideContainer(inner: Locator, outer: Locator, label: string) {
  await expect(inner, `${label} should be visible`).toBeVisible();
  const box = await inner.boundingBox();
  const container = await outer.boundingBox();
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  expect(container, `${label} container should have a bounding box`).not.toBeNull();
  if (!box || !container) return;

  const tolerance = 1;
  expect(box.x, `${label} left edge should be inside its container`).toBeGreaterThanOrEqual(
    container.x - tolerance
  );
  expect(box.y, `${label} top edge should be inside its container`).toBeGreaterThanOrEqual(
    container.y - tolerance
  );
  expect(box.x + box.width, `${label} right edge should be inside its container`).toBeLessThanOrEqual(
    container.x + container.width + tolerance
  );
  expect(
    box.y + box.height,
    `${label} bottom edge should be inside its container (clipped by overflow: hidden)`
  ).toBeLessThanOrEqual(container.y + container.height + tolerance);
}

/**
 * Divi elementi nedrīkst pārklāties. Salīdzina taisnstūru krustojumu, nevis tikai to, ka
 * abi ir redzami: `toBeVisible()` ir patiess arī tad, kad viens elements guļ virs otra.
 */
async function expectNoOverlap(a: Locator, b: Locator, labelA: string, labelB: string) {
  const boxA = await a.boundingBox();
  const boxB = await b.boundingBox();
  expect(boxA, `${labelA} should have a bounding box`).not.toBeNull();
  expect(boxB, `${labelB} should have a bounding box`).not.toBeNull();
  if (!boxA || !boxB) return;

  const overlapX = Math.min(boxA.x + boxA.width, boxB.x + boxB.width) - Math.max(boxA.x, boxB.x);
  const overlapY = Math.min(boxA.y + boxA.height, boxB.y + boxB.height) - Math.max(boxA.y, boxB.y);
  const overlaps = overlapX > 1 && overlapY > 1;
  expect(overlaps, `${labelA} must not overlap ${labelB}`).toBe(false);
}

async function prepareLayoutPage(page: Page) {
  await page.goto("/");
}

async function clickVisiblePlayButton(page: Page, lobbyMode: ViewportCase["lobbyMode"]) {
  const playButton = lobbyMode === "compact" ? page.locator(".compactPlayButton") : page.locator(".playButton:not(.multiplayerButton)");
  await expect(playButton).toBeVisible();
  await playButton.click();
}

async function expectAllInsideViewport(locator: Locator, viewport: ViewportCase, label: string) {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    await expectInsideViewport(locator.nth(index), viewport, `${label} ${index + 1}`);
  }
}

async function expectInsideViewport(locator: Locator, viewport: ViewportCase, label: string) {
  await expect(locator, `${label} should be visible`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  if (!box) return;

  const tolerance = 1;
  expect(box.x, `${label} left edge should be inside viewport`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.y, `${label} top edge should be inside viewport`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.x + box.width, `${label} right edge should be inside viewport`).toBeLessThanOrEqual(viewport.width + tolerance);
  expect(box.y + box.height, `${label} bottom edge should be inside viewport`).toBeLessThanOrEqual(viewport.height + tolerance);
}

test("a dialog uses a phone's width: the new multiplayer room's, as the settings'", async ({ page }) => {
  const width = 390;
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/");
  await page.locator(".compactMultiplayerButton").click();
  await page.getByRole("button", { name: /Create room/ }).first().click();
  const dialog = page.getByRole("dialog");
  // Once it has finished coming in: near the screen's edges, over neither of them.
  await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(width * 0.88);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
});

test("with less motion a changed style is in place at once, not a frame later", async ({ page }) => {
  await page.goto("/");
  const top = await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement("div"));
    box.style.cssText = "position: fixed; top: 10px";
    box.getBoundingClientRect();
    box.style.top = "90px";
    return box.getBoundingClientRect().top;
  });
  expect(top).toBe(90);
});
