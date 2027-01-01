import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dayDeal } from "@domino-poker/core/pyramid";
import { PYRAMID_CLEAR_COINS, pyramidDealText, type cup, type DailyRewards, type FriendLists, type InvitedFriends, type Letters, type MyTeam, type PublicKey, type PyramidDay, type PyramidFinished, type social, type Talk, type TreeView, type update, type WheelView } from "@domino-poker/shared";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { analystTexts } from "../../apps/web/lib/analyst/texts";
import { friendTexts } from "../../apps/web/lib/friends/texts";
import { letterTexts } from "../../apps/web/lib/letters/texts";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { TEAMS_NAME } from "../../apps/web/lib/teams/brand";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import type { Locale } from "../../apps/web/lib/i18n";
import { SCENE_LOOKS } from "../../apps/web/lib/theme";
import { DEFAULT_GLASS_SETTINGS, GLASS_CHANGE_EVENT, GLASS_PRESET_IDS, GLASS_SETTINGS_KEY, glassCss, withPreset, type GlassPresetId, type GlassSettings } from "../../apps/web/lib/glass/settings";
import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { exampleReview } from "../../apps/web/lib/review/exampleReview";
import { lastWeek as analystLastWeek, rowsOf, thisWeek as analystThisWeek } from "../../apps/web/test/analyst/week";
import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { chatFrame, closedFrame, human, matchOverTable, playingTable, roomFrame, stateFrame } from "../../apps/web/test/classic/rooms/frames";
import { chatHistory, RESULT, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { patronsOf, viewOf } from "../../apps/web/test/cup/views";
import { daysOf, groupOf, myLeague, newcomer, NOT_DRAWN, todayCounted } from "../../apps/web/test/league/answers";
import { endOf, TODAY } from "../../apps/web/test/league/leagueServer";
import { keyOf } from "../../apps/web/test/publicKey";
import { answered, PUZZLES } from "../../apps/web/test/puzzles/puzzles";
import { asLeader, asMember, outside, person, toJoin, wants } from "../../apps/web/test/teams/answers";
import { grown } from "../../apps/web/test/teams/crystals";
import { tableOf, teamsOf } from "../../apps/web/test/teams/table";
import { startBossRound } from "./boss-round";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, mockLive, START, STATES } from "./cup-mocks";
import { openDomino } from "./full-tables";
import { friendsOf } from "./lobby-parts";
import { andPicturesCome } from "./pictures-come";
import { serverPort } from "./ports";
import { bestLine, dealOn, play } from "./pyramid-run";
import { readings } from "./readable";
import { openRoomTable, type RoomMoment } from "./room-table";
import { mockSocial } from "./social-mocks";
import { test as strong } from "./strong-computer";
import { MP_BEFORE_START, MP_ROOM, mockUpdate, openAt, PAGE_VERSION } from "./update-mocks";

// Every window of the game, with Glass off and with each of its styles: it has the one surface
// of `glass.css`, and its words can be read over the worst there is behind a window, a table
// full of white tiles. Its frame (`window-frame.css`) lies over it and covers no word and no button.
//
// WINDOW_SHOTS_DIR names a folder to also write pictures to, of each window where it really
// stands, off and on; WINDOW_SIZES (`1366x768,390x844`) and WINDOW_LANGUAGES what they are of. WINDOW_LOOK names one look
// that all is read and drawn in, with every glass, and nothing in the others.

const shots = process.env.WINDOW_SHOTS_DIR;
const SIZES = (process.env.WINDOW_SIZES ?? "1366x768,390x844").split(",").map((size) => {
  const [width, height] = size.split("x").map(Number) as [number, number];
  return { width, height };
});
type Size = (typeof SIZES)[number];
const LANGUAGES = process.env.WINDOW_LANGUAGES?.split(",") ?? ["en"];
/** The least contrast there may be: solid, every word has it; through glass, what is easy to read may have less. */
const LEAST = { normal: 4.5, easyOnGlass: 3 } as const;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.setTimeout(360_000);
// Half an hour on GitHub, so it is shared out there: no test here needs another.
test.describe.configure({ mode: "parallel" });

/** White tiles side by side, as close as they never lie on a table. */
const TILES = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="112"><rect width="64" height="112" fill="#1b6048"/><rect x="3" y="3" width="58" height="106" rx="8" fill="#ecedee"/><path d="M10 56h44" stroke="#111" stroke-width="2"/><g fill="#111"><circle cx="20" cy="20" r="5"/><circle cx="44" cy="40" r="5"/><circle cx="32" cy="82" r="5"/></g></svg>'
)}")`;

const EVERY_THEME = ["", ...THEME_SLUGS];
/** What a season leaves on a window hangs down behind its title, whatever its glass: each window is read once with it. */
const IN_SEASON = SCENE_LOOKS.map((look) => [look, "off"] as const);

type Glass = GlassPresetId | "off";
const EVERY_GLASS: readonly Glass[] = ["off", ...GLASS_PRESET_IDS];
const ONLY_LOOK = process.env.WINDOW_LOOK;
/** The looks that a window is read in, each with its glass. */
const wornIn = (themes: readonly string[]): readonly (readonly [theme: string, glass: Glass])[] => {
  const each = (all: readonly string[]) => all.flatMap((theme) => EVERY_GLASS.map((glass) => [theme, glass] as const));
  return ONLY_LOOK === undefined ? [...each(themes), ...IN_SEASON] : each([ONLY_LOOK]);
};

/**
 * What is read in a window. A card or a button filled with a colour of its own (`data-own`) is read, or not, whatever window it is in; what is dimmed on
 * purpose or read by itself stands apart. Crystal Cave has its own colours for the boxes too, so there they are read as well, but for two icons: one with
 * a disc of its own, which goes away with it as it is measured, and the golden coin on a golden button, beside its number.
 */
const partsRead = (theme: string): string => `*:not([data-apart], [data-apart] *, ${theme === "crystal-cave" ? "svg[data-own], .tmCoins *" : "[data-own], [data-own] *"})`;

/** What the settings' own switch and styles do, without the settings' window in the way. */
async function setGlass(page: Page, glass: Glass, own: Partial<GlassSettings> = {}): Promise<void> {
  const settings = glass === "off" ? DEFAULT_GLASS_SETTINGS : { ...withPreset(DEFAULT_GLASS_SETTINGS, glass), enabled: true, quality: "full" as const, ...own };
  await page.evaluate(
    ([css, key, saved, changed]) => {
      const root = document.documentElement;
      delete root.dataset.glass;
      Object.assign(root.dataset, css.attrs);
      for (const [name, value] of Object.entries(css.vars)) root.style.setProperty(name, value);
      localStorage.setItem(key, saved);
      window.dispatchEvent(new CustomEvent(changed));
    },
    [glassCss(settings), GLASS_SETTINGS_KEY, JSON.stringify(settings), GLASS_CHANGE_EVENT] as const
  );
  // The lens is made a task later, and drawn in the frame after it.
  await page.waitForTimeout(80);
}

/** Draws the page in a theme, with what a season leaves on a window, and in a glass. */
async function wearLook(page: Page, theme: string, glass: Glass = "off"): Promise<void> {
  await andPicturesCome(page, async () => {
    await page.evaluate((id) => void (document.documentElement.dataset.theme = id), theme);
    await setGlass(page, glass);
  });
}

/** Lays the white tiles right behind the window, under the shade a dialog has over the page. */
async function overTiles(window: Locator): Promise<void> {
  await window.evaluate((element, tiles) => {
    const shade = element.closest<HTMLElement>(".modalBackdrop");
    const around = shade ?? element.parentElement!;
    around.style.isolation = "isolate";
    const bed = document.createElement("div");
    bed.dataset.bed = "";
    const scrim = shade === null ? "transparent" : getComputedStyle(shade).backgroundColor;
    bed.style.cssText = `position:absolute;inset:-3000px;z-index:-1;pointer-events:none;background:linear-gradient(${scrim},${scrim}),${tiles}`;
    around.prepend(bed);
  }, TILES);
}

/** Small menus, a phone's sheets and the windows that are a phone's whole screen: no frame. */
const isFrameless = (name: string, { width, height }: Size): boolean =>
  /^(?:bid|reactions|lobby-chat|classic-chat|cup-chat|cup-grid-table|friends-more)$/u.test(name) ||
  (width <= 480 && /^(?:vault|store|friends(?:-nobody|-called|-invited.*|-letters.*)?$|league(?!-rules))/u.test(name)) ||
  (Math.min(width, height) <= 480 && name === "review") ||
  (width <= 768 && width < height && name.startsWith("gifts"));

/** How round windows are, in px: the corners are drawn for no rounder one. */
const ROUND = [16, 18];

/** What the corners of a window are drawn over, and whether the window takes them along when it scrolls. */
const frameOf = (window: Locator) =>
  window.evaluate((element) => {
    const lines = getComputedStyle(element, "::before");
    const edge = element.getBoundingClientRect();
    const scale = edge.width / (element as HTMLElement).offsetWidth;
    const size = Number.parseFloat(lines.getPropertyValue("--frame-size")) * scale;
    // It begins inside the window's border.
    const border = element.clientLeft * scale;
    const [left, right, top, bottom] = [edge.left + border, edge.right - border, edge.top + border, edge.bottom - border];
    // How far in from the rim a corner is drawn, and how far along it, as parts of its size: a step, and the ends of its
    // lines. Not the thin dashes further on: they lie at the very rim, where only what is scrolled half out of sight comes.
    const ink = [[0.38, 0.38], [0.5, 0.17], [0.17, 0.5], [0.56, 0.1], [0.1, 0.56]] as const;
    const corners = (["tl", "tr", "bl", "br"] as const).filter((at) => lines.getPropertyValue(`--frame-${at}`).trim() !== "none");
    const drawn = corners.flatMap((at) => ink.map(([w, h]) => new DOMRect(at.endsWith("l") ? left : right - w * size, at.startsWith("t") ? top : bottom - h * size, w * size, h * size)));

    const words: (readonly [string, Element, DOMRect])[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      if (node.textContent!.trim() !== "") for (const box of range.getClientRects()) words.push([node.textContent!.trim().slice(0, 40), node.parentElement!, box]);
    }
    for (const button of element.querySelectorAll("button, a, input")) words.push([button.getAttribute("aria-label") ?? button.textContent!.slice(0, 40), button, button.getBoundingClientRect()]);
    /** Without what a part that scrolls hides. */
    const seen = (part: Element, box: DOMRect): DOMRect => {
      let [x, y, r, b] = [box.left, box.top, box.right, box.bottom];
      for (let at: Element | null = part; at !== null && at !== element.parentElement; at = at.parentElement) {
        if (getComputedStyle(at).overflowY === "visible") continue;
        const clip = at.getBoundingClientRect();
        [x, y, r, b] = [Math.max(x, clip.left), Math.max(y, clip.top), Math.min(r, clip.right), Math.min(b, clip.bottom)];
      }
      return new DOMRect(x, y, Math.max(0, r - x), Math.max(0, b - y));
    };
    // A hair's breadth at the very rim is not seen.
    const meet = (one: DOMRect, other: DOMRect): boolean => Math.min(Math.min(one.right, other.right) - Math.max(one.left, other.left), Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)) > 1.5;
    const wayOut = [...element.querySelectorAll(".uiIconButton")].map((button) => button.getBoundingClientRect()).some((box) => right - box.right < 28 && box.top - top < 28 && box.top >= top);
    return {
      drawn: lines.content !== "none",
      round: Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
      covers: [...new Set(words.filter(([, part, box]) => drawn.some((corner) => meet(corner, seen(part, box)))).map(([what]) => what))],
      atWayOut: wayOut && corners.includes("tr"),
      goesAlong: getComputedStyle(element).overflowY !== "visible" && element.scrollHeight - element.clientHeight > 1 && /auto|scroll/u.test(getComputedStyle(element).overflowY)
    };
  });

interface Look {
  /** One window, as it stands open now; read in the game's own colours, or in those of `themes` too. */
  (name: string, window: Locator, themes?: readonly string[]): Promise<void>;
  readonly size: Size;
  readonly phone: boolean;
  readonly language: string;
  /** Every word that is not read well enough. */
  readonly unread: string[];
  /** The least contrast found, by what was read. */
  readonly least: Map<string, readonly [contrast: number, what: string]>;
}

