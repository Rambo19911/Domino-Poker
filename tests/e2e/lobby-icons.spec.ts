import { expect, type Page } from "@playwright/test";

import { LAPTOP, OWNERS, PHONE, playServer, type Size } from "./decor-parts";
import { test } from "./strong-computer";
import { mockUpdate, openAt } from "./update-mocks";

// The signs on the buttons of both lobbies: reliefs of one sheet, in the colours of the look. A picture that moves
// inside its own file (an SVG with `@keyframes` or `<animate>`) has the page work in every frame, and the page then
// works out the styles of all that moves on it again: with leaves falling, half of all it does. So a sign moves by
// CSS, and only under the pointer, the finger or the keyboard's focus.

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "no-preference" }));

/** The league's button has no sign, but a medal. */
const LOBBIES = { main: ".lobbyTopBar button:has(> .reliefIcon)", multiplayer: ":is(.mpLobbyHeaderActions, .mplHeaderButtons) button" } as const;

/** A lobby of an account, once all the buttons of its bar are there: the later ones move the others along. */
async function visit(page: Page, lobby: keyof typeof LOBBIES = "main", size: Size = OWNERS): Promise<void> {
  if (lobby === "multiplayer") await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await playServer(page, { size }, () => []);
  await page.goto("/");
  await expect(page.locator(`${LOBBIES[lobby]}:visible`)).toHaveCount(lobby === "multiplayer" ? 3 : size === PHONE ? 6 : 8);
}

