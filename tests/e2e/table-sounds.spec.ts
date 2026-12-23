import { expect, test, type Page } from "@playwright/test";
import { serverPort } from "./ports";

// What is really heard at a table: which files the browser starts, and in what order, in a
// game against the computer. The rule for every table is tested without a browser
// (apps/web/test/audio).

const STANDARD = {
  deal: "/assets/shop/sound/default/domino_deal.mp3",
  tiles: ["/assets/sounds/tile_placed.mp3"],
  trick: "/assets/sounds/trick_complete.mp3"
};
const WOOD = {
  deal: "/assets/shop/sound/wood/domino_deal.mp3",
  tiles: [1, 2, 3].map((n) => `/assets/shop/sound/wood/tile_placed-${n}.mp3`),
  trick: "/assets/shop/sound/wood/trick_complete.mp3"
};

declare global {
  interface Window {
    /** The files whose sound was started, in order. */
    heard: string[];
  }
}

/** Notes every sound the page starts by the file it came from. */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.heard = [];
    const fileOf = new WeakMap<object, string>();
    const read = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function () {
      const bytes = await read.call(this);
      fileOf.set(bytes, new URL(this.url).pathname);
      return bytes;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function (bytes) {
      const file = fileOf.get(bytes) ?? "unknown";
      const buffer = await decode.call(this, bytes);
      fileOf.set(buffer, file);
      return buffer;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...when) {
      window.heard.push(this.buffer === null ? "nothing" : (fileOf.get(this.buffer) ?? "unknown"));
      start.apply(this, when);
    };
  });
}

/** The table's sounds so far; the clicks of the player's own buttons are left out. */
const heard = (page: Page): Promise<string[]> => page.evaluate(() => window.heard.filter((file) => !file.includes("click")));

/** From the lobby to a table, and there to the end of the first trick. */
async function playOneTrick(page: Page): Promise<void> {
  await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(7);
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const tile = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  await expect(async () => {
    await ((await question.count()) > 0 ? question : tile).click({ timeout: 300 }).catch(() => undefined);
    await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(6, { timeout: 200 });
  }).toPass({ timeout: 60_000 });
}

/** The account's answers, wearing a sound pack: the server is played by the test. */
async function signIn(page: Page, sound: string): Promise<void> {
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "sounds-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language: "en" },
    "/store/owned": { owned: [sound] },
    "/store/loadout": { loadout: { sound }, public: {}, saved: true }
  };
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "sounds-e2e-token"));
  await page.route((url) => Number(url.port) === serverPort, (route) => {
    const answer = answers[new URL(route.request().url()).pathname];
    return route.fulfill({ status: answer === undefined ? 404 : 200, headers, body: JSON.stringify(answer ?? {}) });
  });
}

for (const [who, pack, files, size] of [
  ["a guest hears the standard sounds", null, STANDARD, { width: 1366, height: 768 }],
  ["a player hears the pack they wear, its tiles by turns", "sound.wood", WOOD, { width: 390, height: 844 }]
] as const) {
  test(`${who}: the deal, four tiles, the trick (${size.width}px)`, async ({ page }) => {
    test.setTimeout(90_000);
    const asked: string[] = [];
    page.on("request", (request) => void asked.push(new URL(request.url()).pathname));
    await page.setViewportSize(size);
    await listen(page);
    if (pack !== null) await signIn(page, pack);
    await page.goto("/");
    if (pack !== null) await expect(page.locator(".lobbyProfile")).toContainText("Marta");
    await expect.poll(() => asked.filter((path) => path.endsWith("bid_click.mp3")).length).toBeGreaterThan(0);
    const ofTables = (paths: readonly string[]) => [...new Set(paths.filter((path) => /\/shop\/sound\/|tile_placed|trick_complete|round_win/u.test(path)))];
    expect(ofTables(asked), "no table's sounds are loaded in the lobby").toEqual([]);

    await playOneTrick(page);
    const tiles = [0, 1, 2, 3].map((turn) => files.tiles[turn % files.tiles.length]!);
    await expect.poll(async () => (await heard(page)).slice(0, 6), { timeout: 20_000 }).toEqual([files.deal, ...tiles, files.trick]);
    const loaded = ofTables(asked);
    expect(loaded.filter((path) => path.startsWith("/assets/shop/sound/wood/")).length).toBe(pack === null ? 0 : 7);
    if (pack !== null) expect(loaded).toHaveLength(7);
  });
}

test("the store plays a sample of the pack looked at, and cuts it off for the next one", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => void asked.push(new URL(request.url()).pathname));
  await listen(page);
  await signIn(page, "sound.wood");
  await page.goto("/");
  await expect(page.locator(".lobbyProfile").first()).toContainText("Marta");
  await page.locator(".lobbyStoreButton").click();
  const store = page.locator(".storeDialog");
  await store.getByRole("tab", { name: "Table", exact: true }).click();
  expect(asked.filter((path) => path.includes("/shop/sound/")), "no pack is loaded before one is looked at").toEqual([]);
  await store.getByRole("tab", { name: "Sounds" }).click();
  const pack = (name: string) => store.locator(".shopCard").filter({ hasText: name });
  const play = store.getByRole("button", { name: "Play sample" });
  const sample = (folder: string) => ["domino_deal", "tile_placed-1", "tile_placed-2", "trick_complete"].map((file) => `/assets/shop/sound/${folder}/${file}.mp3`);

  await pack("Crystal Chime").click();
  await play.click();
  await expect.poll(() => heard(page)).toEqual(sample("crystal"));
  await play.click();
  await expect.poll(() => heard(page)).toEqual([...sample("crystal"), sample("crystal")[0]]);
  await pack("Casino Chips").click();
  await play.click();
  await expect.poll(() => heard(page)).toEqual([...sample("crystal"), sample("crystal")[0], ...sample("chips")]);
  expect(asked.filter((path) => path.includes("/shop/sound/marble/"))).toEqual([]);
});

test("a muted game stays silent, and what it kept silent about is not heard later", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await listen(page);
  await page.addInitScript(() => localStorage.setItem("domino-poker-muted", "true"));
  await page.goto("/");
  await playOneTrick(page);
  expect(await page.evaluate(() => window.heard)).toEqual([]);
  await page.locator(".soundButton").click();
  await page.locator(".soundPanel label").first().click();
  // The game plays on, and only what happens from now on is heard.
  await expect.poll(async () => (await heard(page)).length, { timeout: 30_000 }).toBeGreaterThan(0);
  expect(await heard(page)).not.toContain(STANDARD.deal);
});