function lookAt(page: Page, size: Size, language: string): Look {
  const unread: string[] = [];
  const found: Look["least"] = new Map();
  const look = async (name: string, window: Locator, themes: readonly string[] = [""]): Promise<void> => {
    await expect(window, name).toBeVisible({ timeout: 30_000 });
    await window.evaluate((element) => Promise.all([element, element.closest(".modalBackdrop")].flatMap((each) => each?.getAnimations() ?? []).filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity).map((each) => each.finished)));
    // The development server's own badge lies over the corner, and over what is pressed there.
    await page.addStyleTag({ content: "nextjs-portal { display: none }" });
    if (shots !== undefined) {
      for (const glass of ["off", DEFAULT_GLASS_SETTINGS.preset as GlassPresetId] as const) {
        await wearLook(page, ONLY_LOOK ?? "", glass);
        await page.screenshot({ path: `${shots}/${name}-${language}-${size.width}-${glass === "off" ? "off" : "on"}.png`, caret: "initial" });
      }
    }
    if ((await window.getAttribute("role")) === "dialog") {
      const frame = await frameOf(window);
      expect(frame.drawn, `${name}: has a frame`).toBe(!isFrameless(name, size));
      if (frame.drawn) {
        expect(ROUND, `${name}: how round it is`).toContain(frame.round);
        expect(frame, `${name}: its frame`).toMatchObject({ covers: [], atWayOut: false, goesAlong: false });
      }
    }
    await overTiles(window);
    await window.evaluate((element) => {
      const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
      for (const part of element.querySelectorAll<HTMLElement>("*")) {
        const { backgroundColor, opacity } = getComputedStyle(part);
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = backgroundColor;
        pen.fillRect(0, 0, 1, 1);
        if (pen.getImageData(0, 0, 1, 1).data[3] === 255) part.dataset.own = "";
        if (Number(opacity) < 1) part.dataset.apart = "";
      }
    });
    expect((await window.boundingBox())!.y, `${name}: its top is on the screen`).toBeGreaterThanOrEqual(0);
    const inWindow = await window.evaluate((element) => element.parentElement!.closest(".glass") !== null && element.closest("dialog") === null);
    for (const [theme, glass] of wornIn(themes)) {
      await wearLook(page, theme, glass);
      const surface = await window.evaluate((element) => {
        const { backdropFilter, backgroundColor } = getComputedStyle(element);
        return { blurs: backdropFilter !== "none", solid: !/\/ 0?\.\d|rgba/u.test(backgroundColor) };
      });
      expect(surface, `${name}, glass ${glass}`).toEqual({ blurs: glass !== "off" && !inWindow, solid: glass === "off" || inWindow });
      for (const { words, contrast, easy } of await readings(page, window.locator(partsRead(theme)).or(window))) {
        if (!/[\p{L}\p{N}]/u.test(words)) continue;
        const what = `${name}${theme && `, ${theme}`}, glass ${glass}: ${contrast.toFixed(2)} "${words}"`;
        const kind = `${glass}, ${easy ? "easy" : "normal"}`;
        if (contrast < (found.get(kind)?.[0] ?? Infinity)) found.set(kind, [contrast, what]);
        const least = easy && glass !== "off" ? LEAST.easyOnGlass : LEAST.normal;
        if (contrast < least) unread.push(what);
      }
    }
    await page.evaluate(() => delete document.documentElement.dataset.theme);
    await page.locator("[data-bed]").evaluateAll((all) => all.forEach((bed) => bed.remove()));
    await setGlass(page, "off");
  };
  return Object.assign(look, { size, phone: size.width < 768, language, unread, least: found });
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };

/** The server's answers at these paths; at any other it knows nothing. */
async function serve(page: Page, answers: Readonly<Record<string, unknown>>): Promise<void> {
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
}

const MARTA = "0123456789abcdef0123456789abcdef";
const LEVELS = ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"];
const people = ["Marta", "Long_Name_Of_20_Char", "Aleks77", "Cids"];
const listed = people.map((username, nth) => ({ rank: nth + 1, publicKey: nth === 0 ? MARTA : keyOf(username), username, avatar: `avatar-0${nth + 1}`, wins: 40 - nth, losses: 10 + nth, gamesPlayed: 50, winRate: (40 - nth) / 50, language: "en" }));
/** All that can be told of a team's coins, and so few rows that none lies under the fade at the foot. */
const BOOK_OF_THE_BANK = (() => {
  const [leader, member] = [person("Long_Name_Of_20_Char"), person("Aleks77")];
  const noon = new Date().setHours(12, 0, 0, 0);
  const rows = [
    { at: noon, delta: -500_000, reason: "grant", member: leader, by: leader },
    { at: noon - 86_400_000, delta: -888_888_888, reason: "grant", member, by: leader },
    { at: noon - 86_400_001, delta: 888_888_888_888, reason: "deposit", member: leader, by: leader },
    { at: noon - 40 * 86_400_000, delta: -75_000, reason: "share", member, by: null }
  ].map((row) => ({ ...row, balance: 888_888_888_888 }));
  return { rows, next: null };
})();
const accountAnswers = (language: string): Record<string, unknown> => ({
  "/auth/me": { user: { id: "windows-e2e", publicKey: MARTA, username: "Marta", avatar: "avatar-02" }, stats: { wins: 17, losses: 24, gamesPlayed: 41 }, rankBadge: null, balance: 9_000_000, language },
  "/store/owned": { owned: LEVELS },
  "/store/loadout": { loadout: {}, public: {}, saved: true },
  "/profile/me": { publicStats: true, showcase: null, earned: ["cup.champion"] },
  [`/profile/${MARTA}`]: { username: "Marta", avatar: "avatar-02", loadout: {}, trophies: [], stats: { wins: 17, winRate: 0.41, games: 41, classicWins: 3 } },
  "/auth/leaderboard": { entries: listed, me: { status: "ranked", entry: listed[0] }, minGames: 10 },
  "/classic/leaderboard": people.map((displayName, nth) => ({ rank: nth + 1, displayName, avatar: `avatar-0${nth + 1}`, games: 35 - nth, wins: 30 - nth, winRate: 0.8, publicKey: nth === 0 ? MARTA : keyOf(displayName) })),
  "/stats": { bidAccuracy: { met: 12, exceeded: 4, missed: 6 }, spByDifficulty: { medium: { p1: 4, p2: 3, p3: 2, p4: 2 }, hard: { p1: 1, p2: 1, p3: 1, p4: 1 }, epic: { p1: 0, p2: 0, p3: 0, p4: 0 } }, mpPlacement: { p1: 9, p2: 8, p3: 12, p4: 12 } },
  "/review/recent": { games: [{ matchId: "three", finishedAt: Date.now() - 86_400_000, rounds: 7, placement: 2 }] },
  "/review/three": { ...exampleReview(), matchId: "three", names: [...people] },
  "/daily/tasks": {
    serverDay: "20261223", secondsUntilReset: 3_661, anyClaimable: true,
    tasks: [["win10_medium", "medium", 10, 2_000], ["win20_hard", "hard", 20, 4_000], ["win30_epic", "epic", 30, 8_000], ["win50_epic", "epic", 50, 16_000]].map(([id, difficulty, requiredRounds, rewardCoins], nth) => ({ id, difficulty, requiredRounds, rewardCoins, order: nth + 1, progress: nth < 2 ? 1 : 0, claimed: nth === 1, unlocked: nth < 2, claimable: nth === 0 }))
  },
  "/weekly/tasks": weeklyTasks({ boss30: { progress: 1, claimable: true } }),
  "/sp/boss-ticket": { open: null, points: 7 },
  "/update/releases": { hasMore: false, releases: [{ version: PAGE_VERSION, appliedAt: Date.now() - 3_600_000, hourKnown: true }, { version: "8.0", appliedAt: Date.parse("2026-12-01T12:00:00Z"), hourKnown: false }] } satisfies update.ReleaseListPage,
  "/update/notes": { lang: "en", hasMore: false, notes: [{ version: PAGE_VERSION, appliedAt: Date.now() - 3_600_000, appliedWith: null, sections: { new: ["**Player cards**: press a player's picture to see who they are."], changes: ["A turn in Classic Domino is now 20 seconds."], fixes: ["The leaderboard no longer shows a player twice."] } }] } satisfies update.ReleaseNotesPage
});

/** The day of a wheel: spins that wait, or a golden one before them. */
const spins = (wheel: Partial<WheelView>): DailyRewards => ({
  serverDay: "20261223",
  secondsUntilReset: 3_661,
  wheel: { day: "20261223", earned: 3, used: 1, next: "wheel:20261223:2", goldenDays: 4, goldenReady: 0, ...wheel }
});

/** A tree in the middle of its way, with fruit from before and after it grew. */
const TREE: TreeView = { step: 2, playedDays: 23, waiting: [{ day: "20261221", coins: 1_000 }, { day: "20261222", coins: 3_000 }, { day: "20261223", coins: 3_000 }], playedToday: true };

/** The league's line, at a game that is over. */
const endLeagueGame = (page: Page): Promise<void> =>
  page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      const send = (message: object): void => ws.send(JSON.stringify(message));
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { readonly type: string; readonly clientTime?: number };
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type !== "LEAGUE_OPEN") return;
        send({ type: "LEAGUE_TABLE", day: TODAY, serverNow: Date.now(), dayEndsAt: Date.now() + 43_200_000, view: endOf(41) });
        send({ type: "LEAGUE_OVER", day: TODAY, points: 41 });
      });
    }
  );

