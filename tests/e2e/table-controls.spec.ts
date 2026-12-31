import { join } from "node:path";

import { dayDeal } from "@domino-poker/core/pyramid";
import { pyramidDealText, type PyramidDay } from "@domino-poker/shared";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { bothGamesListFrame, fivesFrame, fivesTable, human, roomFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { chatHistory, seatFrame } from "../../apps/web/test/cup/table/messages";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { coveredBy, GAMES, openClassicAs, openDomino } from "./full-tables";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { mockUpdate } from "./update-mocks";

// The upper right corner of every kind of table: on a computer the sound, the rules and the way
// out, in this order and in the same place; on a phone the way out alone. Nothing lies over
// them, nor they over anything a player must see.
//
// TABLE_SHOTS_DIR names a folder to also write pictures to: the corner on a computer, and the whole
// screen with the sound's panel, with the rules and on a phone.

const shots = process.env.TABLE_SHOTS_DIR;
const LAPTOP = { width: 1366, height: 768 };
const COMPUTERS = [LAPTOP, { width: 1920, height: 1080 }];
const PHONE = { width: 390, height: 844 };
const SIDEWAYS = { width: 844, height: 390 };
const ONE_HOUR = 3_600_000;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.setTimeout(90_000);

interface Table {
  readonly open: (page: Page) => Promise<unknown>;
  /** What the buttons of its corner are called, from the left. */
  readonly corner: readonly string[];
  /** The title of its rules. */
  readonly rules: string;
  /** What a phone has there: the way out, and at the Daily Pyramid its rules. */
  readonly phone?: readonly string[];
  /** The signs of the buttons on the table itself: a phone's chat, and the reactions. */
  readonly signs?: readonly string[];
  /** How many of a computer's buttons are left on a phone held sideways, which has a computer's table in small. */
  readonly sideways: number;
  /** Why this run does not have the table. */
  readonly missing?: string | false;
}

const [, , CUP] = GAMES;
const needsClassic = !CLASSIC_RUN && CLASSIC_RUN_NOTE;
const needsFives = !FIVES_RUN && FIVES_RUN_NOTE;

/** A match against bots, from the setup over the lobby. */
const againstBots = (address: string) => async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem("domino-poker-classic-tutorial", "used"));
  await mockUpdate(page);
  await page.goto(address);
  const setup = page.locator(".classicSetupDialog");
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".classicHandTile").first()).toBeVisible();
};

/** A room of All Fives with its match on. `you`: null for one who watches. */
const fivesRoom = (you: 0 | null) => async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem("domino-poker-classic-tutorial", "used"));
  const world = await mockUpdate(page, { place: "classic-rooms", signedIn: true });
  const now = Date.now();
  const seats = [human("Marta"), human("Janis"), human("Aleks77"), human("Cids")] as const;
  const room = { rules: "fives", target: 150, state: "PLAYING", seats } as const;
  const table = [roomFrame(room, you, now), fivesFrame(fivesTable({ turnClock: { opensAt: now, endsAt: now + ONE_HOUR } }), you, now)];
  world.answers.set("CLASSIC_LIST_SUBSCRIBE", you === null ? [bothGamesListFrame([summary(room)])] : table);
  world.answers.set("CLASSIC_VIEW", table);
  await page.goto("/#fives-rooms");
  if (you === null) await page.locator(".classicRoomWatch").click();
  await expect(page.locator(".fivesEnd, .classicLine .classicTile").first()).toBeVisible();
};

/** The day's pyramid, as the server gives it to who plays it for the first time. */
async function openPyramid(page: Page): Promise<void> {
  await mockUpdate(page, { signedIn: true });
  const now = Date.now();
  const { deal, par } = dayDeal("table-controls");
  const day: PyramidDay = { day: new Date(now).toISOString().slice(0, 10).replaceAll("-", ""), par, pockets: 2, serverNow: now, endsAt: now + ONE_HOUR, deal: pyramidDealText(deal), run: { status: "open", startedAt: now }, top: [], me: null };
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" };
  await page.route((url) => Number(url.port) === serverPort && url.pathname.startsWith("/daily/pyramid"), (route) => route.fulfill({ headers, body: JSON.stringify(day) }));
  await page.goto("/#daily-pyramid");
  await page.locator(".pyrPlay:enabled").click();
  await expect(page.locator(".pyrTile[aria-label]")).toHaveCount(28);
}

const DOMINO = { corner: ["Sound settings", "Game rules", "Exit"], rules: "Game rules", sideways: 3 };
const CLASSIC = { corner: ["Sound settings", "Game rules", "Exit"], rules: "Classic Domino rules", sideways: 1, missing: needsClassic };
const FIVES = { corner: ["Sound settings", "Game rules", "Exit"], rules: "All Fives rules", sideways: 1, missing: needsFives };

