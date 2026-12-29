import { createHash, randomUUID } from "node:crypto";

import { SEASON_LOOKS, TEAM_PRICE } from "@domino-poker/shared";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

import { teamTexts } from "../../apps/web/lib/teams/texts";
import { LAPTOP, PHONE, type Size } from "./decor-parts";
import { serverOrigin } from "./ports";
import { pressUntil } from "./press-until";
import { samePicture } from "./same-picture";
import { test } from "./strong-computer";

// The scene of a founding, with the real server: that the team is there before it begins, that it comes once and is ended by a
// press, that nothing jumps when the team's own page takes its place, and that nothing of it is left or was loaded in vain.

const database = process.env.E2E_DATABASE_URL;
const t = teamTexts("en");
/** The first time it is asked for, an account is given what everybody begins with: that is counted in. */
const LEFT = 2_500_000;
const HAS = TEAM_PRICE + LEFT - 5_000;
const FILES = /founding\.webp|team_founded\.mp3/u;

declare global {
  interface Window {
    __scene: {
      /** Its phases, as the page said them. */
      phases: string[];
      cards: WebGL2RenderingContext[];
      drawnAt: number;
      /** How long the sounds are that were started. */
      heard: number[];
    };
  }
}

/** Writes down what the scene does. A computer of GitHub's has no graphics card, and there the game would leave it out: here it may be drawn by the processor. */
const watch = (): void => {
  const seen = (window.__scene = { phases: [] as string[], cards: [] as WebGL2RenderingContext[], drawnAt: 0, heard: [] as number[] });
  new MutationObserver(() => {
    const phase = document.querySelector<HTMLElement>(".tmNew")?.dataset.scene;
    if (phase !== undefined && seen.phases.at(-1) !== phase) seen.phases.push(phase);
  }).observe(document, { subtree: true, childList: true, attributeFilter: ["data-scene"] });
  const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, how?: object) => RenderingContext | null;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, how?: object) {
    const context = get.call(this, kind, kind === "webgl2" ? { ...how, failIfMajorPerformanceCaveat: false } : how);
    if (context instanceof WebGL2RenderingContext && !seen.cards.includes(context)) {
      seen.cards.push(context);
      const draw = context.drawArrays.bind(context);
      context.drawArrays = (...what) => {
        seen.drawnAt = Date.now();
        draw(...what);
      };
    }
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...when) {
    seen.heard.push(this.buffer?.duration ?? 0);
    start.apply(this, when);
  };
};