const signIn = (page: Page) => page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "windows-e2e-token"));
/** A busy development server shows the page a while before its buttons work. */
async function open(button: Locator, window: Locator): Promise<Locator> {
  await expect(async () => {
    if (!(await window.isVisible())) await button.click({ timeout: 1_000 });
    await expect(window).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
  return window;
}
async function escape(page: Page, window: Locator): Promise<void> {
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

/** With nothing to send the button of a chat is quiet, but its word is read. */
async function lookAtSend(page: Page, look: Look, chat: string): Promise<void> {
  const send = page.locator(`${chat} .mpChatSend`);
  await expect(send).toBeDisabled();
  for (const theme of [...EVERY_THEME, ...SCENE_LOOKS]) {
    await wearLook(page, theme);
    for (const { words, contrast } of await readings(page, send, true)) if (contrast < LEAST.normal) look.unread.push(`${chat}, ${theme}, nothing to send: ${contrast.toFixed(2)} "${words}"`);
  }
  await page.evaluate(() => delete document.documentElement.dataset.theme);
}

/** A moment of a room with a tile each has put down, and the player's turn. */
const TURN: RoomMoment = { done: 3, hand: [[6, 1], [3, 2], [5, 4], [0, 0]], trick: [[4, 3], [4, 1], [4, 0]], turn: 0 };

/** A friend at each kind of place, and one who is not online. */
const FRIENDS_AT: Readonly<Record<string, social.Place | null | undefined>> = {
  Aleks77: { kind: "poker", state: "waiting", taken: 2, seats: 4, join: { roomId: "room-1", fee: 0 } },
  Benita: { kind: "fives", state: "waiting", taken: 4, seats: 4, join: null },
  Cids: { kind: "classic", state: "playing" },
  Dace_Domino: { kind: "private" },
  Edvards: { kind: "cup" },
  Long_Name_Of_20_Char: null,
  Fricis: undefined
};
const NO_FRIENDS: FriendLists = { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" };
const personsOf = (...names: readonly string[]): FriendLists["friends"] => names.map((name, nth) => ({ u: keyOf(name), name, avatar: `avatar-0${nth + 1}` }));
const FRIENDS: FriendLists = { ...NO_FRIENDS, friends: personsOf(...Object.keys(FRIENDS_AT)), asked: personsOf("Gatis_G"), asking: personsOf("Another_Long_Name_20"), blocked: personsOf("Hugo", "Ilze_Is_Also_Blocked") };
const FRIENDS_HERE = Object.entries(FRIENDS_AT).flatMap(([name, place]) => (place === undefined ? [] : [{ u: keyOf(name), friend: true, online: true, place } as const]));

/** Three talks with all there is to see: new letters, an own one, short and long ones, a name as long as it may be. */
const LETTERS = (() => {
  const now = Date.now();
  const said = ["Good evening! Shall we play Classic after eight?", "With pleasure. I am at work until eight, and then I have the whole evening: two games, or three if the first one goes as it did yesterday.", "Agreed.", "I have opened a table, come when you can", "👍"];
  const letters = said.map((text, nth): social.Letter => ({ seq: nth + 1, at: now - (said.length - nth) * 50 * 60_000, mine: nth === 1 || nth === 2, text }));
  const row = (name: string, last: social.ThreadRow["last"], unread: number): social.ThreadRow => ({ id: `talk-${name}`, with: { u: keyOf(name), name, avatar: "avatar-04" }, state: "open", last, unread, readSeq: 3 });
  const threads = [row("Aleks77", letters[3]!, 0), row("Long_Name_Of_20_Char", { at: now - 86_400_000, mine: false, text: said[1]! }, 12), row("Benita", { at: now - 9 * 86_400_000, mine: true, text: "See you on Saturday" }, 0)];
  const hello = { seq: 1, at: now - 20 * 60_000, mine: false, text: "Good evening! That was a fine game, the last trick most of all. Shall we play again on Saturday?" };
  const request: social.ThreadRow = { ...row("Fine_Name_Of_Twenty_", hello, 1), state: "asks", readSeq: 0 };
  return {
    list: { threads, requests: [], from: "all" } satisfies Letters,
    talk: { thread: threads[0]!, letters, may: "open" } satisfies Talk,
    request,
    requested: { thread: request, letters: [hello], may: "open" } satisfies Talk,
    met: { met: personsOf("Gatis_G", "Another_Long_Name_20", "Wwwwwwwwwwwwwwwwwwww") }
  };
})();

/** Who came by the player's link: nobody, somebody half-way, and twelve with somebody in every state there is. */
const NOBODY_CAME: InvitedFriends = { invited: [], played: 0, own: null };
const [HALF_WAY, ...OTHERS_CAME] = (
  [
    ["Janis", 3, 1, false, "plays"], ["One_Evening_Of_Five_", 5, 1, false, "plays"], ["Karlis", 0, 0, false, "plays"], ["Liga", 5, 3, true, "plays"], ["Maris", 4, 2, true, "plays"],
    ["Another_Who_Waits_20", 5, 3, true, "waits"], ["Nora", 5, 3, true, "waits"],
    ["Otto", 5, 3, true, "paid"], ["Paula", 5, 3, true, "paid"], ["Quentin", 5, 3, true, "paid"], ["Rita", 5, 3, true, "paid"], ["Sandis", 5, 3, true, "paid"]
  ] as const
).map(([name, games, days, online, state], nth): InvitedFriends["invited"][number] => ({ player: { u: keyOf(name), name, avatar: `avatar-0${(nth % 9) + 1}` }, games, days, online, state })) as [InvitedFriends["invited"][number], ...InvitedFriends["invited"]];
const TWELVE_CAME: InvitedFriends = { invited: [HALF_WAY, ...OTHERS_CAME], played: 7, own: null };
const OWN_MARKS: InvitedFriends["own"] = { games: 5, days: 1, online: false };
const INVITED = {
  one: { ...NOBODY_CAME, invited: [HALF_WAY] },
  twelve: TWELVE_CAME,
  own: { ...NOBODY_CAME, own: OWN_MARKS },
  "own-and-twelve": { ...TWELVE_CAME, own: OWN_MARKS },
  "after-the-last": { ...TWELVE_CAME, played: 27 }
} as const satisfies Record<string, InvitedFriends>;

/** What stands one under the other in the column of the own link, without what lies over its neighbour or out of its window. */
const overlapsIn = (friends: Locator) =>
  friends.locator(".ownLink").evaluate((column) => {
    const room = column.closest(".friendsDialog")!.getBoundingClientRect();
    const parts = [...column.children].map((part) => ({ what: part.className || part.tagName, box: part.getBoundingClientRect() }));
    return parts.flatMap(({ what, box }, nth) => [
      ...(nth > 0 && box.top < parts[nth - 1]!.box.bottom - 0.5 ? [`${what} over ${parts[nth - 1]!.what}`] : []),
      ...(box.bottom > room.bottom || box.right > room.right + 0.5 ? [`${what} out of the window`] : [])
    ]);
  });

type Scene = (page: Page, look: Look) => Promise<void>;

type LedTeam = Extract<MyTeam, { readonly role: "leader" }>;
const WIDEST = { name: "WWWWWWWWW WWWWWWWWWW", tag: "WWWW" };

/** The screen of Teams for the player, as the server answers it. */
async function openTeam(page: Page, look: Look, mine: MyTeam, more: Readonly<Record<string, unknown>> = {}) {
  await signIn(page);
  const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/teams/mine": mine, ...more };
  await serve(page, answers);
  await page.goto("/#teams");
  return { answers, words: teamTexts(look.language as Locale) };
}

/** A team with coins to share, led by the player, and the way to what can be done with a member. */
async function openEndOfTeam(page: Page, look: Look, { closes = null, ...may }: Partial<LedTeam["may"]> & { readonly closes?: LedTeam["closes"] } = {}) {
  const me = { ...person("Marta"), u: MARTA as PublicKey };
  const [ann, ben, cid] = asLeader().members;
  const mate = { ...ben!, player: person("Long_Name_Of_20_Char"), invested: 88_888_888, removal: { share: 88_888_888 } };
  const team = asLeader({ level: 30, crystal: { invested: 1_555_555_555, playedDays: 99, isOpen: true }, bank: 888_888_888, members: [{ ...ann!, player: me, invested: 444_444_444 }, mate, { ...cid!, invested: 0 }], nextLeader: mate.player, applicants: [], closes });
  const mine = { ...team, may: { ...team.may, ...may } };
  const { answers, words } = await openTeam(page, look, mine);
  return {
    ...{ answers, words, me, mate: mate.player, mine, window: page.locator(".tmAsking") },
    toMembers: async (): Promise<void> => (look.phone ? page.getByRole("tab", { name: words("members") }).click() : undefined),
    choose: async (name: string, word: string): Promise<void> => {
      const item = page.getByRole("menuitem", { name: word, exact: true });
      await open(page.getByRole("button", { name: words("memberMore", { name }) }), item);
      await item.click();
    }
  };
}

/** The league's window, looked at with each answer of the server; without one it did not load. */
async function openLeague(page: Page, look: Look) {
  await signIn(page);
  await mockSocial(page);
  const answers: Record<string, unknown> = accountAnswers(look.language);
  await serve(page, answers);
  const window = page.locator(".leagueDialog");
  return async (name: string, me?: unknown, group?: unknown): Promise<void> => {
    Object.assign(answers, { "/league/me": me, "/league/group": group });
    await page.goto("/#league");
    await page.reload();
    await expect(window.locator(me === undefined ? "[role=alert]" : group === NOT_DRAWN ? ".lgNobody" : ".lgRows")).toBeVisible({ timeout: 40_000 });
    // On a phone all of it scrolls: at the end no row is cut by the edge of the screen, where the glass is light.
    if (look.phone) await window.locator(".lgPane").evaluateAll((panes) => panes.forEach((pane) => pane.scrollTo({ top: pane.scrollHeight, behavior: "instant" })));
    await look(name, window, EVERY_THEME);
  };
}

const SCENES: Readonly<Record<string, Scene>> = {
  "a guest's lobby": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    await serve(page, accountAnswers(look.language));
    await page.goto("/");
    const bar = page.locator(".lobbyTopBar");
    const settings = await open(bar.locator(".lobbySettingsButton"), page.locator(".settingsDialog"));
    await look("settings", settings);
    await settings.locator(".settingsBody").evaluate((body) => body.scrollTo(0, body.scrollHeight));
    await look("settings-end", settings);
    await settings.locator(".settingsTabs button").nth(1).click();
    await look("about", settings);
    await escape(page, settings);
    for (const [name, button, window] of [["rules", ".lobbyHelpButton", ".rulesDialog"], ["leaderboard", ".lobbyLeaderboardButton", ".leaderboardDialog"], ["whats-new", ".lobbyNewsButton", ".whatsNewDialog"]] as const) {
      const opened = await open(bar.locator(button), page.locator(window));
      if (name === "leaderboard") await expect(opened).toContainText("Aleks77");
      await look(name, opened);
      await escape(page, opened);
    }
    const login = await open(bar.locator(".lobbyLoginButton"), page.locator(".authDialog"));
    await look("sign-in", login, EVERY_THEME);
    for (const field of await login.locator("input").all()) await field.fill("somebody1");
    await login.locator("button[type=submit]").click();
    await expect(login.locator(".authError")).toBeVisible();
    await look("sign-in-refused", login);
    await login.getByRole("tab").nth(1).click();
    await look("sign-up", login);
    await escape(page, login);
    const befriend = await open(friendsOf(page), page.locator(".authDialog"));
    await expect(befriend).toContainText(friendTexts(look.language as Locale)("reasonFriends"));
    await look("sign-up-for-friends", befriend);
    await escape(page, befriend);
    await page.evaluate(() => window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: "dismissed" }) })));
    await look("install", page.locator(".installBanner"));
  },

  "an account's lobby": async (page, look) => {
    await signIn(page);
    const answers = { ...accountAnswers(look.language), "/daily/rewards": spins({}) };
    await serve(page, answers);
    await page.goto("/");
    const profile = await open(page.locator(".lobbyProfile"), page.locator(".authDialog"));
    for (const [nth, name] of ["profile", "looks", "statistics"].entries()) {
      await profile.getByRole("tab").nth(nth).click();
      await look(name, profile);
    }
    const games = profile.locator(".recentGames");
    await games.evaluate((list) => list.scrollIntoView({ block: "center" }));
    await look("recent-games", profile);
    await games.locator(".reviewButton").first().click();
    const review = page.locator(".reviewDialog");
    await expect(review.locator(".reviewWork")).toHaveCount(0, { timeout: 60_000 });
    await expect(review.locator(".reviewVerdict")).toBeVisible({ timeout: 60_000 });
    await look("review", review);
    await escape(page, review);
    await profile.getByRole("tab").nth(0).click();
    await profile.locator(".authMyCard button").click();
    const card = page.locator(".playerCardDialog");
    await expect(card.locator(".cardStats")).toBeVisible();
    await look("my-card", card);
    await escape(page, card);
    if (await profile.isVisible()) await escape(page, profile);

    const bar = page.locator(".lobbyTopBar");
    const tasks = await open(bar.locator(".lobbyDailyButton"), page.locator(".dailyWindow"));
    // The words of the wheel lie on its painted fields in any window. They are large and bold, and are read at 3 to 1.
    const fields = tasks.locator(".sceneStage .prizeWords");
    // Two pictures of the page are compared: the wheel's own must not come in between them.
    await expect.poll(() => tasks.locator(".sceneStage img").evaluateAll((all) => all.every((one) => (one as HTMLImageElement).complete && (one as HTMLImageElement).naturalWidth > 0))).toBe(true);
    for (const { words, contrast } of await readings(page, fields)) expect.soft(contrast, `the wheel's "${words}"`).toBeGreaterThanOrEqual(3);
    await fields.evaluateAll((all) => all.forEach((words) => (words.dataset.apart = "")));
    await look("wheel", tasks);
    answers["/daily/rewards"] = spins({ goldenDays: 7, goldenReady: 1, next: "wheel:gold:1" });
    await escape(page, tasks);
    await open(bar.locator(".lobbyDailyButton"), tasks);
    await expect(tasks.locator(".sceneStage[data-ring]")).toBeVisible();
    // The ring is a picture of its own: its words lie on its paint in any window.
    await tasks.locator(".sceneStage[data-ring] .prizeWords").evaluateAll((all) => all.forEach((words) => (words.dataset.apart = "")));
    await look("wheel-golden", tasks);
    answers["/daily/rewards"] = { ...spins({ used: 3, next: null }), tree: TREE };
    await escape(page, tasks);
    await open(bar.locator(".lobbyDailyButton"), tasks);
    // The lobby knew of the spin only, so the window is on the wheel when the answer brings the tree.
    await tasks.getByRole("tab", { name: "Tree" }).click();
    await expect(tasks.locator(".treeFruit")).toHaveCount(3);
    await look("tree", tasks);
    await tasks.locator(".treeWay > button").click();
    await look("tree-ask", tasks);
    await tasks.getByRole("tab").first().click();
    await look("tasks", tasks);
    await tasks.locator(".dailyInfoButton").first().click();
    await look("tasks-help", tasks.locator(".dailyTooltip").first());
    await escape(page, tasks);
    const store = await open(bar.locator(".lobbyStoreButton"), page.locator(".storeDialog"));
    await look("vault", store);
    await store.getByRole("tab").nth(1).click();
    await expect(store.locator(".shopCard").first()).toBeVisible();
    await look("store", store);
    await store.locator(".shopCard").nth(1).click();
    await expect(store.locator(".shopPanel")).toBeVisible();
    await look("store-item", store);
    await escape(page, store);
    await page.goto("/#boss-arena");
    const ticket = page.locator(".modalBackdrop .glass");
    await open(page.locator('[data-tier="silver"] button'), ticket);
    await look("boss-ticket", ticket);
  },

  "the puzzles of the day": async (page, look) => {
    await signIn(page);
    const known = [PUZZLES.follow, PUZZLES.two, PUZZLES.twice];
    const answers = accountAnswers(look.language);
    const dayAfter = (choices: readonly number[]) => ({ day: "20261223", serverNow: 0, endsAt: 3_661_000, puzzles: known.map((one, nth) => (choices[nth] === undefined ? one.question : answered(one, choices[nth], { answered: 7, right: 4 }))), totals: { answered: 177 + choices.length, right: 131, bestRun: 4 } });
    const dayIs = (...choices: readonly number[]): void => void Object.assign(answers, { "/daily/puzzles": dayAfter(choices), "/daily/rewards": { ...spins({ used: 3, next: null }), tree: { ...TREE, waiting: [] } } });
    dayIs();
    await serve(page, answers);
    const window = page.locator(".dailyWindow");
    const come = async (): Promise<void> => {
      await page.goto("/");
      await open(page.locator(".lobbyDailyButton"), window);
      await window.locator("#daily-tab-puzzles").click({ timeout: 40_000 });
      // The names, bids and points lie on the painted stage in any window.
      await window.locator(".pzStage").evaluate((stage) => (stage.dataset.apart = ""));
    };
    await come();
    await look("puzzle", window, EVERY_THEME);
    const rules = await open(window.getByRole("button", { name: analystTexts(look.language as Locale)("rules"), exact: true }), page.locator(".rulesDialog"));
    await look("puzzle-rules", rules);
    await escape(page, rules);
    await window.locator(".pzBody[aria-disabled=false]").first().click();
    await expect(window.getByRole("alert")).toBeVisible();
    await look("puzzle-not-saved", window);
    answers["/daily/puzzles/answer"] = { day: dayAfter([0]), coins: 0, balance: 9_000_000 };
    await window.locator(".pzBody[aria-disabled=false]").first().click();
    await expect(window.locator(".pzReason")).toBeVisible();
    await look("puzzle-answered", window, EVERY_THEME);
    dayIs(2, 1, 1);
    await page.reload();
    await come();
    await expect(window.locator(".sideResult[data-prize]")).toBeVisible();
    await look("puzzles-done", window);
    answers["/daily/puzzles/practice"] = PUZZLES.seven.question;
    await window.locator(".pzPractice button").click();
    await window.locator(".pzStage").evaluate((stage) => (stage.dataset.apart = ""));
    await expect(window.locator(".pzBody[aria-disabled=false]").first()).toBeVisible();
    await look("puzzle-practice", window, EVERY_THEME);
  },

  "the window Friends": async (page, look) => {
    await signIn(page);
    await mockSocial(page, { online: FRIENDS_HERE });
    const cardOf = (username: string) => ({ [`/profile/${keyOf(username)}`]: { username, avatar: "avatar-02", loadout: {}, trophies: [], stats: { wins: 17, winRate: 0.41, games: 41, classicWins: 3 } } });
    const lists = { ...accountAnswers(look.language), ...cardOf("Benita"), ...cardOf("Another_Long_Name_20"), "/friends": FRIENDS, "/friends/invited": NOBODY_CAME };
    await serve(page, lists);
    await page.goto("/");
    const words = friendTexts(look.language as Locale);
    const friends = await open(friendsOf(page), page.locator(".friendsDialog"));
    await expect(friends.locator(".personRow")).toHaveCount(FRIENDS.friends.length + 2);
    await expect(friends.locator(".personRow").last()).toContainText(words("offline"));
    await look("friends", friends, EVERY_THEME);
    const more = (name: string) => page.getByRole("button", { name: words("more", { name }), exact: true });
    const menu = page.getByRole("menu");
    const card = page.locator(".playerCardDialog");
    const cardFrom = async (name: string) => {
      await friends.locator(".personRow", { hasText: name }).locator(".openPlayer").click();
      await expect(card.locator(".cardActions button").first()).toBeVisible();
    };
    await cardFrom("Another_Long_Name_20");
    await look("card-asks", card, EVERY_THEME);
    await escape(page, card);
    // On a phone what is asked about first is on the friend's card alone.
    if (look.phone) {
      await expect(more("Benita")).toHaveCount(0);
      await cardFrom("Benita");
      await look("card-friend", card);
    }
    await more("Benita").click();
    await look("friends-more", menu);
    await menu.getByRole("menuitem", { name: words("block") }).click();
    const question = page.locator(".askFirst");
    await look("friends-block", question);
    await escape(page, question);
    if (look.phone) await escape(page, card);
    await more(words("titleFirst")).click();
    await menu.getByRole("menuitem").click();
    const blocked = page.locator(".blockedDialog");
    await look("friends-blocked", blocked);
    await escape(page, blocked);
    await friends.getByRole("button", { name: words("rulesFirst") }).click();
    const rules = page.locator(".rulesDialog");
    await look("friends-rules", rules);
    await escape(page, rules);
    if (look.phone) {
      await friends.getByRole("button", { name: words("share"), exact: true }).click();
      await look("friends-share", page.locator(".shareDialog"));
    }
    lists["/friends"] = NO_FRIENDS;
    await page.reload();
    await open(friendsOf(page), friends);
    await expect(friends.locator('.decor[data-place="noFriends"] .decorPicture')).toHaveAttribute("data-ready", /.*/u);
    await look("friends-nobody", friends);
  },

  "the tab Letters": async (page, look) => {
    await signIn(page);
    await mockSocial(page, { online: FRIENDS_HERE, unread: { letters: 12, requests: 0, team: 0, teamRequests: 0, friends: 1 } });
    const t = letterTexts(look.language as Locale);
    const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/switches": { off: [] }, "/friends": FRIENDS, "/friends/invited": NOBODY_CAME, "/letters": LETTERS.list, "/letters/met": LETTERS.met, [`/letters/with/${keyOf("Aleks77")}`]: LETTERS.talk, "/letters/translate": { translatedText: "Good evening! Shall we play Classic after eight?" } };
    await serve(page, answers);
    await page.goto("/");
    const friends = await open(friendsOf(page), page.locator(".friendsDialog"));
    await expect(friends.locator(".writeSign").first()).toBeVisible();
    await look("friends-letters-friends", friends);
    await friends.getByRole("tab").last().click();
    await expect(friends.locator(".ltMet li")).toHaveCount(3);
    if (look.phone) {
      await look("friends-letters", friends, EVERY_THEME);
      await friends.locator(".ltThread").first().click();
    }
    await expect(friends.locator(".ltTalk [data-seq]")).toHaveCount(5);
    await friends.locator(".mpChatTranslateButton").first().click();
    await expect(friends.locator(".mpChatTranslation")).toBeVisible();
    await look("friends-letters-talk", friends, EVERY_THEME);
    await friends.locator(".friendsHead").getByRole("button", { name: friendTexts(look.language as Locale)("rulesFirst") }).click();
    const rules = page.locator(".rulesDialog");
    await expect(rules).toContainText(t("rulesTranslate"));
    await look("friends-rules-letters", rules);
    await escape(page, rules);
    Object.assign(answers, { "/letters": { ...LETTERS.list, threads: [] }, "/letters/met": { met: [] } });
    await page.reload();
    await open(friendsOf(page), friends);
    await friends.getByRole("tab").last().click();
    await expect(friends.locator('.decor[data-place="noWords"] .decorPicture')).toHaveAttribute("data-ready", /.*/u);
    await look("friends-letters-nobody", friends);
  },

  "a letter from a player's card": async (page, look) => {
    await signIn(page);
    await mockSocial(page, { online: FRIENDS_HERE });
    const words = letterTexts(look.language as Locale);
    const cardOf = (username: string) => ({ [`/profile/${keyOf(username)}`]: { username, avatar: "avatar-02", loadout: {}, trophies: [], stats: { wins: 17, winRate: 0.41, games: 41, classicWins: 3 } } });
    const { request, requested, talk } = LETTERS;
    const asks = { ...request.with, name: "Another_Long_Name_20", u: keyOf("Another_Long_Name_20") };
    const answers: Record<string, unknown> = {
      ...accountAnswers(look.language), ...cardOf("Aleks77"), ...cardOf("Benita"), ...cardOf(asks.name), "/switches": { off: [] }, "/friends": FRIENDS, "/friends/invited": NOBODY_CAME, "/letters": LETTERS.list, "/letters/met": LETTERS.met,
      [`/letters/with/${keyOf("Aleks77")}`]: talk, [`/letters/with/${keyOf("Benita")}`]: { ...talk, thread: { ...talk.thread, state: "waits" }, may: "waits" }, [`/letters/with/${asks.u}`]: { ...requested, thread: { ...request, with: asks } }
    };
    await serve(page, answers);
    await page.goto("/");
    const friends = await open(friendsOf(page), page.locator(".friendsDialog"));
    const card = page.locator(".playerCardDialog");
    const cardFrom = async (name: string) => {
      await friends.locator(".personRow", { hasText: name }).locator(".openPlayer").click();
      await expect(card.locator(".cardActions button").first()).toBeVisible();
    };
    const message = card.getByRole("button", { name: words("message"), exact: true });
    await cardFrom("Aleks77");
    await message.click();
    await card.locator(".cardLetter input").fill("Good evening");
    await look("card-letter", card, EVERY_THEME);
    await escape(page, card);
    await cardFrom("Benita");
    await message.click();
    await expect(card.locator(".ltFoot")).toContainText("Benita");
    await look("card-letter-waits", card);
    await escape(page, card);
    await cardFrom(asks.name);
    await expect(card.locator(".ltAnswer")).toBeVisible();
    await look("card-letter-request", card);
  },

  "a stranger's letter, and a report": async (page, look) => {
    await signIn(page);
    await mockSocial(page, { online: FRIENDS_HERE, unread: { letters: 12, requests: 1, team: 0, teamRequests: 0, friends: 0 } });
    const t = letterTexts(look.language as Locale);
    const { request, requested, talk } = LETTERS;
    const answers: Record<string, unknown> = {
      ...accountAnswers(look.language), "/switches": { off: [] }, "/friends": FRIENDS, "/friends/invited": NOBODY_CAME, "/letters": { ...LETTERS.list, requests: [request] }, "/letters/met": LETTERS.met,
      [`/letters/with/${keyOf("Aleks77")}`]: { ...talk, thread: { ...talk.thread, state: "waits" }, may: "waits" }, [`/letters/with/${request.with.u}`]: requested, "/letters/report": { answer: "reported" }
    };
    await serve(page, answers);
    await page.goto("/");
    const friends = await open(friendsOf(page), page.locator(".friendsDialog"));
    await friends.getByRole("tab").last().click();
    const asks = friends.locator(".ltThread").first();
    await expect(friends.getByRole("radiogroup")).toBeVisible();
    if (look.phone) {
      await look("friends-letters-asked", friends);
      await friends.locator(".ltThread").nth(1).click();
    }
    await expect(friends.locator(".ltTalk .ltFoot")).toContainText("Aleks77");
    await look("friends-letters-waits", friends);
    if (look.phone) await friends.locator(".ltBack").click();
    await asks.click();
    await expect(friends.locator(".ltAnswer")).toBeVisible();
    await look("friends-letters-request", friends, EVERY_THEME);
    await friends.getByRole("button", { name: t("more", { name: request.with.name }) }).click();
    await look("friends-more", friends.locator(".moreMenuItems"));
    await friends.getByRole("menuitem", { name: t("report") }).click();
    const report = page.locator(".ltReport");
    await report.getByRole("textbox").fill("Rude words");
    await look("letters-report", report);
    await report.getByRole("button", { name: t("report") }).click();
    await expect(report.getByRole("status")).toBeVisible();
    await look("letters-reported", report);
  },

  "the windows over a team": async (page, look) => {
    const code = "Z2Z2Z2";
    const { answers, words } = await openTeam(page, look, asLeader(WIDEST), { [`/teams/by-invite/${code}`]: { team: toJoin("Foxes", WIDEST) } });
    if (look.phone) await page.getByRole("tab", { name: words("members") }).click();
    const invite = await open(page.locator(".tmFree button").first(), page.locator(".teamInvite"));
    await look("team-invite", invite, EVERY_THEME);
    await escape(page, invite);

    answers["/teams/mine"] = asMember();
    await page.goto(`/#team=${code}`);
    await page.reload();
    await look("team-other", page.locator(".otherTeam"));

    // Founded with a name as wide as one may be, by who has just enough.
    answers["/teams/mine"] = outside();
    answers["/teams/free"] = { name: "free", tag: "free" };
    answers["/auth/me"] = { ...(answers["/auth/me"] as object), balance: 10_000_000 };
    await page.goto("/#teams");
    await page.reload();
    await open(page.locator(".tmFounding > .uiButton"), page.locator(".tmNames"));
    for (const field of ["name", "tag"] as const) await page.getByRole("textbox", { name: words(field), exact: true }).fill(WIDEST[field]);
    await expect(page.locator(".tmNew .tmMain")).toHaveAttribute("aria-disabled", "false");
    const founding = await open(page.locator(".tmNew .tmMain"), page.locator(".tmAmount"));
    await expect(founding.locator("canvas[data-ready]")).toHaveCount(1);
    await look("team-create", founding, EVERY_THEME);
  },

  "the windows of a team's bank": async (page, look) => {
    // As rich as one can be, and all the coins of a full purse for it.
    const { answers, words } = await openTeam(page, look, asLeader({ ...WIDEST, bank: 888_888_888_888 }), { "/teams/history": BOOK_OF_THE_BANK });
    if (look.phone) await page.getByRole("tab", { name: words("bank") }).click();
    const [toDeposit, deposit] = [page.getByRole("button", { name: words("deposit"), exact: true }), page.locator(".tmAmount")];
    await open(toDeposit, deposit);
    await deposit.getByRole("button", { name: words("all"), exact: true }).click();
    await look("team-deposit", deposit, EVERY_THEME);
    await deposit.getByRole("textbox").fill("999999999");
    await look("team-deposit-too-much", deposit);
    await escape(page, deposit);
    const history = await open(page.getByRole("button", { name: words("history"), exact: true }), page.locator(".tmHistory"));
    await expect(history.getByRole("listitem")).toHaveCount(BOOK_OF_THE_BANK.rows.length);
    await look("team-history", history, EVERY_THEME);
    await escape(page, history);
    answers["/teams/mine"] = asMember({ depositNeeds: { days: { done: 5, needed: 5 }, games: { done: 12, needed: 20 } } });
    answers["/teams/history"] = { rows: [], next: null };
    await page.reload();
    if (look.phone) await page.getByRole("tab", { name: words("bank") }).click();
    await look("team-deposit-not-yet", await open(toDeposit, deposit), EVERY_THEME);
    await escape(page, deposit);
    await open(page.getByRole("button", { name: words("history"), exact: true }), history);
    await expect(history).toContainText(words("historyEmpty"));
    await look("team-history-empty", history);
    await escape(page, history);
  },

  "the window to invest in a team's crystal": async (page, look) => {
    // Days are missing, and the next level pays more: all that is ever said of it at once.
    const { answers, words } = await openTeam(page, look, grown(9, 23_900_000, { ...WIDEST, playedDays: 88 }));
    const invest = page.locator(".tmAmount");
    const openInvest = async (): Promise<Locator> => {
      if (look.phone) await page.getByRole("tab", { name: words("tabCrystal") }).click();
      return open(page.getByRole("button", { name: words("invest"), exact: true }), invest);
    };
    await openInvest();
    await expect(invest.locator("img")).toHaveJSProperty("complete", true);
    await invest.getByRole("button", { name: words("all"), exact: true }).click();
    await look("team-invest", invest, EVERY_THEME);
    // It lacks less than the player has.
    answers["/teams/mine"] = grown(29, 80_000_000, { closes: { at: Date.now() + 5.5 * 24 * 3_600_000, by: person("Ann") } });
    await page.reload();
    await openInvest();
    await invest.getByRole("textbox").fill("9000000");
    await expect(invest.locator(".uiFieldError")).toBeVisible();
    await look("team-invest-too-much", invest);
    answers["/teams/mine"] = grown(20, 0, { depositNeeds: { days: { done: 5, needed: 5 }, games: { done: 12, needed: 20 } } });
    await page.reload();
    await look("team-invest-not-yet", await openInvest());
  },

  "the windows for coins out of a team's bank": async (page, look) => {
    await signIn(page);
    const words = teamTexts(look.language as Locale);
    const [me, asks] = [{ ...person("Marta"), u: MARTA as PublicKey }, person("Long_Name_Of_20_Char")];
    const [ann, ben, cid] = asLeader().members;
    const reason = "A room with an entry of a million at nine, and after it the cup, for which I have not enough coins of my own any more";
    const answers: Record<string, unknown> = {
      ...accountAnswers(look.language),
      "/teams/mine": asLeader({ bank: 888_888_888_888, members: [{ ...ann!, player: me }, { ...ben!, player: asks }, cid!], applicants: [], requests: [{ ...wants("Ben", 1_888_888_888), player: asks, reason }] })
    };
    await serve(page, answers);
    await page.goto("/#teams");
    if (look.phone) await page.getByRole("tab", { name: words("bank") }).click();
    const [payout, row] = [page.locator(".tmAmount"), page.locator(".tmRequests li")];
    const all = payout.getByRole("button", { name: words("all"), exact: true });
    await open(row.locator(".openPlayer"), payout);
    await look("team-give-less", payout, EVERY_THEME);
    await payout.getByRole("textbox").fill("1999999999");
    await look("team-give-more", payout);
    await escape(page, payout);
    const no = await open(row.locator('[data-is="no"]'), page.locator(".tmDecline"));
    await no.getByRole("textbox").fill("After the cup");
    await look("team-decline", no, EVERY_THEME);
    await escape(page, no);
    await open(page.getByRole("button", { name: words("take"), exact: true }), payout);
    await all.click();
    await look("team-take", payout);
    await escape(page, payout);
    if (look.phone) await page.getByRole("tab", { name: words("members") }).click();
    const give = page.getByRole("menuitem", { name: words("giveCoins") });
    await open(page.getByRole("button", { name: words("memberMore", { name: asks.name }) }), give);
    await give.click();
    await all.click();
    await look("team-give", payout, EVERY_THEME);
    await payout.getByRole("button", { name: words("toEach") }).click();
    await look("team-give-each", payout);
    await escape(page, payout);

    answers["/teams/mine"] = asMember();
    await page.reload();
    if (look.phone) await page.getByRole("tab", { name: words("bank") }).click();
    await open(page.getByRole("button", { name: words("request"), exact: true }), payout);
    await payout.getByRole("textbox").last().fill(reason);
    await look("team-request", payout);
    await payout.getByRole("textbox").first().fill("999999999");
    await look("team-request-too-much", payout);
  },

  "the windows about leaving a team, disbanding it and removing a member": async (page, look) => {
    const { words, me, mate, window, toMembers, choose } = await openEndOfTeam(page, look);
    await toMembers();
    await choose(me.name, words("leaveTeam"));
    await look("team-leave-ways", window, EVERY_THEME);
    await window.getByRole("button", { name: words("disbandWay") }).click();
    await look("team-disband", window, EVERY_THEME);
    await escape(page, window);
    await choose(me.name, words("leaveTeam"));
    await window.getByRole("button", { name: words("leaveWay") }).click();
    await look("team-leave", window);
    await escape(page, window);
    await choose(mate.name, words("remove"));
    await window.getByRole("textbox").fill("Two weeks away");
    await look("team-remove", window, EVERY_THEME);
  },

  "the windows over a team that closes": async (page, look) => {
    const closes = { at: Date.now() + 3 * 86_400_000, by: { ...person("Marta"), u: MARTA as PublicKey } };
    const { answers, words, me, mate, mine, window, toMembers, choose } = await openEndOfTeam(page, look, { closes, disband: false, takeBack: true });
    await look("team-take-back", await open(page.locator(".tmEnds button"), window));
    await escape(page, window);
    await toMembers();
    await choose(mate.name, words("makeLeader"));
    await look("team-hand-over", window, EVERY_THEME);
    await escape(page, window);
    await choose(me.name, words("leaveTeam"));
    await look("team-leave-share", window, EVERY_THEME);
    await escape(page, window);

    answers["/teams/mine"] = { ...mine, closes: { ...closes, by: mate }, may: { ...mine.may, disband: false, takeBack: false, save: true } };
    await page.reload();
    await look("team-save", await open(page.locator(".tmEnds button"), window), EVERY_THEME);
  },

  "the weekly league": async (page, look) => {
    const show = await openLeague(page, look);
    await show("league", myLeague({ points: 912, bestWeek: 1_012 }), groupOf(23));
    await show("league-day-over", myLeague({ points: 482, days: daysOf([118, null, 96], todayCounted(137)) }), groupOf(23, { isOver: true }));
  },

  "the weekly league with nobody to play with": async (page, look) => {
    const show = await openLeague(page, look);
    await show("league-alone", newcomer({ standing: { place: 1, people: 1 } }), groupOf(1));
    await show("league-not-begun", myLeague({ standing: null, points: 0, days: daysOf([]) }), NOT_DRAWN);
    await show("league-not-loaded");
  },

  "the Analyst's ranking": async (page, look) => {
    await signIn(page);
    // So few rows that none is cut by the foot of the list.
    const top = rowsOf(4);
    const own = { status: "listed", row: { ...top[3]!, publicKey: MARTA as PublicKey } } as const;
    const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/review/week": analystThisWeek({ top, winners: top.slice(0, 3), me: { status: "listed", row: { ...own.row, place: 1_140 } } }) };
    await serve(page, answers);
    await page.goto("/");
    const words = analystTexts(look.language as Locale);
    const window = await open(page.locator(".lobbyLeaderboardButton"), page.locator(".leaderboardDialog"));
    await window.getByRole("tab", { name: words("tabAnalyst") }).click();
    await expect(window.getByRole("list", { name: words("lastWeek") })).toBeVisible();
    await look("analyst", window, EVERY_THEME);
    answers["/review/week"] = analystLastWeek({ top: [...top.slice(0, 3), own.row], me: own });
    await window.getByRole("button", { name: words("lastWeek") }).click();
    await expect(window.locator("[aria-current]")).toBeVisible();
    await look("analyst-last-week", window, EVERY_THEME);
    answers["/review/week"] = analystThisWeek({ top: [], isPaused: true, me: { status: "short", rounds: 12 } });
    await window.getByRole("button", { name: words("thisWeek") }).click();
    await expect(window).toContainText(words("paused"));
    await look("analyst-nobody", window);
    await look("analyst-rules", await open(window.getByRole("button", { name: words("rules"), exact: true }), page.locator(".rulesDialog")));
  },

  "the table of the teams": async (page, look) => {
    await signIn(page);
    // So few rows that none is cut by the foot of the list.
    const teams = teamsOf(4).map((team, nth) => (nth === 1 ? { ...team, ...WIDEST } : team));
    const own = { ...teamsOf(5)[4]!, ...WIDEST, place: 1_140 };
    const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/teams/table": tableOf(teams, own) };
    await serve(page, answers);
    const words = teamTexts(look.language as Locale);
    const openTable = async (): Promise<Locator> => {
      await page.goto("/");
      const window = await open(page.locator(".lobbyLeaderboardButton"), page.locator(".leaderboardDialog"));
      await window.getByRole("tab", { name: TEAMS_NAME }).click();
      await expect(window.locator(".teamStandings")).toBeVisible();
      return window;
    };
    const below = await openTable();
    // No crest comes here: the sign of Teams stands for each, with a laurel and without.
    for (const row of await below.locator("[data-team]").all()) expect((await row.locator(".reliefIcon").boundingBox())?.height).toBeGreaterThan(30);
    await look("teams-table", below, EVERY_THEME);
    answers["/teams/table"] = tableOf(teams, { ...teams[1]!, place: 2 });
    const window = await openTable();
    await expect(window.locator("[aria-current]")).toBeVisible();
    await look("teams-table-own", window, EVERY_THEME);
    await look("teams-table-rules", await open(window.getByRole("button", { name: words("rating"), exact: true }), page.locator(".rulesDialog")));
    answers["/teams/table"] = tableOf([]);
    await look("teams-table-nobody", await openTable());
  },

  "how a day and a week of the league ended": async (page, look) => {
    await signIn(page);
    await mockSocial(page);
    const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/league/me": myLeague({ points: 464, days: daysOf([118, 131, 96], todayCounted(119)) }), "/league/group": groupOf(6, { isOver: true }) };
    await serve(page, answers);
    await page.goto("/");
    // A page that was at the table, and finds its game over.
    await page.evaluate((endsAt) => sessionStorage.setItem("domino-poker-screen", `league-table ${endsAt}`), Date.now() + 43_200_000);
    await endLeagueGame(page);
    await page.reload();
    await expect(page.locator(".lgNear .lgCut")).toBeVisible({ timeout: 40_000 });
    await look("day-result", page.locator(".leagueEnd"), EVERY_THEME);

    const result = { week: "20261221", level: 7, newLevel: 8, outcome: "up", place: 1, people: 25, hasWon: true, points: 1_203, isBest: true, prize: { done: 5, days: 5, earned: 35_000, whole: 35_000 }, topWeeks: 0, rating: { now: 1_012, change: 12 } } as const;
    answers["/parcels"] = { parcels: [{ ref: "p", kind: "egg", coins: 35_000, item: null, why: { of: "leagueWeek", week: result.week, level: 7, days: 7 } }] };
    await page.evaluate(() => sessionStorage.clear());
    const week = page.locator(".weekEnd");
    for (const [name, me] of [
      ["up", myLeague({ level: 8, closed: { week: result.week, result, away: null } })],
      ["down", myLeague({ level: 6, closed: { week: result.week, result: { ...result, newLevel: 6, outcome: "down", place: 21, hasWon: false, isBest: false }, away: null } })]
    ] as const) {
      answers["/league/me"] = me;
      await page.goto("about:blank");
      await page.goto("/#league");
      await expect(week.locator(".wePrize small")).toBeVisible({ timeout: 40_000 });
      await look(`league-week-${name}`, week, EVERY_THEME);
    }
  },

  "the rules of the league": async (page, look) => {
    await signIn(page);
    await mockSocial(page);
    await serve(page, { ...accountAnswers(look.language), "/league/me": myLeague(), "/league/group": groupOf(23) });
    await page.goto("/#league");
    const rules = await open(page.getByRole("button", { name: leagueTexts(look.language as Locale)("rules"), exact: true }), page.locator(".rulesDialog"));
    await look("league-rules", rules, EVERY_THEME);
    await rules.locator(".rulesContent").evaluate((all) => all.scrollTo(0, all.scrollHeight));
    await expect(rules.getByRole("paragraph").last()).toBeInViewport({ ratio: 0.99 });
    await look("league-rules-end", rules, EVERY_THEME);
  },

  "a friend who calls": async (page, look) => {
    await signIn(page);
    const social = await mockSocial(page, { online: FRIENDS_HERE });
    const caller = personsOf("Long_Name_Of_20_Char");
    // So few that none lies under the fade at the foot of the list.
    await serve(page, { ...accountAnswers(look.language), "/friends": { ...NO_FRIENDS, friends: caller }, "/friends/invited": INVITED["own-and-twelve"] });
    await page.goto("/");
    await expect(friendsOf(page).locator(".friendsOnline")).toBeVisible({ timeout: 40_000 });
    social.tell({ type: "SOCIAL_CALL", player: caller[0]!, code: "ABCD2345", over: false });
    // Without the other themes: it is there for half a minute.
    await look("call", page.locator('.callNotice[data-state="open"]'));
    const friends = await open(friendsOf(page), page.locator(".friendsDialog"));
    await expect(friends.locator(".callRow")).toBeInViewport({ ratio: 1 });
    await look("friends-called", friends, EVERY_THEME);
  },

  "the rules of Teams": async (page, look) => {
    await signIn(page);
    await serve(page, { ...accountAnswers(look.language), "/teams/mine": asMember() });
    await page.goto("/#teams");
    const rules = await open(page.getByRole("button", { name: teamTexts(look.language as Locale)("rules"), exact: true }), page.locator(".rulesDialog"));
    await look("team-rules", rules, EVERY_THEME);
    await rules.getByRole("table").evaluate((table) => table.scrollIntoView({ block: "center" }));
    await look("team-rules-levels", rules, EVERY_THEME);
    await rules.locator(".tmOpens").evaluate((bonuses) => bonuses.scrollIntoView({ block: "start" }));
    await look("team-rules-bonuses", rules);
    await rules.locator(".rulesContent").evaluate((all) => all.scrollTo(0, all.scrollHeight));
    await expect(rules.getByRole("listitem").last()).toBeInViewport({ ratio: 0.99 });
    await look("team-rules-end", rules, EVERY_THEME);
  },

  "whom the player has invited": async (page, look) => {
    await signIn(page);
    await mockSocial(page, { online: FRIENDS_HERE });
    // So few that none of them lies under the fade at the foot of the list, where nothing is to be read.
    const answers: Record<string, unknown> = { ...accountAnswers(look.language), "/friends": { ...NO_FRIENDS, friends: personsOf("Aleks77", "Cids", "Fricis") } };
    await serve(page, answers);
    const words = friendTexts(look.language as Locale);
    const friends = page.locator(".friendsDialog");
    for (const [name, invited] of Object.entries(INVITED)) {
      answers["/friends/invited"] = invited;
      await page.goto("/");
      await open(friendsOf(page), friends);
      await expect(friends.locator(".hostNext")).toContainText(invited.played > 25 ? words("rewardCame", { count: invited.played }) : words("untilReward", { have: invited.played, need: invited.played === 0 ? 3 : 10 }));
      await expect(friends.locator(".invitedRows > li")).toHaveCount(look.phone ? invited.invited.filter(({ state }) => state !== "paid").length : invited.invited.length);
      await expect(friends.locator(".ownMarks")).toHaveCount(invited.own === null ? 0 : 1);
      expect(await overlapsIn(friends), name).toEqual([]);
      await look(`friends-invited-${name}`, friends, name === "own-and-twelve" ? EVERY_THEME : undefined);
    }
  },

  "a guest who comes by a friend's link": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    const words = friendTexts(look.language as Locale);
    const [joao] = personsOf("Long_Name_Of_20_Char");
    await serve(page, { "/switches": { off: [] }, "/friends/invite/K7QM2X": { player: joao }, "/friends/invite/ABCDEF": { player: null } });
    await page.goto("/#friend=K7QM2X");
    const register = await open(friendsOf(page), page.locator(".authDialog"));
    await expect(register).toContainText(words("reasonFriendLink", { name: joao!.name }));
    await expect(register.locator(".linkReason")).toContainText(words("welcomeCoins", { coins: "" }).trim().split(" ")[0]!);
    await look("sign-up-by-link", register, EVERY_THEME);
    await page.goto("/robots.txt");
    await page.goto("/#friend=ABCDEF");
    const gone = page.locator(".linkDialog");
    await expect(gone).toContainText(words("linkGone"), { timeout: 40_000 });
    await look("link-gone", gone);
  },

  "a friend's link, with an account": async (page, look) => {
    await signIn(page);
    const words = friendTexts(look.language as Locale);
    const [joao] = personsOf("Long_Name_Of_20_Char");
    const server: Record<string, unknown> = { ...accountAnswers(look.language), "/switches": { off: [] }, "/friends": NO_FRIENDS, "/friends/invite/K7QM2X": { player: joao }, "/friends/invite/ABCDEF": { player: { u: MARTA, name: "Marta", avatar: "avatar-02" } } };
    await serve(page, server);
    const window = page.locator(".linkDialog");
    const press = async (code: string, said: string): Promise<void> => {
      await page.goto("/robots.txt");
      await page.goto(`/#friend=${code}`);
      await expect(window).toContainText(said, { timeout: 40_000 });
    };
    const yes = window.getByRole("button", { name: words("add"), exact: true });
    await press("K7QM2X", words("addAsk", { name: joao!.name }));
    await look("link-question", window, EVERY_THEME);
    await yes.click();
    await expect(window).toContainText(words("failed"));
    await look("link-question-failed", window);
    server["/friends/ask"] = { answer: "asked" };
    await yes.click();
    await expect(window).toContainText(words("wasAsked", { name: joao!.name }));
    await look("link-asked", window);
    server["/friends/claim"] = { player: joao, friends: true };
    await press("K7QM2X", words("addAsk", { name: joao!.name }));
    await yes.click();
    await expect(window).toContainText(words("nowFriends", { name: joao!.name }));
    await look("link-friends-now", window, EVERY_THEME);
    await press("ABCDEF", words("linkOwn"));
    await look("link-own", window);
  },

  "the multiplayer lobby": async (page, look) => {
    const world = await mockUpdate(page, { place: "lobby", signedIn: true, language: look.language });
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await page.goto("/");
    const window = page.locator(".modalBackdrop .glass");
    const actions = page.locator(".mpLobbyActionRow, .mplActions").locator("button");
    await expect(page.locator(".mpConn-connected")).toBeVisible({ timeout: 60_000 });
    for (const [nth, name] of ["create-room", "join-by-code"].entries()) {
      await open(actions.nth(nth), window);
      await look(name, window, name === "join-by-code" ? EVERY_THEME : undefined);
      await escape(page, window);
    }
    await open(page.locator(".mpHelpButton"), window);
    await look("room-rules", window);
    await escape(page, window);
    world.tell({ type: "CHAT_HISTORY", messages: ["Hello! Who is in for a quick game?", "Me, give me a minute."].map((text, nth) => ({ id: `m${nth}`, scope: "lobby", authorDisplayId: people[nth], text, createdAt: Date.now() })) });
    if (look.phone) {
      await look("chat-button", page.locator(".mplChatFab"));
      await page.locator(".mplChatFab").click();
      await expect(page.locator(".mplChatMessage")).toHaveCount(2);
      await look("lobby-chat", page.locator(".mplChatOverlay"));
      await page.locator(".mpEmojiToggle").click();
      await look("lobby-chat-emoji", page.locator(".mpEmojiPanel"));
    } else {
      await page.locator(".mpEmojiToggle").click();
      await look("emoji", page.locator(".mpEmojiPanel"));
    }
  },

  "a multiplayer table": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    const table = await openRoomTable(page, TURN, [], { [`/profile/${keyOf("aleks")}`]: { username: "Aleks77", avatar: "avatar-03", loadout: {}, trophies: [], stats: { wins: 17, winRate: 0.41, games: 41, classicWins: 3 } } }, [{}, { isAI: true }, { publicKey: keyOf("aleks") }, {}]);
    const window = page.locator(".modalBackdrop .glass");
    if (!look.phone) {
      await page.locator(".soundButton").click();
      await look("sound", page.locator(".soundPanel"));
      await page.locator(".soundButton").click();
    }
    const seats = page.locator(".openPlayer");
    await seats.nth(0).click();
    await look("player-window", window);
    await escape(page, window);
    await seats.nth(1).click();
    await look("player-window-2", window);
    await escape(page, window);
    await page.locator(".exitButton, .mpmLeaveButton").click();
    await look("leave", window, EVERY_THEME);
    await escape(page, window);
    table.show({ done: 0, hand: TURN.hand, trick: [], first: 0, turn: 0 });
    await page.locator('[aria-label="Play 5-4"], .humanTileButton.valid, .mpmHandTile.valid').nth(2).click();
    await look("number", page.locator(".numberDialog"));
    await escape(page, window);
    const last: RoomMoment = { done: 3, hand: [], trick: [[6, 5], [6, 4], [6, 3], [6, 2]], taker: 3 };
    table.show(last);
    table.show({ ...last, done: 7, trick: [], ended: true });
    await look("room-result", page.locator(".summaryDialog"));
  },

  "what is sent at a table": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    await openDomino(page);
    await page.locator(".reactionButton").click();
    await look("reactions", page.locator(".reactionMenu"));
    await page.locator(".reactionButton").click();
    await page.locator('.openPlayer[aria-label*="Cids"]').filter({ visible: true }).first().click();
    await page.locator(".giftOpen").click();
    const gifts = page.locator(".giftDialog");
    await gifts.locator('[data-gift="gift.rose"]').click();
    await look("gifts", gifts, EVERY_THEME);
    // The account has 5,000.
    await gifts.locator('[data-gift="gift.crown"]').click();
    await look("gifts-too-dear", gifts);
  },

  "before a game, and a lost connection": async (page, look) => {
    const world = await mockUpdate(page, { place: "mp-table", signedIn: true, language: look.language });
    await openAt(page, "mp-table");
    await expect(page.locator(".gameShell")).toBeVisible({ timeout: 60_000 });
    MP_BEFORE_START.forEach(world.tell);
    await look("game-starts", page.locator(".mpPreGameCard"));
    world.status = "down";
    await world.close(1012);
    await look("connection", page.locator(".mpGameConnection .mpConnBanner"));
  },

  "friends to call to the player's own room": async (page, look) => {
    await mockUpdate(page, { place: "mp-room", signedIn: true, language: look.language });
    await mockSocial(page, { online: FRIENDS.friends.map(({ u }) => ({ u, friend: true, online: true, place: null })) });
    // Over the server that knows nothing.
    for (const [path, body] of Object.entries({ "/friends": { ...FRIENDS, friends: FRIENDS.friends.slice(3, 6) }, "/friends/call": { answer: "called" } }))
      await page.route((url) => Number(url.port) === serverPort && url.pathname === path, (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ headers: CORS, json: body })));
    await openAt(page, "mp-room");
    const share = await open(page.locator(".mpRoomCodePanel .shareButton"), page.locator(".shareDialog"));
    const buttons = share.locator(".callFriends").getByRole("button");
    await expect(buttons).toHaveCount(3);
    await look("invite-friends", share, EVERY_THEME);
    await buttons.last().click();
    await expect(buttons.last()).toHaveText(friendTexts(look.language as Locale)("called"));
    await look("invite-called", share);
  },

  "the player's own room": async (page, look) => {
    const world = await mockUpdate(page, { place: "mp-room", signedIn: true, language: look.language });
    await openAt(page, "mp-room");
    const window = page.locator(".mpDeleteRoomDialog");
    // A phone's room has no button for it.
    if (!look.phone) {
      await open(page.locator('.uiButton[data-variant="danger"]').first(), window);
      await look("delete-room", window);
      await escape(page, window);
    }
    const share = page.locator(".shareDialog");
    await open(page.locator(".mpRoomCodePanel .shareButton"), share);
    await look("invite", share, EVERY_THEME);
    await escape(page, share);
    const lost = page.locator(".modalBackdrop .glass");
    // Said again until the page has the room to lose.
    await expect(async () => {
      world.tell({ type: "ROOM_LEFT", roomId: MP_ROOM, reason: "update" });
      await expect(lost).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 40_000 });
    await look("room-lost", lost);
  },

  "the Daily Pyramid": async (page, look) => {
    await signIn(page);
    const now = Date.now();
    const { deal, par } = dayDeal("windows-e2e");
    const day: PyramidDay = { day: new Date(now).toISOString().slice(0, 10).replaceAll("-", ""), par, pockets: 2, serverNow: now, endsAt: now + 3_600_000, deal: pyramidDealText(deal), run: { status: "open", startedAt: now }, top: [], me: null };
    const answers = { ...accountAnswers(look.language), "/daily/pyramid": day, "/daily/pyramid/open": day };
    await serve(page, answers);
    await page.goto("/#daily-pyramid");
    await page.locator(".pyrPlay:enabled").click();
    await dealOn(page);
    const rules = page.locator(".rulesDialog");
    await open(page.locator(look.phone ? ".pyrTitle + .classicLeave" : ".gameHelpButton"), rules);
    await look("pyramid-rules", rules);
    await escape(page, rules);
    await play(page, deal, bestLine(deal, 2));
    const end = page.locator(".pyrEnd");
    await expect(end.locator(".pyrOutcome .uiButton")).toBeVisible();
    await look("pyramid-not-saved", end);
    const cleared: PyramidDay = { ...day, run: { status: "cleared", parks: par, undos: 0, timeMs: 131_000, place: 1 } };
    Object.assign(answers, { "/daily/pyramid/finish": { day: cleared, coins: PYRAMID_CLEAR_COINS, balance: 9_001_000 } satisfies PyramidFinished });
    await end.locator(".pyrOutcome .uiButton").click();
    await expect(end.locator(".pyrCoins")).toBeVisible();
    await look("pyramid-end", end, EVERY_THEME);
  },

  "a new password": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    await page.goto("/#reset=windows-e2e");
    await look("new-password", page.locator(".authResetScreen"));
  },

  "a game against the bosses": async (page, look) => {
    await signIn(page);
    await serve(page, { ...accountAnswers(look.language), "/weekly/tasks": weeklyTasks({ boss30: { exactRounds: 1 } }) });
    await page.goto("/#boss-arena");
    await startBossRound(page);
    const bid = page.locator(".bidDialog");
    await look("bid", bid);
    // The rest of the round by the first answer there is.
    const result = page.locator(".summaryDialog");
    const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
    const mine = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
    await expect(async () => {
      if ((await result.count()) === 0) await ((await question.count()) > 0 ? question : mine).click({ timeout: 250 }).catch(() => undefined);
      expect(await result.count()).toBe(1);
    }).toPass({ timeout: 150_000, intervals: [100] });
    await look("round-result", result.filter({ has: page.locator("table") }));
    await result.locator(".primaryButton").click();
    await page.locator(".victorySkip").click({ timeout: 10_000 });
    await look("game-result", result.filter({ has: page.locator(".finalScores") }), EVERY_THEME);
  }
};

