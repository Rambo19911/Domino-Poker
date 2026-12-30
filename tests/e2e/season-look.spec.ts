import { dayDeal } from "@domino-poker/core/pyramid";
import { DAILY_TASKS, ownedWithRewards, pyramidDealText, type RoomSummary, SEASON_SETS } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

import { type Box, cornersOf } from "../../apps/web/lib/decor/places";
import { SCENE_LOOKS, type SceneLook } from "../../apps/web/lib/theme";
import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { keyOf } from "../../apps/web/test/publicKey";
import { LAPTOP, type Line, linesIn, OWNERS, openFrom, PHONE, playServer, SMALL, type Size, wear } from "./decor-parts";
import { serverPort } from "./ports";
import { dealOn } from "./pyramid-run";
import { type Reading, readings } from "./readable";
import { test } from "./strong-computer";
import { mockUpdate, openAt } from "./update-mocks";

// A season's look as its players see it: from the first picture on, in every corner, and only for who wears it or tries
// it on. Everybody else sees a little of what falls in the lobby. How a look comes and goes is asked of winter; what its
// own pictures could cover is asked of each season.

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const CHRISTMAS = Date.UTC(2026, 11, 25, 12);
const LOOK = "reward.theme.winter";
/** Who has a season's whole collection, or a team whose crystal has opened Crystal Cave, and wears that look. */
const wearing = (look: SceneLook) => ({ owned: look === "crystal-cave" ? [`reward.theme.${look}`] : SEASON_SETS[look], worn: { theme: `reward.theme.${look}` } });

/** All that the page has asked for of what belongs to winter, without its snow, which falls for everybody. */
function wintersOwn(page: Page): readonly string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/assets\/(?:seasons|decor)\/winter\//u.test(pathname) && !/\/seasons\/winter\/drift-/u.test(pathname)) asked.push(pathname.replace("/assets/", ""));
  });
  return asked;
}

/** The lobby of a player in the middle of winter. `keeps`: the server remembers what is put on, as the real one does. */
async function visit(page: Page, { size = OWNERS, guest = false, language = "en", owned = [], worn = {} }: { readonly size?: Size; readonly guest?: boolean; readonly language?: string; readonly owned?: readonly string[]; readonly worn?: Readonly<Record<string, string>> } = {}): Promise<void> {
  await page.clock.setSystemTime(CHRISTMAS);
  await page.addInitScript(() => Object.assign(window, { __atmosphere: "on" }));
  await playServer(page, { size, guest, language }, () => [], { "/store/owned": { owned: ownedWithRewards(owned), season: "winter", seasonEndsAt: Date.UTC(2027, 2, 1), serverNow: CHRISTMAS } });
  let loadout = worn;
  await page.route((url) => Number(url.port) === serverPort && url.pathname === "/store/loadout", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, PUT, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (route.request().method() === "PUT") ({ loadout } = route.request().postDataJSON() as { loadout: Record<string, string> });
    return route.fulfill({ headers, json: { loadout, public: loadout, saved: true } });
  });
  await page.goto("/");
  await expect(page.locator(".lobbyShell button").filter({ visible: true }).first()).toBeVisible();
}