const newTeam = (page: Page): Locator => page.locator(".tmNew");
const bank = (page: Page): Locator => page.getByRole("region", { name: t("bank") });
const balanceOf = async (token: string): Promise<number> => ((await (await fetch(`${serverOrigin}/auth/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { balance: number }).balance;

interface Opened {
  readonly page: Page;
  readonly token: string;
  readonly name: string;
  /** The files of the scene that were asked for. */
  readonly files: string[];
}

/** An account with the coins, on the first page of Teams. */
async function visit(browser: Browser, size: Size, options: { readonly reducedMotion?: "reduce" } = {}): Promise<Opened> {
  const db = new Client({ connectionString: database! });
  await db.connect();
  const [id, token, now] = [randomUUID(), randomUUID(), Date.now()];
  const username = `anna${id.slice(0, 6)}`;
  await db.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, now]);
  await db.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
  await db.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, $3)", [id, HAS, now]);
  await db.end();
  const letters = [...randomUUID().replaceAll("-", "")].map((sign) => "ABCDEFGHKLMNPRST"[Number.parseInt(sign, 16)]).join("");
  const [name, tag] = [`Owls ${letters.slice(0, 8)}`, letters.slice(8, 12)];
  // A test looks at what the browser asks the server for, and not a worker for it.
  const context = await browser.newContext({ viewport: size, reducedMotion: "no-preference", serviceWorkers: "block", ...options });
  await context.addInitScript(
    ([mine, draft]) => {
      localStorage.setItem("domino-poker-auth-token", mine!);
      localStorage.setItem("domino-poker-locale", "en");
      if (sessionStorage.getItem("domino-poker-draft:new-team") === null) sessionStorage.setItem("domino-poker-draft:new-team", draft!);
    },
    [token, JSON.stringify({ text: JSON.stringify({ name, tag, crest: "3-8-10-6-10-6-v1" }), sent: null })]
  );
  await context.addInitScript(watch);
  const page = await context.newPage();
  const files: string[] = [];
  page.on("request", (request) => void (FILES.test(request.url()) && files.push(new URL(request.url()).pathname)));
  await page.goto("/#teams");
  // On a busy computer the server is asked for a while.
  await expect(page.locator(".tmFounding > .uiButton")).toBeVisible({ timeout: 20_000 });
  return { page, token, name, files };
}

/** As far as the window that asks, and until the scene is ready behind it. */
async function asksFor({ page }: Opened, hasScene = true): Promise<Locator> {
  await pressUntil(page.locator(".tmFounding > .uiButton"), newTeam(page));
  await expect(page.locator(".tmStage .tmCrestArt > canvas[data-state=comes]")).toHaveCount(1);
  const asking = page.getByRole("dialog");
  await pressUntil(newTeam(page).locator("footer .tmMain"), asking);
  if (hasScene) await expect.poll(() => page.evaluate(() => window.__scene.drawnAt > 0 && Date.now() - window.__scene.drawnAt > 700), { timeout: 20_000 }).toBe(true);
  return asking.getByRole("button", { name: t("createThis") });
}

test.describe("the scene of a founding", () => {
  test.skip(database === undefined, "a team costs more coins than an account has at first: E2E_DATABASE_URL is where they are given");

  test("comes once the coins are gone and the team is there, and leaves nothing behind but its page", async ({ browser }) => {
    const opened = await visit(browser, LAPTOP);
    const { page, token, name, files } = opened;
    expect(files, "who only looks at the teams loads nothing of it").toEqual([]);
    const button = await asksFor(opened);
    expect([...files].sort()).toEqual(["/assets/sounds/team_founded.mp3", "/assets/teams/crest/founding.webp"]);
    await button.click();
    await expect(newTeam(page)).toHaveAttribute("data-scene", "pays");
    expect(await balanceOf(token)).toBe(LEFT);
    const drawn = await page.locator(".tmScene > canvas").evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height, canvas.offsetWidth, canvas.offsetHeight]);
    expect(drawn.slice(0, 2)).toEqual(drawn.slice(2));

    await expect(bank(page)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".teamsLayer h2")).toHaveText(name);
    await expect(page.locator(".tmFree button").first()).toBeFocused();
    const { phases, heard, open } = await page.evaluate(() => ({ phases: window.__scene.phases, heard: window.__scene.heard, open: window.__scene.cards.filter((card) => !card.isContextLost()).length }));
    expect(phases).toEqual(["pays", "strikes", "lands", "named", "stands"]);
    expect(heard.filter((seconds) => seconds > 3.5), "its sound, once").toHaveLength(1);
    expect(open, "the graphics card has nothing of it any more").toBe(0);
    await expect(page.locator(".tmScene, .tmLetters, .tmPaying")).toHaveCount(0);

    // Never again after that.
    await page.reload();
    await expect(bank(page)).toBeVisible();
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => [window.__scene.phases, window.__scene.cards.length])).toEqual([[], 0]);
    await page.context().close();
  });

  test("comes too when the answer to the press was lost", async ({ browser }) => {
    const opened = await visit(browser, LAPTOP);
    const { page, token } = opened;
    const button = await asksFor(opened);
    let lost = 0;
    await page.route("**/teams/create", async (route) => {
      if (route.request().method() !== "POST" || lost > 0) return route.continue();
      lost += 1;
      await route.fetch();
      return route.abort();
    });
    await button.click();
    await expect(page.locator(".tmScene > canvas")).toBeVisible({ timeout: 20_000 });
    expect([lost, await balanceOf(token)]).toEqual([1, LEFT]);
    await expect(bank(page)).toBeVisible({ timeout: 10_000 });
    await page.context().close();
  });

  for (const [what, press] of [
    ["a press", (page: Page) => page.mouse.click(300, 300)],
    ["Enter", (page: Page) => page.keyboard.press("Enter")],
    ["Escape", (page: Page) => page.keyboard.press("Escape")]
  ] as const)
    test(`is ended by ${what}, and the team's page is there at once`, async ({ browser }) => {
      const opened = await visit(browser, LAPTOP);
      const { page, name } = opened;
      await (await asksFor(opened)).click();
      await expect(newTeam(page)).toHaveAttribute("data-scene", "strikes");
      await press(page);
      await expect(bank(page)).toBeVisible({ timeout: 1_000 });
      await expect(page.locator(".teamsLayer h2")).toHaveText(name);
      await expect(page.locator(".tmFree button").first()).toBeFocused();
      expect(await page.evaluate(() => [window.__scene.phases.includes("lands"), window.__scene.cards.filter((card) => !card.isContextLost()).length])).toEqual([false, 0]);
      await page.context().close();
    });

  test("ends as the page is that takes its place: nothing jumps, and the crest gives way to the first shard of the crystal", async ({ browser }) => {
    const opened = await visit(browser, LAPTOP);
    const { page } = opened;
    const button = await asksFor(opened);
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1_000);
    await button.click();
    await expect(newTeam(page)).toHaveAttribute("data-scene", "pays");
    await page.clock.runFor(3_990);
    await expect(newTeam(page)).toHaveAttribute("data-scene", "stands");
    // The letters go over into the name.
    await page.waitForTimeout(600);
    // The middle of the hall, from its ceiling to the floor. On both sides the lists of the team come, and with them the shade they are read on.
    const hall = (await page.locator(".tmStage").first().boundingBox())!;
    const clip = { x: hall.x + 0.24 * hall.width, y: hall.y + 10, width: 0.52 * hall.width, height: hall.height - 10 };
    /** The hall alone, and where the crest and the name stand in it. */
    const look = async () => {
      const bare = await page.addStyleTag({ content: ".tmArt, .tmFoot { visibility: hidden !important }" });
      const picture = await page.screenshot({ clip });
      await bare.evaluate((style) => (style as HTMLElement).remove());
      const [crest, name] = [page.locator(".tmArt > :is(img, .tmCrestArt)"), page.locator(".tmArt > .tmNewName:not(.tmLetters)")];
      return { picture, stand: [await crest.boundingBox(), await name.boundingBox()] };
    };
    const seen = (part: string): Promise<string> => page.locator(part).evaluate((element) => getComputedStyle(element).opacity);
    const before = await look();
    await page.clock.runFor(200);
    await expect(bank(page)).toBeVisible();
    await page.clock.runFor(1_000);
    await expect.poll(() => Promise.all([".tmCrystal", ".tmFoot", ".tmArt > :is(img, .tmCrestArt)", ".tmArt > .tmNewName"].map(seen))).toEqual(["1", "1", "0", "0"]);
    await expect(page.locator('.tmCrystal > img[src*="level-0."]')).toBeVisible();
    await page.waitForTimeout(800);
    const after = await look();
    expect(await samePicture(before.picture, after.picture)).toBe(true);
    expect(after.stand).toEqual(before.stand);
    // And it was looked at: with the crystal it is another picture.
    expect(await samePicture(before.picture, await page.screenshot({ clip }))).toBe(false);
    await page.context().close();
  });

  for (const [who, size, options] of [["a phone", PHONE, {}], ["who wants less motion", LAPTOP, { reducedMotion: "reduce" }]] as const)
    test(`is not there for ${who}, and nothing is loaded for it: the crest stands on the marble, and then the team's page is there`, async ({ browser }) => {
      const opened = await visit(browser, size, options);
      const { page, name, files } = opened;
      await (await asksFor(opened, false)).click();
      await expect(newTeam(page).getByRole("status")).toContainText(name);
      await expect(page.locator(".tmArt > :is(img, .tmCrestArt)")).toBeVisible();
      await expect(page.locator(".teamsLayer h2")).toHaveText(name);
      await expect(newTeam(page)).toHaveCount(0);
      expect([files, await page.evaluate(() => [window.__scene.phases, window.__scene.cards.length])]).toEqual([[], [[], 0]]);
      await page.context().close();
    });

  /** How many things move and how many are held: on the lobby itself, which is seen round the layer, what falls there in its season, and on the layer. */
  const movesOf = (page: Page) =>
    page.evaluate(() => {
      const all = document.getAnimations().map(({ effect, playState }) => ({ thing: (effect as KeyframeEffect).target!, playState }));
      const count = (within: string) => {
        const states = all.filter(({ thing }) => thing.closest(within) !== null).map(({ playState }) => playState);
        return { moving: states.filter((state) => state === "running").length, held: states.filter((state) => state === "paused").length };
      };
      return { lobby: count(".lobbyShell > .backgroundMotion"), season: count(".lobbyShell > .atmosphere"), layer: count(".cupPanel > .backgroundMotion") };
    });

  // In Twilight something falls over the lobby in each season as well.
  for (const look of ["bubbles", "rain", "twilight"])
    test(`lets the lobby go on moving behind it in a look of the store, where that is seen: ${look}`, async ({ browser }) => {
      const opened = await visit(browser, LAPTOP);
      const { page } = opened;
      await page.addInitScript((seasons) => void Object.assign(window, { __atmosphere: "on", __seasons: seasons }), SEASON_LOOKS);
      await page.reload();
      await expect(page.locator(".tmFounding > .uiButton")).toBeVisible({ timeout: 20_000 });
      // It is put on as one that was bought would be.
      await page.evaluate((worn) => void (document.documentElement.dataset.theme = worn), look);
      await expect(page.locator('.teamsLayer[data-ground="lobby"]')).toBeVisible();
      const button = await asksFor(opened);
      const before = await movesOf(page);
      expect(Math.min(before.lobby.moving, before.layer.moving)).toBeGreaterThan(0);
      expect(before.season.moving > 0).toBe(look === "twilight");
      await button.click();
      await expect(newTeam(page)).toHaveAttribute("data-scene", "strikes");
      expect(await movesOf(page)).toEqual(before);
      await page.context().close();
    });

  test("has the longest name on the front of the marble, also in a narrow window", async ({ browser }) => {
    const opened = await visit(browser, { width: 900, height: 650 }, { reducedMotion: "reduce" });
    const { page } = opened;
    await pressUntil(page.locator(".tmFounding > .uiButton"), newTeam(page));
    const letters = randomUUID().replaceAll("-", "").slice(0, 6).replace(/./gu, (sign) => "WMGOQDCN"[Number.parseInt(sign, 16) % 8]!);
    await page.getByRole("textbox", { name: t("name") }).fill(`WWWWWWWWW WWWW${letters}`);
    await page.getByRole("textbox", { name: t("tag") }).fill(`WW${letters.slice(0, 2)}`);
    const asking = page.getByRole("dialog");
    await pressUntil(newTeam(page).locator("footer .tmMain"), asking);
    // So that it does not go on to the team's page, where such a window has no hall.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 1_000);
    await asking.getByRole("button", { name: t("createThis") }).click();
    const [name, art] = [page.locator(".tmNew[data-founded] .tmNewName"), page.locator(".tmArt")];
    await expect(name).toBeVisible();
    // The marble's front is a little narrower than the place of what stands on it.
    expect((await name.boundingBox())!.width).toBeLessThan(0.925 * (await art.boundingBox())!.width);
    await page.context().close();
  });
});