/** A cup's table whose server is the test. */
async function openCupTable(page: Page, look: Look): Promise<{ readonly show: (input: SeatFrameInput) => void; readonly send: (frame: object) => void; readonly taken: () => Promise<void>; readonly drop: () => Promise<void> }> {
  await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
  let socket: WebSocketRoute | null = null;
  let refuses = false;
  let v = 10;
  const send = (frame: object): void => socket?.send(JSON.stringify(frame));
  const show = (input: SeatFrameInput): void => send(seatFrame({ ...input, v: (v += 1), serverNow: Date.now() }));
  await mockCup(page, STATES.playing);
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      if (refuses) return void ws.close({ code: 1006 });
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime, topics = [] } = JSON.parse(String(data)) as { type: string; clientTime?: number; topics?: readonly string[] };
        if (type === "HELLO") {
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          show(CUP_TURN);
        } else if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        else if (type === "CUP_SUBSCRIBE") for (const topic of topics) send({ type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(look.phone ? ".cupTableLayer[data-phone]" : ".cupTableLayer")).toBeVisible({ timeout: 60_000 });
  return {
    show,
    send,
    // The same player's table opened in another tab.
    taken: async () => socket?.close({ code: 4003 }),
    drop: async () => {
      refuses = true;
      await socket?.close({ code: 1006 });
    }
  };
}
const CUP_TURN: SeatFrameInput = { game: { phase: "playing", currentPlayerIndex: 2 }, seats: seatsOf({ 0: { bid: 2 }, 1: { bid: 1 }, 2: { bid: 3 }, 3: { bid: 0 } }) };