const look = (page: Page) => page.locator("html").getAttribute("data-theme");
/** What the lobby has behind it. */
const scene = (page: Page) => page.locator(".lobbyShell").evaluate((shell) => getComputedStyle(shell).getPropertyValue("--bg-lobby"));
/** On a slow computer what falls goes away after 3.5 s: then it is let fall again. */
const falling = (page: Page, pieces: number) =>
  expect(async () => {
    await page.evaluate(() => delete document.documentElement.dataset.drift);
    await expect(page.locator(".atmosphere .driftPiece")).toHaveCount(pieces, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
const cornersIn = (page: Page, place: string): Promise<readonly Box[]> => page.locator(`.decor[data-place="${place}"] > .decorCorner`).evaluateAll((all) => all.map((corner) => corner.getBoundingClientRect().toJSON() as Box));

/** A corner's picture that has come in and has not gone again. */
const SEEN = '.decorCorner[style*="opacity: 1"]';
/** The lines of words that have some of such a picture right behind them, not only the empty part of its box. */
const linesOver = (page: Page, place: string, lines: readonly Line[]): Promise<readonly string[]> =>
  page.locator(`.decor[data-place="${place}"] > ${SEEN}`).evaluateAll(async (corners, all) => {
    const over = await Promise.all((corners as HTMLElement[]).map(async (corner) => {
      const { x, y, width, height } = corner.getBoundingClientRect();
      const pen = Object.assign(document.createElement("canvas"), { width: Math.ceil(width), height: Math.ceil(height) }).getContext("2d")!;
      const picture = corner.querySelector("img")!;
      await picture.decode();
      if (corner.dataset.flip !== undefined) pen.setTransform(-1, 0, 0, 1, width, 0);
      pen.drawImage(picture, 0, 0, width, height);
      return all.filter((line) => pen.getImageData(line.x - x, line.y - y, Math.ceil(line.width), Math.ceil(line.height)).data.some((value, nth) => nth % 4 === 3 && value > 20));
    }));
    return over.flat().map(({ words }) => words);
  }, lines);

/** What is not read well enough where it stands. */
const isUnread = ({ contrast, easy }: Reading): boolean => contrast < (easy ? 3 : 4.5);

/** The window of daily rewards in a season, on the tree, with nothing done yet today, and grown to its size: the part of it that scrolls. */
async function openTree(page: Page, season: SceneLook, { size, language = "en" }: { readonly size: Size; readonly language?: string }): Promise<Locator> {
  const day = { serverDay: "20261225", secondsUntilReset: 30_000 };
  await visit(page, { size, language, ...wearing(season) });
  const rewards = { ...day, wheel: { day: day.serverDay, earned: 0, used: 0, next: null, goldenDays: 2, goldenReady: 0 }, tree: { step: 1, playedDays: 90, waiting: [], playedToday: true } };
  const tasks = { ...day, anyClaimable: false, tasks: DAILY_TASKS.map((task, index) => ({ ...task, progress: 0, claimed: false, unlocked: index === 0, claimable: false })) };
  const answers = new Map<string, object>([["/daily/rewards", rewards], ["/daily/tasks", tasks], ["/weekly/tasks", weeklyTasks({})]]);
  await page.route((url) => Number(url.port) === serverPort && answers.has(url.pathname), (route) => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: answers.get(new URL(route.request().url()).pathname) }));
  await openFrom(page, ".lobbyDailyButton", "#daily-tab-tree");
  await page.locator("#daily-tab-tree").click();
  await page.locator(".dailyWindow").evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return page.locator(".dailyWindow > .dialogScroll");
}

test("who has the four goods puts winter on, and after a reload the first picture is already winter", async ({ page }) => {
  await visit(page, { owned: SEASON_SETS.winter });
  expect(await scene(page)).not.toContain("winter");
  await openFrom(page, ".lobbyStoreButton", ".storeDialog");
  const store = page.locator(".storeDialog");
  await store.locator("#shop-tab-table").click();
  await store.locator('.shopCard:has([data-tag="season"])').click();
  await store.getByRole("complementary").getByRole("button", { name: "Equip", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "winter");

  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.addInitScript(() => {
    const looks = new Set<string | undefined>();
    Object.assign(window, { __looks: looks });
    // Asked in every frame from the first on that has the lobby in it.
    const ask = (): void => {
      if (document.querySelector(".lobbyShell") !== null) looks.add(document.documentElement.dataset.theme);
      requestAnimationFrame(ask);
    };
    ask();
  });
  await page.reload();
  await falling(page, 24);
  // A still picture: one that moves inside its own file has the page work in every frame.
  expect(await scene(page)).toContain("/assets/seasons/winter/lobby.avif");
  expect(await page.evaluate(() => [...(window as unknown as { __looks: Set<string | undefined> }).__looks])).toEqual(["winter"]);
  expect(asked.filter((path) => path.startsWith("/assets/backgrounds/lobby"))).toEqual([]);
});

for (const size of [OWNERS, PHONE]) {
  test(`a guest sees a little snow in the standard look, and nothing else of winter (${size.width}px)`, async ({ page }) => {
    const asked = wintersOwn(page);
    await visit(page, { size, guest: true });
    await falling(page, 12);
    expect(await look(page)).toBeNull();
    await expect(page.locator(".decor")).toHaveCount(0);
    expect(await page.locator(".driftPicture").first().evaluate((piece) => getComputedStyle(piece).backgroundImage)).toContain("/assets/seasons/winter/drift-1.avif");
    expect(asked).toEqual([]);
  });
}

test("with less motion winter stands still: its scene is there, and nothing falls", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await visit(page, { owned: SEASON_SETS.winter, worn: { theme: LOOK } });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "winter");
  await expect(page.locator('.decor[data-place="lobby"] > .decorCorner')).toHaveCount(2);
  await expect(page.locator(".atmosphere, .driftPiece")).toHaveCount(0);
});