const TABLES: Readonly<Record<string, Table>> = {
  "Domino Poker against bots": {
    ...DOMINO,
    open: async (page) => {
      await mockUpdate(page);
      await page.goto("/");
      await pressUntil(page.locator(".playButton:visible, .compactPlayButton:visible").first(), page.locator(".spRoomBg"));
      const bid = page.locator(".bidDialog .bidButton:enabled").first();
      await bid.click();
      await expect(page.locator(".bidDialog")).toHaveCount(0);
    }
  },
  "a Domino Poker room": { ...DOMINO, signs: ["reactions"], open: openDomino },
  "a table of the Weekly Challenge": { ...DOMINO, signs: ["chat", "reactions"], open: CUP.open, missing: CUP.skip && CUP.note },
  "Classic Domino against bots": { ...CLASSIC, open: againstBots("/#classic=table-controls") },
  "a room of Classic Domino": { ...CLASSIC, corner: ["Sound settings", "Game rules", "Close room"], signs: ["chat", "reactions"], open: openClassicAs(0) },
  "a room of Classic Domino for who watches": { ...CLASSIC, corner: ["Sound settings", "Game rules", "Back to rooms"], signs: ["chat"], open: openClassicAs(null) },
  "All Fives against bots": { ...FIVES, open: againstBots("/#fives") },
  "a room of All Fives": { ...FIVES, corner: ["Sound settings", "Game rules", "Close room"], signs: ["chat", "reactions"], open: fivesRoom(0) },
  "a room of All Fives for who watches": { ...FIVES, corner: ["Sound settings", "Game rules", "Back to rooms"], signs: ["chat"], open: fivesRoom(null) },
  "the Daily Pyramid": { corner: ["Sound settings", "Game rules", "Exit"], rules: "How to play the Daily Pyramid", phone: ["How to play", "Exit"], sideways: 1, open: openPyramid }
};

const buttons = (page: Page): Locator => page.locator(".safeControls .uiIconButton:visible");
const panel = (page: Page): Locator => page.locator(".soundPanel");
const picture = async (page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> => {
  if (shots === undefined) return;
  // What has just opened gets its pictures a moment later; the development server's own badge is not the game's.
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, `${name}.png`), ...(clip === undefined ? {} : { clip }) });
};

const around = async (part: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const { x, y, width, height } = (await part.boundingBox())!;
  return { x: Math.max(0, x - 20), y: y - 20, width: width + 40, height: height + 40 };
};

/** Each button from the left: its name, its size and its sign's, how far it is from the corner, and whether a press in its middle meets it. */
const cornerOf = (page: Page) =>
  buttons(page).evaluateAll((all) =>
    all
      .map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const met = document.elementFromPoint(x + width / 2, y + height / 2);
        return { name: button.getAttribute("aria-label"), left: Math.round(x), size: [width, height], sign: button.querySelector(".reliefIcon")?.getBoundingClientRect().width, top: Math.round(y), right: Math.round(innerWidth - x - width), met: met !== null && button.contains(met) };
      })
      .sort((a, b) => a.left - b.left)
      .map(({ left: _, ...rest }) => rest)
  );

/** What each of the parts lies over, of all that a player must see. */
const covered = async (parts: Locator): Promise<string[]> => (await Promise.all((await parts.all()).map(coveredBy))).flat();