const CUP_SCENES: Readonly<Record<string, Scene>> = {
  "the cup's questions": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    const world = await mockCup(page, STATES.notRegistered);
    await page.goto("/");
    const window = page.locator(".cupConfirm");
    await open(page.locator("[data-cup-branch]:visible"), page.locator(".cupYou"));
    await open(page.locator(".cupYou button").first(), window);
    await look("cup-register", window);
    await escape(page, window);
    world.view = STATES.registered.view;
    await page.reload();
    await open(page.locator("[data-cup-branch]:visible"), page.locator(".cupYou"));
    await open(page.locator(".cupYou button").first(), window);
    await look("cup-withdraw", window);
  },

  "the cup's patrons": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    await mockCup(page, { ...STATES.registered, view: { ...STATES.registered.view, balance: 1_400_000, patrons: patronsOf(12), gave: 50_000 } });
    await page.goto("/");
    await open(page.locator("[data-cup-branch]:visible"), page.locator(".cupPatrons"));
    const all = page.locator(".cupPatronsDialog");
    await open(page.locator(".cupPatronsAll"), all);
    await expect(all.locator("li")).toHaveCount(12);
    await look("patrons", all);
    await escape(page, all);
    const giving = page.locator(".cupDonate");
    await open(page.locator(".cupPatronsGive"), giving);
    await look("patron-give", giving, EVERY_THEME);
    await giving.locator(".cupDonateAmounts button").nth(1).click();
    await giving.locator(".cupDonateGive").click();
    await look("patron-ask", giving);
  },

  "a table of the cup's grid": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    const view = { guest: true, entries: 64, state: "running", now: START + 540_000, checkedIn: 64 } as const;
    await mockLive(page, [playedFrames({ field: 64, drawn: 3, done: 1 }, viewOf(view).cup).map((frame) => ({ ...frame, now: view.now }))]);
    await mockCup(page, { view });
    await page.goto("/");
    await open(page.locator("[data-cup-branch]:visible"), page.locator(".cupYou"));
    await page.locator(".cupArena").getByRole("tab").nth(1).click();
    await open(page.locator(".cupGridCard").first(), page.locator(".cupGridDetails"));
    await look("cup-grid-table", page.locator(".cupGridDetails"));
  },

  "a cup table": async (page, look) => {
    const table = await openCupTable(page, look);
    const later = Date.now() + 3_600_000;
    for (const [name, input, part] of [
      ["cup-countdown", { moment: { kind: "countdown", startsAt: later } }, ".mpPreGameCard"],
      ["cup-deal", { moment: { kind: "dealing", until: later }, game: { currentRound: 2 } }, ".cupTableCenterCard"],
      ["cup-round-over", { ...CUP_TURN, moment: { kind: "round_result", round: 1, until: later } }, '.cupTableCenterCard[data-kind="roundResult"]'],
      ["cup-paused", { ...CUP_TURN, paused: true }, '.cupTableBanner[data-kind="paused"]'],
      ["cup-autopilot", { ...CUP_TURN, seats: seatsOf({ 0: { control: "autopilot" } }) }, ".cupTableAutopilot"]
    ] as const satisfies readonly (readonly [string, SeatFrameInput, string])[]) {
      table.show(input);
      await look(name, page.locator(part));
    }
    table.show(CUP_TURN);
    await expect(page.locator(".cupTableAutopilot")).toHaveCount(0);
    if (look.phone) {
      await look("cup-chat-button", page.locator(".cupTableChatToggle"));
      table.send(chatHistory([{ id: "c1", at: Date.now(), text: "Good luck, everyone!" }, { id: "c2", at: Date.now(), text: "Have fun" }]));
      await page.locator(".cupTableChatToggle").click();
      await look("cup-chat", page.locator(".cupTableChatSheet"));
      await lookAtSend(page, look, ".cupTableChatSheet");
      await page.locator(".cupTableChatClose").click();
    }
    await page.locator(".exitButton, .mpmLeaveButton").click();
    const window = page.locator(".modalBackdrop .glass");
    await look("cup-leave", window);
    await escape(page, window);
    await table.taken();
    const elsewhere = page.locator('.cupTableBanner[data-kind="elsewhere"]');
    await look("cup-elsewhere", elsewhere);
    await elsewhere.locator("button").click();
    await expect(elsewhere).toHaveCount(0);
    await table.drop();
    await look("cup-link", page.locator('.cupTableBanner[data-kind="link"]'));
  },

  "the end of a cup table": async (page, look) => {
    const table = await openCupTable(page, look);
    const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: playerIndex } })) as cup.SeatTableMessage["view"]["game"]["currentTrick"];
    table.show({ hand: [], moment: { kind: "over" }, result: RESULT, game: { phase: "gameEnd", currentRound: 7, completedTricks: Array.from({ length: 7 }, () => trick), trickWinners: Array.from({ length: 7 }, () => 2) } });
    await look("cup-end", page.locator(".cupTableEnd"));
  }
};