test("the switch in the settings wins over the look that is worn", async ({ page }) => {
  await visit(page, { owned: SEASON_SETS.winter, worn: { theme: LOOK } });
  await falling(page, 24);
  await openFrom(page, ".lobbySettingsButton", ".settingsDialog");
  await page.locator(".tableSettings label").filter({ hasText: "Seasons" }).click();
  await expect(page.locator(".atmosphere")).toHaveCount(0);
  expect(await look(page)).toBe("winter");
});

test("the pictures of winter come when it is tried on, not before, and it goes again with the panel", async ({ page }) => {
  const asked = wintersOwn(page);
  await visit(page);
  await openFrom(page, ".lobbyStoreButton", ".storeDialog");
  const store = page.locator(".storeDialog");
  await store.locator("#shop-tab-table").click();
  await expect(store.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
  await store.locator('.shopCard:has(:is([data-tag="season"], [data-tag="part"]))').click();
  const panel = store.getByRole("complementary");
  await expect(panel.locator(".setTry")).toBeVisible();
  // What the Store shows of it: two views of the game, the first on its card too.
  expect([...new Set(asked)].filter((path) => !["seasons/winter/look-cup.avif", "seasons/winter/look-table.avif"].includes(path))).toEqual([]);

  await panel.locator(".setTry").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "winter");
  await expect.poll(() => asked).toEqual(expect.arrayContaining(["seasons/winter/cap.avif", "decor/winter/bottom.avif"]));
  await store.locator("#shop-tab-identity").click();
  expect(await look(page)).toBeNull();
  await expect(page.locator('.decor:not([data-look="base"])')).toHaveCount(0);
});

