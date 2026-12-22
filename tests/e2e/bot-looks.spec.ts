import { botLoadout, type PublicLoadout } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";
import { bot, eventFrame, human, leaverBot, listFrame, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";

// What the bots wear, at the tables of both games: every bot has a look, no two at a table the
// same frame, their titles are written in full and stay on their avatars, and in a room the look
// is still there after the page is loaded anew. The games against bots and Domino Poker's room
// are real ones; Classic Domino's room is played by the test (classic-rooms.spec.ts has a real
// one). Classic Domino's part runs with CLASSIC_E2E=1.
//
// BOT_SHOTS_DIR names a folder to also write each table's picture to, in a lighter theme too.

const shots = process.env.BOT_SHOTS_DIR;

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 }
] as const;
type Size = (typeof SIZES)[number];
const isPhone = ({ width }: Size): boolean => width < 768;
const LANGUAGES = ["en", "lv"] as const;

test.use({ contextOptions: { reducedMotion: "reduce" } });

async function prepare(page: Page, size: Size, language: string, more: Readonly<Record<string, string>> = {}): Promise<void> {
  await page.setViewportSize(size);
  await page.addInitScript((items) => {
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, { "domino-poker-locale": language, ...more });
}

async function shoot(page: Page, name: string, size: Size, language: string): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  for (const theme of [undefined, "bubbles"]) {
    await page.evaluate((id) => void (id === undefined ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = id)), theme);
    await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${shots}/${name}-${size.width}-${language}${theme === undefined ? "" : `-${theme}`}.png` });
  }
  await page.evaluate(() => void delete document.documentElement.dataset.theme);
}

interface Seen {
  readonly name: string;
  /** The frame's picture, or in a circle too small for it the colour of its ring. */
  readonly frame: string;
  readonly title: string;
  /** How far the title or the nameplate reaches out of the avatar's box; 0 or less: not at all. */
  readonly out: number;
  readonly cut: boolean;
}

/** Every avatar at a table, as it is drawn. */
const avatars = (page: Page): Promise<Seen[]> =>
  page.locator(".playerProfileWrap, .mpmProfileWrap").evaluateAll((wraps) =>
    wraps.map((wrap) => {
      const box = wrap.getBoundingClientRect();
      const circle = wrap.querySelector<HTMLElement>(".playerProfile, .mpmProfile")!;
      const title = wrap.querySelector<HTMLElement>(".profileTitle, .mpmProfileTitle");
      const reach = [title, wrap.querySelector(".plate")].flatMap((part) => {
        if (part === null) return [];
        const words = document.createRange();
        words.selectNodeContents(part);
        const at = part === title ? words.getBoundingClientRect() : part.getBoundingClientRect();
        return [box.left - at.left, at.right - box.right];
      });
      return {
        name: wrap.querySelector(".profileName")?.textContent ?? circle.getAttribute("aria-label") ?? "",
        frame: wrap.querySelector(".frameImg")?.getAttribute("src") ?? circle.style.borderColor,
        title: title?.textContent ?? "",
        out: Math.max(0, ...reach),
        cut: title !== null && title.scrollWidth > title.clientWidth + 1
      };
    })
  );

/** The bots at the table, all dressed; `count` of them. `titled`: a phone leaves a bot's title out where it writes no name on a seat, or has no room for one. */
async function expectDressed(page: Page, count: number, titled = true): Promise<Seen[]> {
  const bots = (await avatars(page)).filter(({ name }) => /^(AI|Bot|Bots) \d$/u.test(name));
  expect(bots).toHaveLength(count);
  expect(new Set(bots.map(({ frame }) => frame)).size, "no two frames are the same").toBe(count);
  for (const { name, frame, title, out, cut } of bots) {
    expect(frame, `${name}: a frame`).not.toBe("");
    expect(title !== "", `${name}: a title`).toBe(titled);
    expect(cut, `${name}: "${title}" is written in full`).toBe(false);
    expect(out, `${name}: nothing reaches out of the avatar`).toBeLessThanOrEqual(1);
  }
  return bots;
}

/** Answers what the game asks until three or four tiles lie in a trick. */
async function playToTrick(page: Page): Promise<void> {
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const mine = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  const trick = page.locator(".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile");
  await expect(async () => {
    if ((await trick.count()) < 3) await ((await question.count()) > 0 ? question : mine).click({ timeout: 250 }).catch(() => undefined);
    expect(await trick.count()).toBeGreaterThanOrEqual(3);
  }).toPass({ timeout: 120_000, intervals: [100] });
}

for (const size of SIZES)
  for (const difficulty of ["medium", "hard", "epic"] as const) {
    // The words on a bot are the same in every language: a second one is only for the pictures.
    for (const language of shots === undefined ? [LANGUAGES[0]] : LANGUAGES)
      test(`against ${difficulty} bots (${size.width}px, ${language})`, async ({ page }) => {
        test.setTimeout(180_000);
        await prepare(page, size, language, { "domino-poker-difficulty": difficulty });
        await page.goto("/");
        await page.locator(".playButton:not(.multiplayerButton):visible, .compactPlayButton:visible").first().click();
        await expect(page.locator(isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4);
        const dealt = await expectDressed(page, 3);
        await playToTrick(page);
        await shoot(page, `sp-${difficulty}`, size, language);
        expect((await expectDressed(page, 3)).map(({ frame, title }) => [frame, title])).toEqual(dealt.map(({ frame, title }) => [frame, title]));
      });
  }

test("in a room the three bots look the same before the match, in it and after the page is loaded anew", async ({ page }) => {
  test.setTimeout(240_000);
  await prepare(page, SIZES[0], "en");
  await page.goto("/");
  const create = page.getByRole("button", { name: /Create room/u }).first();
  // A busy development server shows the page a while before its buttons work.
  await expect(async () => {
    if (!(await create.isVisible())) await page.getByRole("button", { name: "Multiplayer", exact: true }).first().click({ timeout: 1_000 });
    await expect(create).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await create.click();
  await page.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
  await page.getByRole("button", { name: "Fill bots", exact: true }).click();
  const waiting = page.locator(".mpSeatInfo strong.plate");
  // The Store sells two nameplates at these bots' prices.
  await expect(waiting).toHaveCount(2);
  const plates = await waiting.evaluateAll((names) => names.map((name) => (name as HTMLElement).dataset.plate));
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await shoot(page, "mp-waiting", size, "en");
  }
  await page.setViewportSize(SIZES[0]);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.locator(".playerProfile")).toHaveCount(4, { timeout: 30_000 });
  const dealt = await expectDressed(page, 3);
  expect(await page.locator(".scorePlayerName.plateStripe").evaluateAll((names) => names.map((name) => (name as HTMLElement).dataset.plate))).toEqual(plates);

  await page.reload();
  await expect(page.locator(".playerProfile")).toHaveCount(4, { timeout: 30_000 });
  expect(await expectDressed(page, 3)).toEqual(dealt);

  await page.setViewportSize(SIZES[2]);
  await expect(page.locator(".mpmProfile")).toHaveCount(4);
  await expectDressed(page, 3, false);
  await page.setViewportSize(SIZES[0]);

  await playToTrick(page);
  await shoot(page, "mp-table", SIZES[0], "en");
  if (shots === undefined) return;
  for (const [size, language] of [[SIZES[1], "lv"], [SIZES[2], "en"], [SIZES[2], "lv"], [SIZES[0], "lv"]] as const) {
    await page.setViewportSize(size);
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    await page.reload();
    await expect(page.locator(isPhone(size) ? ".mpmProfile" : ".playerProfile")).toHaveCount(4, { timeout: 30_000 });
    await page.waitForTimeout(1_500);
    await shoot(page, "mp-table", size, language);
  }
});

test.describe("Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  const NOW = Date.UTC(2026, 11, 22, 12);
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
  const ROOM = "bot-looks";

  /** A room as the server tells it: the player and three bots, one of them in a leaver's seat. */
  async function openRoom(page: Page, size: Size, language: string, at: "playing" | "passing" | "roundOver"): Promise<void> {
    await prepare(page, size, language);
    await page.clock.setFixedTime(NOW);
    await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
    // Each on a nameplate, also the one for whom none was left: there the robot has the least room.
    const look = (seat: number): { readonly loadout: PublicLoadout } => ({ loadout: { ...botLoadout(ROOM, seat, "middle"), plate: seat === 2 ? "plate.emerald" : "plate.amethyst" } });
    const seats = [human("Marta", { avatar: "avatar-01" }), { ...bot, ...look(1) }, { ...bot, ...look(2) }, { ...leaverBot, ...look(3) }] as const;
    const line = { tiles: [{ left: 3, right: 6, seat: 1 }, { left: 6, right: 6, seat: 2 }, { left: 6, right: 4, seat: 3 }, { left: 4, right: 4, seat: 0 }, { left: 4, right: 1, seat: 1 }], first: 1 } as const;
    await page.routeWebSocket((url) => Number(url.port) === serverPort && url.pathname === "/ws", (ws) => {
      const send = (frame: object) => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: NOW });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW });
        if (type !== "CLASSIC_LIST_SUBSCRIBE") return;
        send(listFrame([summary({ owner: seats[0], state: "PLAYING", seats: [seats[0], bot, bot, leaverBot] })], NOW));
        send(roomFrame({ state: "PLAYING", seats, pot: 0 }, 0, NOW));
        const playing = playingTable({ turnClock: { opensAt: NOW - 1_000, endsAt: NOW + 17_000 } }, { line, turn: 0, handCounts: [2, 5, 6, 6] });
        send(stateFrame(at === "roundOver" ? roundOverTable({ nextRoundAt: NOW + 8_000 }) : playing, 0, NOW));
        // Time stands still here, so the pass stays on the screen.
        if (at === "passing") send(eventFrame([{ type: "PASSED", seat: 1 }], playing, 0, NOW));
      });
    });
    await page.goto("about:blank");
    await page.goto("/#classic-rooms");
    await expect(page.locator(".classicProfile")).toHaveCount(4);
  }

  for (const size of SIZES)
    for (const language of LANGUAGES) {
      test(`in a room (${size.width}px, ${language})`, async ({ page }) => {
        for (const at of ["playing", "passing", "roundOver"] as const) {
          await openRoom(page, size, language, at);
          await shoot(page, `classic-room-${at}`, size, language);
          if (at === "playing") await expectDressed(page, 3, !isPhone(size));
          await expect(page.locator(".classicProfile .cupSeatBot svg")).toHaveCount(3);
          // "Pass" and the round's points come under the name and push it up.
          const chips = { playing: 0, passing: 1, roundOver: 3 }[at];
          await expect(page.locator(".classicSeat .classicChip")).toHaveCount(chips);
          const gaps = await page.locator(".classicProfile:has(.cupSeatBot)").evaluateAll((seats) =>
            seats.map((seat) => {
              const robot = Math.max(...[...seat.querySelectorAll(".cupSeatBot svg > *")].map((part) => part.getBoundingClientRect().bottom));
              return Math.min(...[".plate", ".profileName"].map((part) => seat.querySelector(part)!.getBoundingClientRect().top)) - robot;
            })
          );
          expect(gaps).toHaveLength(3);
          for (const gap of gaps) expect(gap, `${at}: the robot stands above the name and its plate`).toBeGreaterThanOrEqual(0);
          await expect(page.locator(".classicRowName.plateStripe")).toHaveCount(3);
        }
      });

      test(`against bots, but for the browser's first match (${size.width}px, ${language})`, async ({ page }) => {
        test.setTimeout(120_000);
        await prepare(page, size, language, { "domino-poker-game": "classic" });
        for (const [at, level] of [[0, "first"], [1, "normal"], [2, "hard"]] as const) {
          await page.goto("about:blank");
          await page.goto("/#classic=bot-looks-3");
          const setup = page.locator(".classicSetupDialog");
          await setup.locator("fieldset").first().getByRole("button").nth(level === "hard" ? 2 : 1).click();
          await setup.locator(".primaryButton").click();
          await expect(page.locator(".classicProfile")).toHaveCount(4);
          if (at === 0) {
            await expect(page.locator(".classicTutorial > *").first()).toBeVisible();
            expect((await avatars(page)).filter(({ frame, title }) => frame !== "" || title !== "")).toEqual([]);
          } else {
            await expectDressed(page, 3, !isPhone(size));
            await expect(page.locator(".classicHandTile.can").first()).toBeVisible({ timeout: 20_000 });
          }
          await shoot(page, `classic-sp-${level}`, size, language);
        }
      });
    }
});