/** Classic Domino's rooms, whose server is the test: `frames` are what it says as the page asks for them. */
async function openClassicRoom(page: Page, look: Look, frames: readonly object[]): Promise<(frame: object) => void> {
  let socket: WebSocketRoute | null = null;
  const send = (frame: object): void => socket?.send(JSON.stringify(frame));
  await signIn(page);
  await serve(page, accountAnswers(look.language));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        if (type === "CLASSIC_LIST_SUBSCRIBE") frames.forEach(send);
      });
    }
  );
  await page.goto("/#classic-rooms");
  return send;
}

const CLASSIC_SCENES: Readonly<Record<string, Scene>> = {
  "Classic Domino's lobby": async (page, look) => {
    await signIn(page);
    await serve(page, accountAnswers(look.language));
    await page.goto("/");
    const hub = page.locator(look.phone ? ".compactLobbyPanel" : ".modeWheel");
    await expect(async () => {
      if ((await hub.locator(".gameCoin").getAttribute("data-game")) !== "classic") await hub.locator("[data-game-branch]").click({ timeout: 1_000 });
      await expect(hub.locator(".gameCoin")).toHaveAttribute("data-game", "classic", { timeout: 1_000 });
    }).toPass({ timeout: 40_000 });
    const window = page.locator(".modalBackdrop .glass");
    for (const [name, button] of [["classic-rules", ".lobbyHelpButton"], ["classic-leaderboard", ".lobbyLeaderboardButton"]] as const) {
      await open(page.locator(button), window);
      if (name === "classic-leaderboard") await expect(window).toContainText("Aleks77");
      await look(name, window);
      await escape(page, window);
    }
  },

  "a Classic match against bots": async (page, look) => {
    await page.addInitScript((code) => localStorage.setItem("domino-poker-locale", code), look.language);
    await page.clock.install();
    await page.goto("/#classic=e2e-tutorial-1");
    const setup = page.locator(".classicSetupDialog");
    await look("classic-setup", setup);
    await setup.locator(".primaryButton, button[type=submit]").last().click();
    await expect(page.locator("main.classicScreen")).toBeVisible();
    const asked = page.locator(".classicHandTile.can, .classicSlot, .classicNext");
    for (let step = 0; step < 400 && (await asked.count()) === 0; step += 1) await page.clock.runFor(400);
    await expect(async () => {
      await page.clock.runFor(400);
      await expect(page.locator(".classicHint")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 20_000 });
    await look("classic-hint", page.locator(look.phone ? ".classicHint" : ".classicHintText"));
  },

  "a Classic room": async (page, look) => {
    const now = Date.now();
    const seats = [human("Marta"), human("Aleks77"), { kind: "free" }, { kind: "free" }] as const;
    const send = await openClassicRoom(page, look, [roomFrame({ expiresAt: now + 3_600_000, entryFee: 1_000, seats }, 0, now)]);
    await look("classic-room", page.locator(".classicMoment"));
    if (look.phone) {
      send(chatFrame([{ id: "c1", at: now, text: "Hi! Two more and we play." }]));
      await look("classic-chat-button", page.locator(".classicChatToggle"));
      await page.locator(".classicChatToggle").click();
      await look("classic-chat", page.locator(".cupTableChatSheet"));
      await lookAtSend(page, look, ".cupTableChatSheet");
      await page.locator(".cupTableChatClose").click();
    }
    const playing = [human("Marta"), human("Aleks77"), human("Cids"), human("Janis")] as const;
    const clock = { turnClock: { opensAt: now, endsAt: now + 3_600_000 } };
    send(roomFrame({ state: "PLAYING", seats: playing }, 0, now));
    send(stateFrame(playingTable(clock), 0, now));
    await page.locator(".classicLeave, .exitButton").first().click();
    await look("classic-leave", page.locator(".classicLeaveDialog"));
    await escape(page, page.locator(".classicLeaveDialog"));
    send(roomFrame({ state: "RESULT", seats: playing, entryFee: 1_000, pot: 4_000, payout: { shares: [1_000, 2_600, 0, 0], burned: 400 }, decideBy: now + 600_000 }, 0, now));
    send(stateFrame(matchOverTable(), 0, now));
    await look("classic-result", page.locator(".classicResult"));
    send(closedFrame("expired"));
    await look("classic-notice", page.locator(".classicNotice"));
  },

  "making a Classic room": async (page, look) => {
    await openClassicRoom(page, look, [{ type: "CLASSIC_ROOMS", serverNow: Date.now(), rooms: [] }]);
    await open(page.locator(".classicRoomsHead button, .classicRoomsPanel button").first(), page.locator(".classicCreateDialog"));
    await look("classic-create", page.locator(".classicCreateDialog"));
  }
};

function told(scenes: Readonly<Record<string, Scene>>): void {
  for (const size of SIZES)
    for (const language of LANGUAGES)
      for (const [name, scene] of Object.entries(scenes)) {
        test(`${name}: every window is of one surface and is read (${size.width}x${size.height}, ${language})`, async ({ page }) => {
          await page.setViewportSize(size);
          const look = lookAt(page, size, language);
          await scene(page, look);
          test.info().annotations.push(...[...look.least].map(([type, [, description]]) => ({ type, description })));
          expect(look.unread).toEqual([]);
        });
      }
}

told(SCENES);

test("no line of a window's corners is cut off by its round edge, at any size", async ({ browser }) => {
  const styles = readFileSync(join(import.meta.dirname, "../../apps/web/styles/window-frame.css"), "utf8");
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2, 3]) {
    const page = await browser.newPage({ deviceScaleFactor, reducedMotion: "reduce" });
    for (const [frame, width, large] of [["", 1366, ""], ["corners", 1366, ""], ["", 390, ""], ["corners", 1366, "--frame-size: 78px"], ["corners", 1366, "--frame-size: 104px"]] as const) {
      await page.setViewportSize({ width, height: 768 });
      const draw = async (round: number, kind: string = frame): Promise<string> => {
        await page.setContent(`<style>:root { --coin: #d6ad47; --primary: #b47cff } body { margin: 0; background: #000 } ${styles} div { width: 300px; height: 200px; border-radius: ${round}px; ${large} }</style><div data-frame="${kind}"></div>`);
        return (await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } })).toString("base64");
      };
      /** The most that any point of the two pictures differs, of 255. */
      const apart = (one: string, other: string): Promise<number> =>
        page.evaluate(async (both) => {
          const [a, b] = await Promise.all(
            both.map(async (data) => {
              const image = new Image();
              image.src = `data:image/png;base64,${data}`;
              await image.decode();
              const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
              pen.drawImage(image, 0, 0);
              return pen.getImageData(0, 0, image.width, image.height).data;
            })
          );
          return a!.reduce((most, light, nth) => Math.max(most, Math.abs(light - b![nth]!)), 0);
        }, [one, other]);
      const whole = await draw(0);
      const size = await page.locator("div").evaluate((element) => getComputedStyle(element, "::before").getPropertyValue("--frame-size"));
      expect(await apart(whole, await draw(0, "off")), "something is drawn").toBeGreaterThan(100);
      // The same corner drawn twice differs by 1 of 255, and by 11 without a graphics card (GitHub), whatever its edge is.
      // A line that is cut off, from 20px round on, differs by 36 at the least.
      for (const round of ROUND) expect(await apart(whole, await draw(round)), `whole at ${size}, ${round}px round, ${deviceScaleFactor} dots a px`).toBeLessThanOrEqual(20);
    }
    await page.close();
  }
});