// Near the eye it has crystals of its own in the lower corners, in the place of what a season has there, and the lobby's words may lie over them.
for (const size of [OWNERS, LAPTOP, SMALL, PHONE])
  test(`the words of the lobby are read over the stone of Crystal Cave (${size.width}x${size.height})`, async ({ page }) => {
    await visit(page, { size, language: "lv", ...wearing("crystal-cave") });
    const stone = page.locator('.lobbyShell > .backgroundMotion[data-look="crystal-cave"] img');
    await expect.poll(() => stone.evaluateAll((all) => all.length > 0 && all.every((one) => (one as HTMLImageElement).complete && (one as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const words = await readings(page, page.locator(".lobbyShell > :not(.backgroundMotion) *"));
    expect(words.length).toBeGreaterThan(12);
    expect(words.filter(isUnread)).toEqual([]);
  });

for (const season of SCENE_LOOKS) {
  for (const size of [OWNERS, LAPTOP, SMALL]) {
    // Crystal Cave has crystals of its own there.
    if (cornersOf("lobby", season).length > 0) test(`${season} lies in both lower corners of the lobby, and under no word and no button (${size.width}x${size.height})`, async ({ page }) => {
      await visit(page, { size, ...wearing(season) });
      await expect(page.locator(`.decor[data-place="lobby"] > ${SEEN}`)).toHaveCount(2);
      await expect(page.locator(".lobbySlotsButton")).toBeVisible();
      const [left, right] = await cornersIn(page, "lobby") as [Box, Box];
      // As the lobby itself, which is higher than the smallest of these screens.
      const lobby = (await page.locator(".lobbyShell").boundingBox())!;
      expect([left.x, left.y + left.height, right.x + right.width, right.y + right.height].map(Math.round)).toEqual([0, lobby.height, lobby.width, lobby.height]);
      const lines = await linesIn(page, ".lobbyShell");
      expect(lines.length).toBeGreaterThan(20);
      expect(await linesOver(page, "lobby", lines)).toEqual([]);
      for (const button of await page.locator(".lobbyShell button:enabled").filter({ visible: true }).all()) await button.click({ trial: true });
    });

    // Ukrainian breaks the lines over the list, so the list ends lower than in English.
    for (const best of [6, 10])
      test(`no word lies on what ${season} has in the corners when ${best} have cleared the Daily Pyramid (${size.width}x${size.height})`, async ({ page }) => {
        const top = Array.from({ length: best }, (_, index) => ({ place: index + 1, publicKey: keyOf(`p${index}`), username: `Player ${index}`, avatar: "avatar-01", parks: 5 + index, timeMs: 134_000 + index * 11_000 }));
        const today = { day: "20261225", par: 4, pockets: 2, serverNow: CHRISTMAS, endsAt: CHRISTMAS + 43_200_000, run: null, me: null, top };
        await visit(page, { size, language: "uk", ...wearing(season) });
        await page.route((url) => Number(url.port) === serverPort && url.pathname === "/daily/pyramid", (route) => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: today }));
        await openFrom(page, ".pyrBranchWheel", ".pyramidLayer");
        await expect(page.locator(".pyrList li")).toHaveCount(best);
        // The right one goes when the list comes near it, as the tiles beside it do.
        await expect(page.locator(`.decor[data-place="pyramidLobby"] > ${SEEN}`)).toHaveCount(best === 6 ? 2 : 1);
        expect(await linesOver(page, "pyramidLobby", await linesIn(page, ".pyramidLayer"))).toEqual([]);
      });

    test(`${season} lies in the corner of the Domino Tree's window, and the window scrolls no further for it (${size.width}x${size.height})`, async ({ page }) => {
      const scroll = await openTree(page, season, { size });
      await expect(page.locator(`.decor[data-place="dailyTreeFoot"] > ${SEEN}`)).toHaveCount(1);
      const heights = () => scroll.evaluate((element) => [element.scrollHeight, element.clientHeight] as const);
      const withIt = await heights();
      await scroll.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      const [corner] = await cornersIn(page, "dailyTreeFoot") as [Box];
      const window = (await scroll.boundingBox())!;
      expect([corner.x - window.x, corner.y + corner.height - window.y - window.height].map(Math.round)).toEqual([0, 0]);
      // Its place is there without a season too.
      await page.evaluate(() => document.querySelector('.decor[data-place="dailyTreeFoot"]')!.remove());
      expect(await heights()).toEqual(withIt);
    });
  }

  // What a season leaves on the window takes some of a laptop's height, winter's snow 42 px. Ukrainian has the longest words there.
  for (const size of [LAPTOP, SMALL, { width: 1440, height: 760 }])
    test(`all of the daily window is seen in ${season}, down to its last line (${size.width}x${size.height})`, async ({ page }) => {
      const scroll = await openTree(page, season, { size, language: "uk" });
      for (const tab of ["#daily-tab-tree", "#daily-tab-wheel", "#daily-tab-tasks"]) {
        await page.locator(tab).click();
        await expect(page.locator(tab.endsWith("tasks") ? ".dailyCard" : ".dailyFoot").last()).toBeVisible();
        expect(await scroll.evaluate((element) => element.scrollHeight - element.clientHeight), tab).toBe(0);
      }
    });

  // What hangs from the top of a window ends behind its title: an icicle, a leaf.
  for (const size of [OWNERS, LAPTOP, SMALL])
    test(`the title of the daily window is read over what ${season} leaves on it (${size.width}x${size.height})`, async ({ page }) => {
      await openTree(page, season, { size });
      await expect(page.locator(".modalBackdrop")).toHaveCSS("opacity", "1");
      const title = await readings(page, page.locator("#daily-title"));
      expect(title).toHaveLength(1);
      for (const { words, contrast } of title) expect(contrast, words).toBeGreaterThanOrEqual(4.5);
    });

  // Its words lie on the scene itself: in winter on the cabin's roof, and the button that deletes it on the pine and its lantern.
  for (const size of [LAPTOP, SMALL])
    test(`the words of a room that waits are read over the scene of ${season} (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript(() => localStorage.setItem("domino-poker-locale", "lv"));
      await mockUpdate(page, { place: "mp-room", signedIn: true, language: "lv" });
      await openAt(page, "mp-room");
      await wear(page, season);
      // While the look is still being painted no words are found: it is asked again.
      let words: Awaited<ReturnType<typeof readings>> = [];
      await expect.poll(async () => (words = await readings(page, page.locator(".mpWaitingTop *, .mpWaitingActions .uiButton"))).length, { timeout: 20_000 }).toBeGreaterThan(8);
      expect(words.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
    });

  // They have no ground of their own: autumn's table has chestnuts and leaves there.
  for (const size of [OWNERS, LAPTOP])
    test(`the numbers beside each face are read over the table of ${season} (${size.width}x${size.height})`, async ({ page }) => {
      await visit(page, { size, language: "lv", ...wearing(season) });
      await openFrom(page, ".lobbyShell button:text-is('Spēlēt')", ".bidDialog");
      const words = await readings(page, page.locator(".playerStats .statsLine, .playerStats .statsLabel"));
      expect(words.length).toBeGreaterThan(7);
      expect(words.filter(isUnread)).toEqual([]);
    });

  // On a phone the scene is right behind them: autumn's lit lantern under the first room.
  test(`the open rooms are read over the scene of ${season} on a phone`, async ({ page }) => {
    const now = Date.now();
    const rooms = Array.from({ length: 5 }, (_, nth): RoomSummary => ({ id: `r${nth}`, code: "ABC234", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 1, seatsTotal: 4, hostDisplayId: `Player ${nth}`, createdAt: now, expiresAt: now + 3_000_000, numberOfRounds: 7, entryFee: 0 }));
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await playServer(page, { size: PHONE, language: "lv" }, (type) => (type === "HELLO" ? [{ type: "LOBBY_STATE", rooms, onlineCount: 3 }] : []));
    await page.goto("/");
    await expect(page.locator(".mplRow")).toHaveCount(5);
    await wear(page, season);
    const words = await readings(page, page.locator(".mplActions button, .mplRow *"));
    expect(words.length).toBeGreaterThan(20);
    expect(words.filter(isUnread)).toEqual([]);
  });

  // A phone has them in the corner where a season's table has most in it, such as winter's frosted pine.
  test(`the pockets of the Daily Pyramid are seen over the table of ${season} on a phone`, async ({ page }) => {
    await visit(page, { size: PHONE, ...wearing(season) });
    const { deal, par } = dayDeal("season-look");
    const day = { day: "20261225", par, pockets: 2, serverNow: CHRISTMAS, endsAt: CHRISTMAS + 43_200_000, deal: pyramidDealText(deal), run: { status: "open", startedAt: CHRISTMAS }, top: [], me: null };
    await page.route((url) => Number(url.port) === serverPort && /^\/daily\/pyramid(?:\/open)?$/u.test(url.pathname), (route) => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: day }));
    await openFrom(page, ".lobbyPlate[data-pyramid-branch]", ".pyramidLayer");
    await page.locator(".pyrPlay:enabled").click();
    await dealOn(page);
    const pocket = page.locator(".pyrPhone .pyrPocket").first();
    const { x, y, width, height } = (await pocket.boundingBox())!;
    // Inside its dashes nothing is as light as they are.
    const inside = await sharp(await page.screenshot({ clip: { x: x + 5, y: y + 5, width: width - 10, height: height - 10 } })).greyscale().stats();
    expect(inside.channels[0]!.max).toBeLessThan(90);
  });
}

// The themes of the Store have a scene behind the room too: red on red in Pop Out, on olive in Rain.
for (const theme of ["pop-out", "rain", "bubbles"])
  test(`the button that deletes a room that waits is read over the scene of ${theme}`, async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    await mockUpdate(page, { place: "mp-room", signedIn: true });
    await openAt(page, "mp-room");
    await wear(page, theme);
    const closes = page.locator('.mpWaitingActions .uiButton[data-variant="danger"]');
    await expect(closes).toBeEnabled();
    const [button] = await readings(page, closes);
    expect(button!.contrast).toBeGreaterThanOrEqual(4.5);
  });