for (const [name, { open, corner, rules, phone = corner.slice(-1), signs = [], sideways, missing }] of Object.entries(TABLES)) {
  test(`${name}: the buttons of the corner on a computer and a phone`, async ({ page }) => {
    test.skip(Boolean(missing), missing || undefined);
    const shot = name.replaceAll(" ", "-");
    await page.setViewportSize(LAPTOP);
    await open(page);

    for (const size of COMPUTERS) {
      await page.setViewportSize(size);
      await expect
        .poll(() => cornerOf(page), { message: `${size.width}x${size.height}` })
        .toEqual(corner.map((label, nth) => ({ name: label, size: [48, 48], sign: 32, top: 20, right: 20 + (corner.length - 1 - nth) * 64, met: true })));
      expect(await covered(buttons(page))).toEqual([]);
      await picture(page, `${shot}-${size.width}`, { x: size.width - 720, y: 0, width: 720, height: 420 });
    }

    await page.setViewportSize(LAPTOP);
    const sound = page.getByRole("button", { name: "Sound settings" });
    await sound.click();
    const { x, y, width, height } = (await panel(page).boundingBox())!;
    expect([x >= 0, y >= 0, x + width <= LAPTOP.width, y + height <= LAPTOP.height]).toEqual([true, true, true, true]);
    await picture(page, `${shot}-sound`);
    // Used, it stays; Escape closes it, and only it.
    await panel(page).getByText("Background music").click();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(buttons(page)).toHaveCount(corner.length);
    // A press beside it, where there is nothing.
    await sound.click();
    await expect(panel(page)).toBeVisible();
    await page.mouse.click(6, LAPTOP.height - 6);
    await expect(panel(page)).toHaveCount(0);
    // A press on the next button closes it and does what that button does.
    await sound.click();
    const dialog = page.getByRole("dialog", { name: rules, exact: true });
    await page.getByRole("button", { name: "Game rules", exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await picture(page, `${shot}-rules`);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.setViewportSize(PHONE);
    const out = page.locator(".mpmLeaveButton:visible");
    await expect(out).toHaveCount(phone.length);
    expect((await out.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).sort()).toEqual([...phone].sort());
    await expect(buttons(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(Sound settings|Game rules)$/ })).toHaveCount(0);
    expect(await covered(out)).toEqual([]);
    // No smaller than a relief can be read, and whole in its button.
    const drawn = await page.locator(".cupTableChatToggle, .classicChatToggle, .reactionButton").evaluateAll((all) =>
      all.map((one) => {
        const sign = one.querySelector<HTMLElement>(":scope > .reliefIcon")!;
        const width = sign.getBoundingClientRect().width;
        return [sign.dataset.icon, width >= 24 && width <= one.getBoundingClientRect().width * 0.7];
      })
    );
    expect(drawn.sort()).toEqual(signs.map((sign) => [sign, true]));
    await picture(page, `${shot}-phone`);

    await page.setViewportSize(SIDEWAYS);
    await expect(buttons(page)).toHaveCount(sideways);
    await picture(page, `${shot}-sideways`);
  });
}

/** A phone at a table of the Weekly Challenge. Answers with what sends it a frame of the server. */
async function cupOnPhone(page: Page): Promise<(frame: object) => void> {
  let socket: WebSocketRoute | null = null;
  const send = (frame: object): void => socket?.send(JSON.stringify(frame));
  await page.setViewportSize(PHONE);
  await mockCup(page, STATES.playing);
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        send(seatFrame({ game: { phase: "playing", currentPlayerIndex: 2 }, serverNow: Date.now() }));
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(".cupTableLayer[data-phone]")).toBeVisible();
  return send;
}

test("the three dots of the chat's sign move while a line waits unread, and rest once it is read", async ({ page }) => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const send = await cupOnPhone(page);
  const chat = page.locator(".cupTableChatToggle");
  /** How far each dot is lifted now. */
  const lifted = () => chat.locator(".chatIconDot").evaluateAll((dots) => dots.map((dot) => new DOMMatrix(getComputedStyle(dot).transform).m42));
  await expect(chat).toBeVisible();
  expect(await lifted()).toEqual([0, 0, 0]);
  await picture(page, "chat-read", await around(chat));

  send(chatHistory([{ id: "c1", at: Date.now(), text: "Good luck, everyone!" }]));
  await expect(chat).toHaveAttribute("data-unread");
  // Each has its own moment, and is up in the end.
  for (const nth of [0, 1, 2]) await expect.poll(async () => (await lifted())[nth]!, { intervals: [30] }).toBeLessThan(-2);
  await picture(page, "chat-unread", await around(chat));

  await chat.click();
  await page.locator(".cupTableChatClose").click();
  await expect(chat).not.toHaveAttribute("data-unread");
  expect(await lifted()).toEqual([0, 0, 0]);
});

/** The tables with a chat at which leaving asks first. */
const ASKING = ["a table of the Weekly Challenge", "a room of Classic Domino", "a room of All Fives"];

for (const name of ASKING) {
  const { open, missing } = TABLES[name]!;
  test(`${name}: on a phone the question of the way out lies over the open chat`, async ({ page }) => {
    test.skip(Boolean(missing), missing || undefined);
    await page.setViewportSize(PHONE);
    await open(page);
    const chat = page.locator(".cupTableChatSheet");
    await page.locator(".cupTableChatToggle, .classicChatToggle").click();
    await chat.locator(".mpChatInput").fill("well pl");

    await page.locator(".mpmLeaveButton").click();
    const question = page.locator(".alertDialog");
    const answers = question.locator(".dialogActions button");
    await expect(answers).toHaveCount(2);
    await picture(page, `${name.replaceAll(" ", "-")}-leave-over-chat`);
    // A press meets the button itself, not what lies over it.
    for (const answer of await answers.all()) await answer.click({ trial: true, timeout: 5_000 });
    await answers.first().click();
    await expect(question).toHaveCount(0);
    await expect(chat.locator(".mpChatInput")).toHaveValue("well pl");
  });
}