strong.describe("the light of a window", () => {
  strong.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });

  strong("goes round once as the window opens, and is gone; a spared computer has none", async ({ page }) => {
    const light = (window: Locator) =>
      window.evaluate(async (element) => {
        const [turn] = element.getAnimations({ subtree: true }).filter(({ effect }) => (effect as KeyframeEffect).pseudoElement === "::after" && (effect as KeyframeEffect).target === element);
        if (turn === undefined) return null;
        const { duration, iterations } = turn.effect!.getComputedTiming();
        await turn.finished;
        return { duration, iterations, left: getComputedStyle(element, "::after").opacity, running: element.getAnimations({ subtree: true }).includes(turn) };
      });
    const once = { duration: 2_400, iterations: 1, left: "0", running: false };
    await mockUpdate(page, { place: "lobby", signedIn: true, language: "en" });
    // One with its way out in the corner, and one without.
    await page.goto("/");
    expect(await light(await open(page.locator(".lobbySettingsButton"), page.locator(".settingsDialog")))).toEqual(once);
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await page.goto("/");
    await expect(page.locator(".mpConn-connected")).toBeVisible({ timeout: 60_000 });
    const window = page.locator(".mpCreateRoomDialog");
    const button = page.locator(".mpLobbyActionRow button").first();
    await open(button, window);
    expect(await light(window)).toEqual(once);

    await escape(page, window);
    await page.evaluate(() => (document.documentElement.dataset.themeMotion = "static"));
    await open(button, window);
    expect(await light(window)).toBeNull();
  });
});