/** The addresses of all the files that are drawn in a part of the page now, seen or not. */
const drawnFiles = (page: Page, part: string): Promise<readonly string[]> =>
  page.locator(part).evaluateAll((all) => {
    const files = all.flatMap((element) => {
      if (element.getClientRects().length === 0) return [];
      const styles = [undefined, "::before", "::after"].map((side) => getComputedStyle(element, side)).filter(({ visibility, content }) => visibility === "visible" && content !== "none");
      const inStyles = styles.flatMap(({ backgroundImage, maskImage, borderImageSource, content }) => [...[backgroundImage, maskImage, borderImageSource, content].join(" ").matchAll(/url\("([^"]+)"\)/gu)].map(([, url]) => url!));
      return element instanceof HTMLImageElement && getComputedStyle(element).visibility === "visible" ? [...inStyles, element.currentSrc] : inStyles;
    });
    return [...new Set(files)];
  });

/** Of these, the SVG files that move by themselves. */
const movingOf = (page: Page, files: readonly string[]): Promise<readonly string[]> =>
  page.evaluate(async (urls) => {
    const moving = await Promise.all(urls.map(async (url) => /@keyframes|<animate|<set[\s>]/u.test(await (await fetch(url)).text())));
    return urls.filter((_, nth) => moving[nth]).map((url) => new URL(url).pathname);
  }, files.filter((url) => /\.svg(\?|#|$)|^data:image\/svg/u.test(url)));

/** How each sign of the bar stands: "none" is where it rests. */
const placesOf = (page: Page): Promise<readonly string[]> => page.locator(`${LOBBIES.main} > .reliefIcon`).evaluateAll((signs) => signs.map((sign) => getComputedStyle(sign).transform));

const SHEET = "/assets/icons/icons.webp";

test("the lobby asks for one picture of signs, and for none beside it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await visit(page);
  await page.waitForLoadState("networkidle");
  expect([...new Set(asked.filter((path) => path.startsWith("/assets/icons/")))]).toEqual([SHEET]);
});

test("the bar draws nothing but that picture, and the league's medal", async ({ page }) => {
  await visit(page);
  expect((await drawnFiles(page, ".lobbyTopBar :not(.lobbyLeagueMedal > img)")).map((url) => new URL(url).pathname)).toEqual([SHEET]);
});

test("no picture in the lobby, the background too, moves inside its own file", async ({ page }) => {
  await visit(page);
  const files = await drawnFiles(page, "body *");
  expect(files.length).toBeGreaterThan(1);
  expect(files.filter((url) => url.includes("/assets/backgrounds/"))).toHaveLength(1);
  expect(await movingOf(page, files)).toEqual([]);
});

for (const lobby of ["main", "multiplayer"] as const)
  for (const size of [LAPTOP, PHONE])
    test(`the ${lobby} lobby at ${size.width}x${size.height}: each button has its sign, 32 px large and in its middle`, async ({ page }) => {
      await visit(page, lobby, size);
      const signs = await page.locator(`${LOBBIES[lobby]}:visible`).evaluateAll((buttons) =>
        buttons.map((button) => {
          const [around, sign] = [button, button.querySelector(":scope > .reliefIcon")!].map((element) => element.getBoundingClientRect());
          return [around!.width, sign!.width, sign!.height, around!.x + around!.width / 2 - (sign!.x + sign!.width / 2), around!.y + around!.height / 2 - (sign!.y + sign!.height / 2)].map((value) => Math.round(value * 10) / 10);
        })
      );
      expect(signs).toEqual(signs.map(() => [48, 32, 32, 0, 0]));
    });

// A phone's table is drawn in a size of its own, and its buttons with it.
for (const size of [LAPTOP, PHONE])
  test(`a table at ${size.width}x${size.height}: the sign on the way out fills about half of its button, in its middle`, async ({ page }) => {
    await page.setViewportSize(size);
    await mockUpdate(page, { place: "mp-table", signedIn: true });
    await openAt(page, "mp-table");
    const out = page.locator(size === PHONE ? ".mpmLeaveButton" : ".exitButton");
    await expect(out).toBeVisible();
    const [around, sign] = [(await out.boundingBox())!, (await out.locator(".reliefIcon").boundingBox())!];
    expect(sign.width / around.width).toBeGreaterThan(0.45);
    expect(sign.width / around.width).toBeLessThan(0.7);
    expect(sign.height / sign.width).toBeCloseTo(1, 1);
    expect(Math.abs(around.x + around.width / 2 - sign.x - sign.width / 2)).toBeLessThan(0.5);
    expect(Math.abs(around.y + around.height / 2 - sign.y - sign.height / 2)).toBeLessThan(0.5);
  });

test("each sign shows its own place of the sheet, whole and alone", async ({ page }) => {
  await visit(page);
  const shown = await page.locator(`${LOBBIES.main} > .reliefIcon`).evaluateAll(async (signs, sheet) => {
    const picture = Object.assign(new Image(), { src: sheet });
    await picture.decode();
    const places = picture.naturalWidth / (picture.naturalHeight / 2);
    // A percentage moves the picture by that part of what does not fit: of all its places but one.
    const placeIn = (position: string, size: string): readonly number[] => {
      const [x, y] = position.split(" ").map((part) => Number.parseFloat(part) / 100);
      const [wide, high] = size.split(" ").map((part) => Number.parseFloat(part) / 100);
      return [wide!, high!, Math.round(x! * (wide! - 1) * 100) / 100, y! * (high! - 1)];
    };
    return signs.map((sign) => {
      const nth = Number(getComputedStyle(sign).getPropertyValue("--nth"));
      const [relief, second] = ["::before", "::after"].map((part) => getComputedStyle(sign, part));
      return {
        drawn: [relief!, second!].flatMap((style) => [placeIn(style.maskPosition, style.maskSize), placeIn(style.backgroundPosition, style.backgroundSize)]),
        meant: [[places, 2, nth, 0], [places, 2, nth, 0], [places, 2, nth, 1], [places, 2, nth, 0]]
      };
    });
  }, SHEET);
  expect(shown).toHaveLength(8);
  for (const { drawn, meant } of shown) expect(drawn).toEqual(meant);
});

test("a sign has the colours of the look and of the screen, and a sound that is off the colour of an error", async ({ page }) => {
  await visit(page, "multiplayer");
  const colours = () =>
    page.locator(`${LOBBIES.multiplayer} > .reliefIcon`).evaluateAll((signs) =>
      signs.map((sign) => {
        const drawn = getComputedStyle(sign, "::after").backgroundColor;
        const named = (token: string): string => {
          const ruler = sign.parentElement!.appendChild(document.createElement("i"));
          ruler.style.color = `var(${token})`;
          const { color } = getComputedStyle(ruler);
          ruler.remove();
          return color;
        };
        return [(sign as HTMLElement).dataset.icon, ["--primary", "--error"].filter((token) => named(token) === drawn).join(), drawn];
      })
    );
  const seen = new Set<unknown>();
  for (const look of ["", "bubbles", "winter"]) {
    await page.evaluate((id) => (document.documentElement.dataset.theme = id), look);
    const signs = await colours();
    expect(signs.map(([name, token]) => [name, token])).toEqual([["help", "--primary"], ["sound", "--primary"], ["exit", "--primary"]]);
    seen.add(signs[0]![2]);
  }
  expect(seen.size).toBe(3);
  await page.locator(".mpSoundButton").click();
  await expect.poll(async () => (await colours())[1]!.slice(0, 2)).toEqual(["sound_off", "--error"]);
});

test("a sign rests until the pointer or the keyboard is on its button, and rests with less motion", async ({ page }) => {
  await visit(page);
  await page.mouse.move(5, 500);
  const resting = Array.from({ length: 8 }, () => "none");
  expect(await placesOf(page)).toEqual(resting);
  expect(await page.locator(".lobbyTopBar").evaluate((bar) => bar.getAnimations({ subtree: true }).length)).toBe(0);

  const moved = async () => (await placesOf(page)).flatMap((place, nth) => (place === "none" ? [] : [nth]));
  await page.locator(".lobbyLeaderboardButton").hover();
  await expect.poll(moved).toEqual([2]);
  await page.mouse.move(5, 500);
  await expect.poll(moved).toEqual([]);
  await page.keyboard.press("Tab");
  await page.locator(".lobbyStoreButton").focus();
  await expect.poll(moved).toEqual([4]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(moved).toEqual([]);
});