test.describe("the daily rewards in a low window", () => {
  test.use({ hasTouch: true });

  for (const size of [{ width: 1366, height: 650 }, { width: 390, height: 664 }, { width: 360, height: 640 }]) {
    test(`stand in the middle, scroll to their end, and are collected, or say that they were not (${size.width}x${size.height})`, async ({ page }) => {
      const phone = size.width < 768;
      const press = (button: Locator) => (phone ? button.tap() : button.click());
      const answers = accountAnswers("en");
      const daily = answers["/daily/tasks"] as { tasks: { id: string }[] };
      // The reward waits on the last card, where the window has the least room under it.
      daily.tasks = daily.tasks.map((task) => ({ ...task, unlocked: true, claimed: false, claimable: task.id === "win50_epic" }));
      const paid = <T extends { id: string }>(tasks: readonly T[], id: string) => tasks.map((task) => (task.id === id ? { ...task, progress: 2, claimed: true, claimable: false } : task));
      const weekly = weeklyTasks({ sp_epic50_x2: { progress: 2, claimable: true } });
      await page.setViewportSize(size);
      await signIn(page);
      answers["/weekly/tasks"] = weekly;
      answers["/daily/rewards"] = { ...spins({ used: 3, next: null }), tree: { ...TREE, waiting: [] } };
      const paying = {
        "/daily/tasks/claim": { awarded: 16_000, balance: 9_016_000, alreadyClaimed: false, state: { ...daily, tasks: paid(daily.tasks, "win50_epic") } },
        "/weekly/tasks/claim": { awarded: 100_000, balance: 9_116_000, alreadyClaimed: false, state: { ...weekly, tasks: paid(weekly.tasks, "sp_epic50_x2") } }
      };
      await serve(page, answers);
      await page.goto("/");
      const window = await open(page.locator(".lobbyDailyButton"), page.locator(".dailyWindow"));

      const box = (await window.boundingBox())!;
      expect(Math.abs(box.x - (size.width - box.x - box.width)), "as much room on its left as on its right").toBeLessThan(1);
      expect(box.y >= 0 && box.y + box.height <= size.height, "on the screen").toBe(true);
      expect(await window.evaluate((element) => element.scrollWidth - element.clientWidth), "scrolls sideways").toBe(0);
      const clock = window.getByRole("region", { name: "Daily" }).getByText(/^Resets in/u);
      // On a computer it all fits where the system's letters are narrow.
      if (phone) await expect(clock).not.toBeInViewport({ ratio: 1 });
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, 1_000);
      await expect(clock).toBeInViewport({ ratio: 1 });

      for (const [name, path, coins] of [["Daily", "/daily/tasks/claim", "9,016,000"], ["Weekly", "/weekly/tasks/claim", "9,116,000"]] as const) {
        if (phone && name === "Weekly") await press(window.getByRole("button", { name, exact: true }));
        const list = window.getByRole("region", { name });
        const claim = list.getByRole("button", { name: "Claim" });
        await claim.evaluate((button) => button.scrollIntoView({ block: "end" }));
        await press(claim);
        await expect(list.getByText("Could not claim right now. Try again.")).toBeInViewport({ ratio: 1 });

        answers[path] = paying[path];
        await press(claim);
        await expect(list.getByText("Claimed")).toBeVisible();
        await expect(list.getByRole("button", { name: "Claim" })).toHaveCount(0);
        await expect(page.locator(".lobbyProfile")).toContainText(coins);
      }
    });
  }
});

test("glass shows what is behind a window: shapes, each style in its own way, lighter or darker by its tint, with the lens and without", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openRoomTable(page, TURN, [], {}, [{}, {}, {}, {}]);
  const window = page.locator(".modalBackdrop .glass");
  await open(page.locator(".exitButton"), window);
  await overTiles(window);
  await page.addStyleTag({ content: "nextjs-portal { display: none } .modalBackdrop .glass > * { visibility: hidden }" });
  const box = (await window.boundingBox())!;
  /** The light of the window's surface, point by point, from 0 to 255. */
  const surface = async (glass: Glass, own: Partial<GlassSettings> = {}): Promise<number[]> => {
    await setGlass(page, glass, own);
    await page.waitForTimeout(150);
    const png = (await page.screenshot({ clip: box })).toString("base64");
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      pen.drawImage(image, 0, 0, image.width / 2, image.height / 2);
      const { data: all } = pen.getImageData(0, 0, Math.floor(image.width / 2), Math.floor(image.height / 2));
      return Array.from({ length: all.length / 4 }, (_, nth) => 0.2126 * all[nth * 4]! + 0.7152 * all[nth * 4 + 1]! + 0.0722 * all[nth * 4 + 2]!);
    }, png);
  };
  const mean = (all: readonly number[]): number => all.reduce((sum, one) => sum + one, 0) / all.length;
  const apart = (one: readonly number[], other: readonly number[]): number => mean(one.map((light, nth) => Math.abs(light - other[nth]!)));
  const tiles = async (there: boolean) => page.locator("[data-bed]").evaluate((bed, shown) => bed.toggleAttribute("hidden", !shown), there);

  const solid = await surface("off");
  const styles = new Map<GlassPresetId, number[]>();
  for (const style of GLASS_PRESET_IDS) styles.set(style, await surface(style));
  await tiles(false);
  expect(apart(solid, await surface("off")), "solid: the same whatever is behind it, but at its round corners").toBeLessThan(2);
  for (const [style, one] of styles) expect(apart(one, await surface(style)), `${style}: the tiles are seen`).toBeGreaterThan(12);
  await tiles(true);

  for (const [style, one] of styles) {
    for (const [other, its] of styles) if (other !== style) expect(apart(one, its), `${style} is not ${other}`).toBeGreaterThan(1.5);
    expect(Math.abs(mean(one) - mean(await surface(style, { quality: "basic" }))), `${style}: as light without the lens`).toBeLessThan(6);
    expect(mean(await surface(style, { tint: 0 })), `${style}: lighter with no tint`).toBeGreaterThan(mean(one) + 6);
    expect(mean(await surface(style, { tint: 0.7 })), `${style}: darker with much of it`).toBeLessThan(mean(one) - 6);
  }
});
test.describe("the Weekly Cup", () => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);
  told(CUP_SCENES);
});
test.describe("Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  told(CLASSIC_SCENES);
});
