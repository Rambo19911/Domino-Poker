import { dayDeal } from "@domino-poker/core/pyramid";
import { ANALYST_CONFIG, crestCode, crestSetting, CREST_SIZES, CRYSTAL_LEVELS, crystalLevel, league, parseCrest, seasonAt, TEAM_PRICE, TREE_STEPS, TROPHY_IDS, type AnalystWeek, type CrestDesign, type DailyRewards, type FriendLists, type InvitedFriends, type KeptChat, type Letters, type MetToday, type MyTeam, type PublicLoadout, type PyramidDay, type ServerEvent, type social, type Talk, type TeamTable } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

import type { SceneLook } from "../../apps/web/lib/theme";
import { exampleReview } from "../../apps/web/lib/review/exampleReview";
import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { chatHistory, KEY, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { tableFrame, view as leagueView } from "../../apps/web/test/league/leagueServer";
import { dealt, NAMES as FOUR, OPENER, opens, playsAny, roomSnapshot, type Game } from "../../apps/web/test/eye/games";
import { keyOf } from "../../apps/web/test/publicKey";
import { PuzzleServer } from "../../apps/web/test/puzzles/puzzleServer";
import { asLeader, outside } from "../../apps/web/test/teams/answers";
import { costOf } from "../../apps/web/test/teams/crystals";
import { drawCrest } from "../../apps/server/src/teams/crestImage";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, mockLive, PLAYER, START, STATES, WEDNESDAY } from "./cup-mocks";
import { playServer } from "./decor-parts";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { friendsOf } from "./lobby-parts";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { openRoomTable } from "./room-table";
import { mockSocial } from "./social-mocks";

// The raw pictures the site's public images are made from (`scripts/public-images.mjs`
// turns them into the files under `apps/web/public/images`), and README's (`Screenshots/`): the
// game as it looks today, in the default theme and in English. Asserts nothing.
//
// Runs only when PUBLIC_SHOTS_DIR names the folder to write to, in a run with both the
// Weekly Cup and Classic Domino on (CUP_E2E=1 CLASSIC_E2E=1): the production site has
// both, and its lobby is the one the pictures show. All Fives' table needs its game on as
// well (FIVES_E2E=1), and a lobby has one more plate then. Take them from a production build
// (`next build` + `next start` on the run's ports, which Playwright then reuses): a
// development server draws its own badge into the page.
//
// The server is played by `cup-mocks`, as in the cup's own specs: a Wednesday with
// registration open. The lobby and the tables are a signed-in player's (the mocks'
// "Marta"), as the first pictures were: the lobby then has its profile, and a table the
// player's face. The cup's own lobby is a guest's, who is whom the public page speaks to.
// Each picture is taken at the viewport its file has had since the first one, so a new
// picture has the old one's shape. A coin that turns for ever is caught facing the viewer.

const dir = process.env.PUBLIC_SHOTS_DIR;

test.use({ timezoneId: "Europe/Riga", locale: "en-GB", contextOptions: { reducedMotion: "reduce" }, serviceWorkers: "block" });
test.skip(!CUP_RUN || !CLASSIC_RUN, "the public pictures show a lobby with the cup and Classic Domino: run with CUP_E2E=1 CLASSIC_E2E=1");

const LOBBY = { width: 1440, height: 971 } as const;
const BIDDING = { width: 1440, height: 791 } as const;
const TRICK = { width: 1440, height: 757 } as const;
/** The Store, a table with gifts, the Daily Pyramid's, the Daily Wheel and the Domino Tree. */
const WIDE = { width: 1440, height: 810 } as const;
/** The Boss Arena in the same shape, so high that its tickets are seen whole. */
const ARENA = { width: 1760, height: 990 } as const;
/** The sharing images are cut from a table at their own shape, 1200×630. */
const SHARE = { width: 1200, height: 630 } as const;

const BALANCE = 250_000;
/** A day of the winter collection. */
const WINTER = Date.UTC(2026, 11, 23, 9);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };

/** What the server says of the player, who leads a team, has its crest on their picture and plays in the league, at these paths; `more` is said besides. */
function answers(more: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  const { id: season, endsAt: seasonEndsAt } = seasonAt(WINTER);
  return {
    "/auth/me": { user: PLAYER, stats: { wins: 34, losses: 51, gamesPlayed: 85 }, rankBadge: null, balance: BALANCE },
    "/store/owned": { owned: [], season, seasonEndsAt, serverNow: WINTER },
    "/store/loadout": worn(),
    "/teams/mine": TEAM,
    "/switches": { off: [] },
    "/league/me": leagueWeek(WEDNESDAY),
    ...more
  };
}

/** What the player wears, with the crest and the setting that the crystal of the team has earned it. */
const worn = (loadout: Readonly<Record<string, string>> = {}) => ({ loadout, public: { ...loadout, crest: { code: TEAM.crest!, setting: crestSetting(TEAM.level) } }, saved: true });

/** Answers at the given paths, and draws every crest as the server does; any other is left to the mock that lies under this one. */
async function serve(page: Page, said: Readonly<Record<string, unknown>>): Promise<void> {
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname.startsWith("/teams/crest/"),
    async (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const pictures = await drawCrest(parseCrest(pathname.split("/").at(-1)!)!);
      await route.fulfill({ contentType: "image/webp", body: Buffer.from(pictures[CREST_SIZES.find((width) => String(width) === searchParams.get("s"))!]) });
    }
  );
  await page.route(
    (url) => Number(url.port) === serverPort && said[url.pathname] !== undefined,
    (route) => route.fulfill({ headers: CORS, body: route.request().method() === "OPTIONS" ? "" : JSON.stringify(said[new URL(route.request().url()).pathname]) })
  );
}

test.beforeEach(async ({ page }) => {
  await page.route("**/assets/coins/*.gif", async (route) => {
    const moving = await (await route.fetch()).body();
    await route.fulfill({ contentType: "image/png", body: await sharp(moving, { page: 0 }).png().toBuffer() });
  });
});

/** Lets the page's entrance animations and lazy pictures finish before the shot. */
async function settle(page: Page): Promise<void> {
  await page.clock.runFor(2_000);
  // A picture further down in a list has not been asked for, and never comes.
  await page.evaluate(() => Promise.all([...document.images].filter(({ loading, complete }) => complete || loading !== "lazy").map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(600);
}

async function lobby(page: Page, size: { readonly width: number; readonly height: number }, who: "guest" | "player" = "player"): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, who === "guest" ? { view: { guest: true } } : STATES.notRegistered);
  // Of the Store nothing is said: a red dot would lie on its button.
  if (who === "player") {
    const { "/store/owned": _owned, ...known } = answers();
    await serve(page, known);
  }
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").waitFor();
}

test("the lobby", async ({ page }) => {
  await withFriends(page);
  await lobby(page, LOBBY);
  await settle(page);
  await page.screenshot({ path: `${dir}/lobby.png` });
});

test("Domino Poker: bidding, then a trick under way", async ({ page }) => {
  test.setTimeout(120_000);
  await lobby(page, BIDDING);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const bid = page.getByRole("dialog", { name: /How many tricks/iu });
  await bid.waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/bidding.png` });

  await page.setViewportSize(TRICK);
  await bid.getByRole("button", { name: "2", exact: true }).click();
  // Played on until it is the player's turn in a trick the three others have already played
  // to under a number that must be followed, with a tile in the hand that may not be played (the
  // pictures' descriptions say all three): the turn is the player's when a tile can be played.
  const played = page.locator(".table .playedTileWithLabel");
  const number = page.getByRole("dialog", { name: /Select number/iu });
  const onward = page.getByRole("button", { name: "Continue", exact: true });
  const asked = page.locator(".trickInfo").filter({ hasText: /Required: \d/u });
  const barred = page.locator('button[aria-label^="Play "][disabled]');
  const mine = page.locator('button[aria-label^="Play "]:not([disabled])').first();
  // What is to be pressed may have gone, or something may lie over it, by then: the next step tries again.
  const press = (button: Locator) => button.click({ timeout: 1_000 }).catch(() => undefined);
  for (let step = 0; ; step += 1) {
    if (step > 2_000) throw new Error("no trick with three tiles down came to the player's turn");
    await page.clock.runFor(500);
    if (await bid.isVisible()) await press(bid.getByRole("button", { name: "2", exact: true }));
    else if (await onward.isVisible()) await press(onward);
    else if (await number.isVisible()) await press(number.getByRole("button").first());
    else if (await mine.isVisible()) {
      if ((await played.count()) === 3 && (await asked.count()) > 0 && (await barred.count()) > 0) break;
      await press(mine);
    }
  }
  await settle(page);
  await page.screenshot({ path: `${dir}/trick.png` });

  await page.setViewportSize(SHARE);
  await settle(page);
  await page.screenshot({ path: `${dir}/trick-share.png` });
});

test("Classic Domino: a table against bots, some tiles down", async ({ page }) => {
  await lobby(page, TRICK);
  await page.goto("/#classic=public-pictures");
  const setup = page.getByRole("dialog", { name: "Classic Domino" });
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  const table = page.locator("main.classicScreen:not([data-phone])");
  await table.waitFor();
  // A few turns, so the line on the table shows what the game is.
  for (let turn = 0; turn < 3; turn += 1) {
    await page.clock.runFor(20_000);
    const tile = table.locator(".classicHandTile:not([disabled])").first();
    if (await tile.isVisible()) await tile.click();
  }
  await page.clock.runFor(20_000);
  await settle(page);
  await page.screenshot({ path: `${dir}/classic-table.png` });

  await page.setViewportSize(SHARE);
  await settle(page);
  await page.screenshot({ path: `${dir}/classic-table-share.png` });
});

test("All Fives: a table against bots, with tiles on all four arms", async ({ page }) => {
  test.skip(!FIVES_RUN, FIVES_RUN_NOTE);
  test.setTimeout(120_000);
  // Not a first match: no hint stands on the table.
  await page.addInitScript(() => localStorage.setItem("domino-poker-fives-tutorial", "used"));
  await lobby(page, TRICK);
  await page.goto("/#fives=public-pictures");
  await page.getByRole("dialog", { name: "All Fives" }).getByRole("button", { name: "Play", exact: true }).click();
  const table = page.locator("main.classicScreen:not([data-phone])");
  const tile = table.locator(".classicHandTile:not([disabled])");
  const place = table.locator("button.fivesSlot");
  // A side arm without a tile has a bare dot at its end, one with a tile a number.
  const arms = table.locator(".fivesEnd:not(.bare)");
  for (let step = 0; ; step += 1) {
    if (step > 400) throw new Error("no turn of the player's came with tiles on all four arms");
    await page.clock.runFor(500);
    if (await place.first().isVisible()) await place.first().click();
    else if (await tile.first().isVisible()) {
      if ((await arms.count()) === 4) break;
      await tile.first().click();
    }
  }
  await settle(page);
  await page.screenshot({ path: `${dir}/fives-table.png` });

  await page.setViewportSize(SHARE);
  await settle(page);
  await page.screenshot({ path: `${dir}/fives-table-share.png` });
});

const avatarOf = (face: number): string => `avatar-${String(face).padStart(2, "0")}`;

/** The best of the day, by invented names: how often each parked a tile, and the seconds it took. */
const BEST = [
  ["Ozols", 4, 131],
  ["Kestrel", 4, 178],
  ["Lina", 4, 246],
  ["Marcin", 5, 122],
  ["Sofia R", 5, 203],
  ["Tuisku", 5, 307],
  ["Bram", 6, 158],
  ["Ilze", 6, 290],
  ["Viktor", 7, 199],
  ["Nadia", 8, 311]
] as const;

/** A day's pyramid that the player has just opened. */
function pyramidDay(best: typeof BEST | readonly []): PyramidDay {
  const { deal, par } = dayDeal("day-a");
  return {
    day: new Date(WEDNESDAY).toISOString().slice(0, 10).replaceAll("-", ""),
    par,
    pockets: 2,
    serverNow: WEDNESDAY,
    endsAt: new Date(WEDNESDAY).setUTCHours(24, 0, 0, 0),
    deal: deal.map(({ side1, side2 }) => `${side1}-${side2}`).join(" "),
    run: { status: "open", startedAt: WEDNESDAY },
    top: best.map(([username, parks, seconds], nth) => ({ place: nth + 1, publicKey: keyOf(username), username, avatar: avatarOf(nth + 4), parks, timeMs: seconds * 1000 })),
    me: null
  };
}

for (const { name, size, best } of [
  { name: "pyramid-table", size: WIDE, best: BEST },
  // Without the list: the sharing image has the emblem in its place.
  { name: "pyramid-table-share", size: SHARE, best: [] }
] as const) {
  test(`the Daily Pyramid: its table before the first move (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await mockCup(page, STATES.notRegistered);
    const day = pyramidDay(best);
    await serve(page, answers({ "/daily/pyramid": day, "/daily/pyramid/open": day }));
    await page.goto("/#daily-pyramid");
    await page.locator(".pyrPlay:enabled").click();
    await expect(page.locator(".classicScreen .pyrPocket")).toHaveCount(2);
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png` });
  });
}

/** Answers for the puzzles of the day: small ones made for the tests, never one that a player will get. */
async function servePuzzles(page: Page): Promise<void> {
  const server = new PuzzleServer(() => WEDNESDAY);
  server.before = { answered: 87, right: 61, bestRun: 3 };
  server.others = { answered: 41, right: 17 };
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname.startsWith("/daily/puzzles"),
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ headers: CORS, body: "" });
      const { pathname, search } = new URL(request.url());
      const { status, body } = server.reply(request.method(), pathname + search, request.postDataJSON())!;
      return route.fulfill({ status, headers: CORS, body: JSON.stringify(body) });
    }
  );
}

/** The window behind the calendar, on a day when three games gave three spins and the tree's last three fruits wait. */
async function openDailyRewards(page: Page): Promise<void> {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  const rewards: DailyRewards = {
    serverDay: "20261223",
    secondsUntilReset: 41_520,
    wheel: { day: "20261223", earned: 3, used: 1, next: "wheel:20261223:2", goldenDays: 4, goldenReady: 0 },
    tree: {
      step: 3,
      playedDays: 31,
      waiting: ["20261220", "20261222", "20261223"].map((day) => ({ day, coins: TREE_STEPS[2]!.fruit })),
      playedToday: true
    }
  };
  await serve(page, answers({ "/daily/rewards": rewards }));
  await servePuzzles(page);
  await page.goto("/");
  await page.locator(".lobbyDailyButton[data-claimable]").click();
}

// README's pictures: no public page shows the wheel or the tree.
test("the Daily Wheel: two spins ready, one used", async ({ page }) => {
  await openDailyRewards(page);
  await expect(page.locator(".sideResult")).toHaveText("2 spins ready");
  await settle(page);
  await page.screenshot({ path: `${dir}/daily-wheel.png` });
});

test("the Domino Tree: its third step, with three fruits to collect", async ({ page }) => {
  await openDailyRewards(page);
  await page.getByRole("tab", { name: "Tree" }).click();
  await expect(page.locator(".treeFruit")).toHaveCount(3);
  await settle(page);
  await page.screenshot({ path: `${dir}/domino-tree.png` });
});

test("README: a puzzle of the day, answered: what each tile would have brought, and why (daily-puzzles)", async ({ page }) => {
  await openDailyRewards(page);
  await page.getByRole("tab", { name: "Puzzles" }).click();
  await page.locator(".pzBody[aria-label='1-1']").click();
  await expect(page.locator(".dailyWindow").getByText("found it")).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${dir}/daily-puzzles.png` });
});

/**
 * A team by an invented name, led by the player: who is in it, their face, what they have put into the crystal, how many hours
 * ago they were here (0: they are here now), and what they wear. Whoever was here today has played.
 */
const OWLS = ([
  ["Marta", 1, 148_100_000, 0, { frame: "reward.frame.living", plate: "reward.plate.crystal", title: "title.cool-head" }],
  ["Ilze", 17, 139_400_000, 0, { frame: "reward.frame.living" }],
  ["Aleks77", 7, 121_300_000, 0, { plate: "plate.gold" }],
  ["Nora", 32, 98_200_000, 0, { plate: "reward.plate.crystal" }],
  ["Tuisku", 35, 84_400_000, 0, { frame: "frame.royal-velvet" }],
  ["Marcin", 12, 71_600_000, 0.5, {}],
  ["Bram", 34, 52_900_000, 2, {}],
  ["Lina", 36, 38_000_000, 26, {}],
  ["Viktor", 14, 27_500_000, 50, {}],
  ["Kestrel", 11, 14_800_000, 29, {}]
] as const).map(([name, face, invested, hoursAway, loadout], nth) => ({
  player: { u: nth === 0 ? PLAYER.publicKey : keyOf(name), name, avatar: avatarOf(face) },
  loadout,
  isLeader: nth === 0,
  invested,
  playedToday: hoursAway < 24,
  presence: hoursAway === 0 ? ({ online: true } as const) : { online: false as const, seenAt: WEDNESDAY - hoursAway * 3_600_000 },
  canLead: nth !== 0,
  removal: nth === 0 ? null : { share: 0 }
}));
const owl = (name: string): social.Person => OWLS.find(({ player }) => player.name === name)!.player;
const ASKED = { requestId: "request-2", player: owl("Tuisku"), amount: 500_000, reason: "Same room as Nora" };
/** Its crystal, with seven of its ten bonuses open. Every coin in it is of who is in the team. */
const CRYSTAL = { invested: OWLS.reduce((sum, { invested }) => sum + invested, 0), playedDays: 186 };
const LEVEL = crystalLevel(CRYSTAL.invested, CRYSTAL.playedDays);
const TEAM = asLeader({
  name: "Night Owls",
  tag: "OWL",
  crest: crestCode({ shield: "heater", pattern: "rays", figure: "owl", ground: "emerald", accent: "gold", frame: "gold" }),
  level: LEVEL,
  crystal: { ...CRYSTAL, isOpen: true, knownLevel: LEVEL, paid: null },
  bank: 46_240_000,
  members: OWLS,
  requests: [{ ...ASKED, at: WEDNESDAY - 6 * 60_000 }],
  applicants: [],
  nextLeader: owl("Ilze")
});
/** What was written and done today, each so many minutes ago. */
const TALK: readonly (readonly [minutes: number, line: object])[] = [
  [96, { kind: "deposit", player: owl("Aleks77"), amount: 1_750_000 }],
  [58, { kind: "text", author: owl("Ilze"), text: "Who plays tonight?" }],
  [55, { kind: "text", author: owl("Aleks77"), text: "Me. The room opens at 20:00, two seats are free." }],
  [41, { kind: "text", author: owl("Marcin"), text: "Wchodzę! Do zobaczenia o ósmej." }],
  [23, { kind: "request", player: owl("Nora"), requestId: "request-1", amount: 500_000, reason: "Room at 20:00" }],
  [21, { kind: "granted", player: owl("Nora"), by: owl("Marta"), amount: 500_000 }],
  [19, { kind: "text", author: owl("Nora"), text: "Thank you! I will bring it back with a win." }],
  [14, { kind: "invested", player: owl("Ilze"), amount: 4_200_000 }],
  [12, { kind: "text", author: owl("Bram"), text: "Only 38.8M to level 28!" }],
  [6, { kind: "request", ...ASKED }],
  [2, { kind: "text", author: owl("Marta"), text: "One moment. Good luck tonight, Owls!" }]
];
const CHAT: KeptChat = {
  teamId: TEAM.teamId,
  lines: TALK.map(([minutes, line], nth) => ({ seq: nth + 1, at: WEDNESDAY - minutes * 60_000, ...line }) as social.TeamLine),
  requests: [
    { requestId: "request-1", state: "approved", granted: 500_000, answer: null },
    { requestId: ASKED.requestId, state: "open", granted: null, answer: null }
  ],
  readSeq: TALK.length
};

/** The hall of the team, with its crystal on the marble. `more`: what the server says besides, or says otherwise. */
async function openHall(page: Page, size: { readonly width: number; readonly height: number }, more: Readonly<Record<string, unknown>> = {}): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, STATES.notRegistered);
  const online = OWLS.filter(({ player, presence }) => presence.online && player.u !== PLAYER.publicKey).map(({ player: { u } }) => ({ u, friend: false, online: true as const, place: u === keyOf("Ilze") ? ({ kind: "poker", state: "playing" } as const) : null }));
  await mockSocial(page, { online });
  await serve(page, answers({ "/teams/chat": CHAT, "/teams/chat/read": { readSeq: CHAT.readSeq }, ...more }));
  await page.goto("/#teams");
  await expect(page.locator(".teamsLayer h2")).toHaveText(TEAM.name);
  await expect(page.locator(".tmChat [data-seq]")).toHaveCount(CHAT.lines.length);
  for (const picture of [".tmCrystal > img", ".tmHeadCrest img"]) await expect(page.locator(picture).first()).not.toHaveJSProperty("naturalWidth", 0);
  // The way out has the focus as the screen opens, and shows it.
  await page.locator(".tmCorner button").last().blur();
}

test("Teams: the screen of a team, with its bank, its people, its crystal and its chat", async ({ page }) => {
  await openHall(page, WIDE);
  await settle(page);
  // To hide the caret would change the page's styles: it would ask for the hall anew, and stand without it in the picture.
  await page.screenshot({ path: `${dir}/teams.png`, caret: "initial" });
});

const DAY = 86_400_000;
const LEVEL_IN_LEAGUE = 7;
/** The last afternoon of a week, before the player's own game of the day: whoever has played it shows a turned tile. */
const SUNDAY = Date.UTC(2026, 11, 20, 14, 20);
/** The player's days up to Saturday: the points of the game, and those of the club bot. */
const DAYS = ([[62, 49], [31, 40], [74, 46], [51, 47], [66, 44], [38, 41]] as const).map(([mine, club]) => ({ mine, club, points: league.LEAGUE_CONFIG.base + mine - club }));
/** The player's group by invented names, the most points up to Saturday first: their face, and what they wear. */
const GROUP = ([
  ["Kestrel", 11, 1_012, { frame: "frame.royal-velvet", plate: "plate.gold" }],
  ["Sofia R", 21, 968, { plate: "reward.plate.crystal" }],
  ["Aleks77", 7, 951, { plate: "plate.gold" }],
  ["Tuisku", 35, 926, { frame: "frame.royal-velvet" }],
  ["Ozols", 4, 903, {}],
  ["Nora", 32, 881, { plate: "reward.plate.crystal" }],
  ["Marta", 1, DAYS.reduce((sum, { points }) => sum + points, 0), { frame: "reward.frame.living", plate: "reward.plate.crystal" }],
  ["Bram", 34, 822, {}],
  ["Ilze", 17, 806, { frame: "reward.frame.living" }],
  ["Marcin", 12, 779, {}],
  ["Viktor", 14, 741, {}],
  ["Lina", 36, 728, { plate: "plate.gold" }],
  ["Nadia", 9, 704, {}],
  ["Janis", 5, 687, {}],
  ["Siv", 23, 661, {}],
  ["Mateo", 26, 634, {}],
  ["Petra", 19, 602, {}],
  ["Anouk", 28, 571, {}],
  ["Emil", 15, 538, {}],
  ["Runa", 30, 467, {}],
  ["Tomas", 8, 402, {}],
  ["Alise", 24, 289, {}],
  ["Henrik", 6, 141, {}]
] as const);

/** The player's week as the server says it at a moment of that week, before the game of the day: `leagueView` puts it together so. */
function leagueWeek(now: number): league.MyLeague {
  const { up, down } = league.LEAGUE_LEVELS[LEVEL_IN_LEAGUE - 1]!;
  const [today, week] = [league.dayOf(now), league.weekOf(now)];
  const [monday, midnight] = [Date.UTC(2026, 11, 14), Date.UTC(2026, 11, 21)];
  const gone = Math.floor((now - monday) / DAY);
  const place = GROUP.findIndex(([name]) => name === PLAYER.username) + 1;
  const played = DAYS.slice(0, gone);
  const points = played.reduce((sum, day) => sum + day.points, 0);
  const goal = (at: number) => ({ at, missing: Math.max(0, at - points) });
  const { base, prizeDays } = league.LEAGUE_CONFIG;
  const done = Math.min(gone, prizeDays);
  return {
    ...{ status: "open", serverNow: now, week, weekEndsAt: midnight, today, dayEndsAt: monday + (gone + 1) * DAY, level: LEVEL_IN_LEAGUE, bestLevel: LEVEL_IN_LEAGUE, points, bestWeek: 842 },
    standing: { place, people: GROUP.length },
    up: { ...goal(up!), isLimited: league.isLimited(GROUP.length) },
    stay: goal(down!),
    days: [
      ...played.map(({ mine, club, points: counted }, nth) => ({ day: league.dayOf(monday + nth * DAY), state: "counted" as const, points: counted, sum: { base, mine, bot: league.clubBotOf(LEVEL_IN_LEAGUE), club } })),
      { day: today, state: "open" },
      ...DAYS.slice(gone).map((_day, nth) => ({ day: league.dayOf(now + (nth + 1) * DAY), state: "ahead" as const }))
    ],
    prize: { done, days: prizeDays, earned: league.rewardOf(LEVEL_IN_LEAGUE, done), whole: league.rewardOf(LEVEL_IN_LEAGUE, prizeDays) },
    closed: null
  };
}

/** What the server says of the league to the player on that Sunday. */
function leagueAnswers(): Readonly<Record<string, unknown>> {
  const { up } = league.LEAGUE_LEVELS[LEVEL_IN_LEAGUE - 1]!;
  const { base, bestUp } = league.LEAGUE_CONFIG;
  const [today, week] = [league.dayOf(SUNDAY), league.weekOf(SUNDAY)];
  const people = GROUP.map(([name, face, sum, loadout], nth): league.LeagueRow => ({
    ...{ kind: "person", player: { u: name === PLAYER.username ? PLAYER.publicKey : keyOf(name), name, avatar: avatarOf(face) }, loadout, level: LEVEL_IN_LEAGUE, place: nth + 1, isMe: name === PLAYER.username },
    goesUp: nth < bestUp && sum >= up!,
    today: { state: name === PLAYER.username || nth % 4 === 3 ? "notPlayed" : "hidden" },
    points: sum
  }));
  // Who is measured by Epic has as many points as a day starts from, on every day, where Epic itself is the one measured.
  const bots = ([["epic", base * DAYS.length], ["hard", 716], ["medium", 583]] as const).map(([bot, sum]): league.LeagueRow => ({ kind: "bot", bot, today: { state: "hidden" }, points: sum }));
  const group: league.LeagueGroupTable = { week, today, rows: [...people, ...bots].sort((one, other) => other.points - one.points) };
  return { "/league/me": leagueWeek(SUNDAY), "/league/group": group };
}

/** The league's window, as `#league` opens it. */
async function openLeague(page: Page, size: { readonly width: number; readonly height: number }): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, STATES.notRegistered);
  await mockSocial(page);
  await serve(page, answers(leagueAnswers()));
  await page.goto("/#league");
  await expect(page.locator(".lgRows > .lgRow")).toHaveCount(GROUP.length + 3);
  await expect(page.locator(".lgRow[aria-current] img").first()).not.toHaveJSProperty("naturalWidth", 0);
  // The button that has the focus as the window opens shows it.
  await page.locator(".lgHead button").first().blur();
}

test("the weekly league: its window on a Sunday, with the levels, the week and the group (league)", async ({ page }) => {
  await openLeague(page, WIDE);
  await settle(page);
  await page.screenshot({ path: `${dir}/league.png`, caret: "initial" });
});

/** The league's table in the player's turn, with a tile of a bot to follow. */
test("README: a table of the weekly league, with the round, the group and the first of the week under the points (league-table)", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  await mockSocial(page);
  await serve(page, answers(leagueAnswers()));
  const [points, bids, won, hands] = [[40, 25, 30, 15], [2, 1, 3, 1], [1, 1, 0, 0], [5, 5, 4, 4]] as const;
  const frame = tableFrame({
    ...{ phase: "playing", currentRound: 4, currentPlayerIndex: 0, turnId: "t1", trickLeaderIndex: 2, requiredNumber: 6, leadTile: tile([6, 4]) },
    ...{ currentTrick: [{ playerIndex: 2, tile: tile([6, 4]), declaredNumber: 6 }, { playerIndex: 3, tile: tile([6, 3]) }], completedTricks: [TRICK_BEFORE, TRICK_BEFORE], trickWinners: [0, 1], eventSeq: 9 },
    hand: ([[6, 2], [5, 4], [4, 1], [2, 0], [4, 3]] as const).map(tile),
    players: leagueView().players.map((player, seat) => ({ ...player, totalScore: points[seat]!, bid: bids[seat]!, tricksWon: won[seat]!, handCount: hands[seat]! }))
  });
  const dayEndsAt = WEDNESDAY + DAY / 2;
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) =>
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") ws.send(JSON.stringify({ type: "PONG", clientTime, serverNow: WEDNESDAY }));
        if (type === "HELLO") ws.send(JSON.stringify({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: WEDNESDAY }));
        if (type === "LEAGUE_OPEN") ws.send(JSON.stringify({ ...frame, serverNow: WEDNESDAY, dayEndsAt }));
      })
  );
  await page.addInitScript((endsAt) => sessionStorage.setItem("domino-poker-screen", `league-table ${endsAt}`), dayEndsAt);
  await page.goto("/");
  await expect(page.locator(".humanTileButton")).toHaveCount(5);
  await expect(page.locator(".aroundName")).toHaveCount(3);
  await settle(page);
  await page.screenshot({ path: `${dir}/league-table.png` });
});

test("the Weekly Cup: its lobby as a guest finds it", async ({ page }) => {
  // Two columns wide: the sharing image has the cup's emblem beside them (`CUP_ARENA` in the script).
  await lobby(page, { width: 860, height: SHARE.height }, "guest");
  await page.locator("[data-cup-branch]:visible").click();
  await page.locator(".cupYou").waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/cup-arena-share.png` });
});

test("the Boss Arena", async ({ page }) => {
  await page.setViewportSize(ARENA);
  await mockCup(page, STATES.notRegistered);
  await serve(page, answers({ "/weekly/tasks": weeklyTasks({ boss30: { progress: 1, claimable: true } }), "/sp/boss-ticket": { open: null, points: 4 } }));
  await page.goto("/");
  await page.locator("[data-boss-branch]:visible").click();
  // The two challenges and the two tickets.
  await expect(page.locator(".bossChallenge")).toHaveCount(4);
  await settle(page);
  await page.screenshot({ path: `${dir}/boss-arena.png` });
});

test("the Store: the collection of the season", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  await serve(page, answers());
  await page.goto("/");
  await page.locator(".lobbyStoreButton").click();
  const store = page.locator(".storeDialog");
  await store.getByRole("tab", { name: "Club", exact: true }).click();
  await expect(store.locator(".club .shopCard")).toHaveCount(4);
  await settle(page);
  await page.screenshot({ path: `${dir}/store-season.png` });
});

test("an online table: gifts by the players, and the window one is chosen in", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "public-shots"));
  const people = [
    { publicKey: PLAYER.publicKey, avatar: "avatar-01", loadout: { frame: "frame.gold-casino", title: "title.cool-head" }, gift: { giftId: "gift.crown", count: 2 } },
    { publicKey: keyOf("Janis"), avatar: "avatar-05", loadout: { frame: "frame.royal-velvet", title: "title.night-owl" }, gift: { giftId: "gift.rose", count: 1 } },
    { publicKey: keyOf("Aleks77"), avatar: "avatar-07", loadout: { title: "title.bluff-artist" }, gift: { giftId: "gift.champagne", count: 3 } },
    { publicKey: keyOf("Cids"), avatar: "avatar-12", loadout: { frame: "frame.gold-casino", plate: "plate.gold", title: "title.table-legend" }, gift: { giftId: "gift.watch", count: 1 } }
  ] as const;
  await openRoomTable(page, { done: 0, trick: [[6, 4], [6, 2], [6, 3]], first: 1, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 0 }, [], answers(), people);
  await expect(page.locator(".giftIcon")).toHaveCount(4);
  await page.locator('.openPlayer[aria-label*="Cids"]').filter({ visible: true }).first().click();
  await page.locator(".giftOpen").click();
  await page.locator('.giftDialog [data-gift="gift.truffles"]').click();
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/table-gifts.png` });
});

// From here on README's own pictures: each has the name of its file in `Screenshots/`.

/** The wheel with all the games round it, as large as a computer shows it. */
const FULL = { width: 1920, height: 1080 } as const;

/** Opens the lobby in the look of a season or of the Cave, which its owner wears; `earned`: what they have. */
async function wearLook(page: Page, season: SceneLook, size: { readonly width: number; readonly height: number }): Promise<void> {
  const theme = `reward.theme.${season}`;
  await page.setViewportSize(size);
  await page.addInitScript((id) => {
    localStorage.setItem("domino-poker-theme", id);
    localStorage.setItem("domino-poker-auth-token", "public-shots");
  }, season);
  await mockCup(page, STATES.notRegistered);
  await serve(page, answers({ "/store/loadout": worn({ theme }), "/profile/me": { publicStats: true, showcase: null, earned: [theme] } }));
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").waitFor();
  await expect(page.locator("html")).toHaveAttribute("data-theme", season);
}

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 })));

  test.describe("near", () => {
    test.use({ deviceScaleFactor: 1.25 });

    // Shown beside a link, small and in every language: the crystal alone with its bonuses round it, without a word. The light of its
    // growth lies over the hall.
    test("Teams: the crystal has grown to its last level (teams-share)", async ({ page }) => {
      const level = CRYSTAL_LEVELS.length;
      // Without the season's snow: half a flake at the edge would look like a fault.
      await page.addInitScript(() => localStorage.setItem("domino-poker-seasons", "off"));
      const grown: MyTeam = { ...TEAM, level, crystal: { invested: costOf(level), playedDays: 300, isOpen: true, knownLevel: level - 1, paid: null } };
      await openHall(page, SHARE, { "/teams/mine": grown, "/teams/seen": { read: true }, "/parcels": { parcels: [] } });
      await page.addStyleTag({ content: ".tmHead, .tmCorner, .tmTeam, .tmChat, .tmFoot, .cupPanel::before, .cupPanel::after { visibility: hidden }" });
      // They are said once the film is calm.
      await expect(page.locator(".tmGrown > p")).toHaveCount(1, { timeout: 20_000 });
      await page.waitForTimeout(500);
      const { x, width } = (await page.locator(".tmCrystal").boundingBox())!;
      const clip = { width: SHARE.width / 1.25, height: SHARE.height / 1.25 };
      await page.screenshot({ path: `${dir}/teams-share.png`, clip: { x: x + width / 2 - clip.width / 2, y: 74, ...clip } });
    });
  });

  test.describe("nearer", () => {
    test.use({ deviceScaleFactor: 2 });

    // Shown beside a link, small and in every language: the stairs of the levels alone, without a word.
    test("the weekly league: the stairs of its levels, with the light on the player's own (league-share)", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("domino-poker-seasons", "off"));
      // So wide and so high that the stairs fill the picture, with a little air over the highest tile.
      await openLeague(page, { width: 1240, height: 717 });
      await page.addStyleTag({ content: ".lgStanding { visibility: hidden }" });
      await settle(page);
      const { x, y, width, height } = (await page.locator(".lgStairs").boundingBox())!;
      const high = (width * SHARE.height) / SHARE.width;
      await page.screenshot({ path: `${dir}/league-share.png`, caret: "initial", clip: { x, y: y + height - high, width, height: high } });
    });
  });

  // The crest is on the marble, and so is the name.
  test("Teams: the moment a team is founded (teams-founding)", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await mockCup(page, STATES.notRegistered);
    await mockSocial(page);
    const { name: called, tag, crest, teamId } = TEAM;
    const said: Record<string, unknown> = answers({
      "/auth/me": { user: PLAYER, stats: { wins: 34, losses: 51, gamesPlayed: 85 }, rankBadge: null, balance: TEAM_PRICE + BALANCE },
      "/teams/mine": outside(),
      "/teams/list": { teams: [], isAnyTeam: false, joinAnotherFrom: null },
      "/teams/free": { name: "free", tag: "free" }
    });
    await serve(page, said);
    await page.route("**/teams/create", (route) => {
      said["/teams/mine"] = { ...TEAM, level: 0, crystal: { invested: 0, playedDays: 0, isOpen: true, knownLevel: 0, paid: null }, members: OWLS.slice(0, 1), requests: [], nextLeader: null } satisfies MyTeam;
      return route.fulfill({ headers: CORS, body: route.request().method() === "OPTIONS" ? "" : JSON.stringify({ teamId, balance: BALANCE, isNew: true }) });
    });
    // The scene is played on a computer without a graphics card too: the page's clock waits for it.
    await page.addInitScript((draft) => {
      sessionStorage.setItem("domino-poker-draft:new-team", draft);
      // Half a snowflake at the edge would look like a fault.
      localStorage.setItem("domino-poker-seasons", "off");
      const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, how?: object) => RenderingContext | null;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, how?: object) {
        return get.call(this, kind, kind === "webgl2" ? { ...how, failIfMajorPerformanceCaveat: false } : how);
      } as typeof HTMLCanvasElement.prototype.getContext;
    }, JSON.stringify({ text: JSON.stringify({ name: called, tag, crest }), sent: null }));
    await page.goto("/#teams");
    const [making, asking] = [page.locator(".tmNew"), page.getByRole("dialog").locator(".tmGo .uiButton")];
    await pressUntil(page.locator(".tmFounding > .uiButton"), making);
    await expect(page.locator(".tmStage .tmCrestArt > canvas[data-state=comes]")).toHaveCount(1);
    await pressUntil(making.locator("footer .tmMain"), asking);
    // The scene is made ready behind the window that asks.
    await page.waitForTimeout(5_000);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await asking.click();
    await expect(making).toHaveAttribute("data-scene", "pays");
    await page.clock.runFor(3_200);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${dir}/teams-founding.png` });
  });

  test("README: the lobby in winter, where snow falls", async ({ page }) => {
    await wearLook(page, "winter", WIDE);
    await settle(page);
    await page.waitForTimeout(12_000);
    await page.screenshot({ path: `${dir}/season-winter-lobby.png` });
  });
});

for (const season of ["spring", "summer", "autumn"] as const) {
  test(`README: a table in ${season}`, async ({ page }) => {
    await wearLook(page, season, WIDE);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("dialog", { name: /How many tricks/iu }).waitFor();
    await settle(page);
    await page.screenshot({ path: `${dir}/season-${season}-table.png` });
  });
}

/** What the crystal of the Owls has opened by its last level, on two of them who sit at a table; the other two are of no team. */
const OWL_LOOK: PublicLoadout = { crest: { code: TEAM.crest!, setting: crestSetting(CRYSTAL_LEVELS.length) }, frame: "reward.frame.living", plate: "reward.plate.crystal", medallion: "reward.emblem.crest-hologram", back: "reward.back.frozen-crest", material: "reward.mat.living-crystal" };
const AT_TABLE: readonly PublicLoadout[] = [OWL_LOOK, OWL_LOOK, { frame: "frame.bronze-laurels" }, { title: "title.table-legend" }];

/** The player begins the third trick: nothing lies over the hologram. A tile of the third player is open to the team. */
function inTheCave(): Game {
  for (let seed = 0; ; seed += 1) {
    let state = dealt({ seed: `cave-${seed}` });
    while (state.coreState.completedTricks.length < 2) state = playsAny(state);
    if (state.coreState.currentPlayerIndex === OPENER) return opens(state, 2);
  }
}

test("README: a table in Crystal Cave, with what the crystal of a team opens (crystal-cave-table)", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.addInitScript(() => {
    localStorage.setItem("domino-poker-auth-token", "public-shots");
    localStorage.setItem("domino-poker-theme", "crystal-cave");
  });
  const game = inTheCave();
  const dealtNow = roomSnapshot(game, OPENER);
  // Later in a match, and with time left.
  const snapshot = { ...dealtNow, currentRound: 4, totalRounds: 7, deadlineAt: Date.now() + 14_000, players: dealtNow.players.map((player, seat) => ({ ...player, totalScore: [70, 45, 55, 30][seat]! })) };
  const look = { ...OWL_LOOK, theme: "reward.theme.crystal-cave" };
  const table = await openRoomTable(
    page,
    { done: 0, trick: [], hand: snapshot.hand.map(({ side1, side2 }) => [side1, side2] as const), turn: 1 },
    [],
    answers({ "/store/owned": { owned: ["reward.eye.crystal"] }, "/store/loadout": { loadout: look, public: look, saved: true } }),
    FOUR.map((name, seat) => ({ publicKey: seat === 0 ? PLAYER.publicKey : keyOf(name), avatar: avatarOf([1, 17, 7, 12][seat]!), loadout: AT_TABLE[seat]! }))
  );
  await serve(page, {});
  table.tell({ type: "STATE_SNAPSHOT", roomId: "r1", seq: 10, serverNow: Date.now(), snapshot } as unknown as ServerEvent);
  await expect(page.locator(".crestHologram")).toBeVisible();
  await expect(page.locator(".eyedTile")).toHaveCount(1);
  await page.waitForTimeout(3_000);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.screenshot({ path: `${dir}/crystal-cave-table.png` });
});

test("README: the lobby in Crystal Cave (crystal-cave-lobby)", async ({ page }) => {
  await wearLook(page, "crystal-cave", WIDE);
  await settle(page);
  await page.screenshot({ path: `${dir}/crystal-cave-lobby.png` });
});

test("README: the Store's other tabs, each with something chosen in it", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  const { season, seasonEndsAt } = answers()["/store/owned"] as { season: string; seasonEndsAt: number };
  await serve(page, answers({
    "/auth/me": { user: PLAYER, stats: { wins: 34, losses: 51, gamesPlayed: 85 }, rankBadge: null, balance: 2_345_000 },
    "/store/owned": { owned: ["frame.bronze-laurels"], season, seasonEndsAt, serverNow: WINTER }
  }));
  await page.goto("/");
  await page.locator(".lobbyStoreButton").click();
  const store = page.locator(".storeDialog");
  for (const [tab, group, item, name] of [["Tiles", "Materials", "Forged Gold", "store-tiles"], ["Identity", "Frames", "Casino Gold", "store-frames"], ["Table", "Themes", "Twilight", "store-themes"]] as const) {
    await store.getByRole("tab", { name: tab, exact: true }).click();
    await store.getByRole("tab", { name: group, exact: true }).click();
    await store.locator(".shopCard").filter({ hasText: item }).first().click();
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
});

/** What the profile of a player who has the advisor's fourth level is answered: their statistics, and a finished game. */
const PLAYED = {
  "/store/owned": { owned: ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"] },
  "/store/loadout": worn({ material: "mat.jade" }),
  "/stats": {
    bidAccuracy: { met: 312, exceeded: 141, missed: 114 },
    spByDifficulty: { medium: { p1: 14, p2: 9, p3: 6, p4: 3 }, hard: { p1: 9, p2: 11, p3: 8, p4: 5 }, epic: { p1: 3, p2: 5, p3: 6, p4: 6 } },
    mpPlacement: { p1: 8, p2: 7, p3: 5, p4: 4 }
  },
  "/review/recent": { games: [{ matchId: "game", finishedAt: Date.UTC(2026, 11, 20, 18, 5), rounds: 7, placement: 1 }] },
  "/review/game": { ...exampleReview(), matchId: "game", names: ["Marta", "Ilze", null, "Aleks77"] }
};

/** The profile, at its statistics. */
async function openStatistics(page: Page): Promise<Locator> {
  await mockCup(page, STATES.notRegistered);
  await serve(page, answers(PLAYED));
  await page.goto("/");
  await page.locator(".lobbyProfile").click();
  const profile = page.locator(".authDialog");
  await profile.getByRole("tab", { name: "Statistics" }).click();
  return profile;
}

test("README: the review of a finished game by the Match Analyst", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize(WIDE);
  await (await openStatistics(page)).locator(".reviewButton").first().click();
  const review = page.locator(".reviewDialog");
  await expect(review.locator(".reviewVerdict")).toBeVisible({ timeout: 60_000 });
  await expect(review.locator(".reviewWork")).toHaveCount(0, { timeout: 120_000 });
  await settle(page);
  await page.screenshot({ path: `${dir}/match-analyst.png` });
});

test("README: the wheel with the Weekly Challenge, and then with Classic Domino on it", async ({ page }) => {
  await lobby(page, FULL);
  await settle(page);
  await page.screenshot({ path: `${dir}/weekly-challenge-lobby.png` });
  await page.locator("[data-game-branch]:visible").filter({ hasText: "Classic Domino" }).click();
  await settle(page);
  await page.screenshot({ path: `${dir}/classic-lobby.png` });
});

test("README: the Weekly Challenge, registered", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.registered);
  await serve(page, { "/switches": { off: [] }, "/league/me": leagueWeek(WEDNESDAY) });
  await page.goto("/");
  // The signs of the row at the top come before the cup lies over the lobby.
  await settle(page);
  await page.locator("[data-cup-branch]:visible").click();
  await page.locator(".cupYou").waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/weekly-challenge-arena.png` });
});

test("README: the tables of the Weekly Challenge, with the semifinals on", async ({ page }) => {
  await page.setViewportSize(WIDE);
  const view = { state: "running", now: START + 40 * 60_000, entries: 64, checkedIn: 64 } as const;
  await mockLive(page, [playedFrames({ field: 64, drawn: 2, done: 1 }, viewOf(view).cup).map((frame) => ({ ...frame, now: view.now }))]);
  await mockCup(page, { view, signedIn: true });
  await serve(page, { "/switches": { off: [] }, "/league/me": leagueWeek(view.now) });
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").click();
  await page.locator(".cupArena").getByRole("tab", { name: "Tables" }).click();
  await page.locator(".cupGridCard").first().waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/weekly-challenge-bracket.png` });
});

const FINAL = { ...KEY, stage: 2, tableNo: 1 };
/** Four people at a table of the Challenge; the last of them is away, and the autopilot plays on. */
const people = (points: readonly number[], bids: readonly number[], won: readonly number[], hands: readonly number[]) =>
  seatsOf({
    0: { publicKey: PLAYER.publicKey, avatar: PLAYER.avatar, points: points[0]!, bid: bids[0]!, tricksWon: won[0]!, handCount: hands[0]! },
    1: { kind: "user", publicKey: keyOf("u-ilze"), displayName: "Ilze", avatar: "avatar-05", control: "player", presence: "online", patron: true, points: points[1]!, bid: bids[1]!, tricksWon: won[1]!, handCount: hands[1]! } as never,
    2: { points: points[2]!, bid: bids[2]!, tricksWon: won[2]!, handCount: hands[2]! },
    3: { control: "autopilot", points: points[3]!, bid: bids[3]!, tricksWon: won[3]!, handCount: hands[3]! }
  });
const tile = ([side1, side2]: readonly [number, number]) => ({ side1, side2 });
/** The heats of a field of 64 with the player at a table of theirs, some tables done, and the three who play best so far. */
function heats(): ReturnType<typeof playedFrames> {
  const { view } = STATES.playing;
  const best = ([["Nora", 32, 0.4], ["Ilze", 5, 0.9], ["Tuisku", 35, 1.6]] as const).map(([n, face, lost]) => ({ u: keyOf(n), n, a: avatarOf(face), lost }));
  const me = { status: { phase: "running", player: "playing" }, account: viewOf(view).me, seat: { stage: KEY.stage, tableNo: KEY.tableNo, seat: 0, control: "player", race: null } };
  const frames = playedFrames({ field: 64, drawn: 1, done: 5 }, viewOf(view).cup, KEY.cupId).map((frame) => (frame.topic === "summary" ? { ...frame, data: { ...(frame.data as object), played: { ...(frame.data as { played: object }).played, best } } } : frame));
  return [...frames, { type: "CUP_SNAPSHOT", topic: "me", v: 1, now: view.now, data: me }];
}
const TRICK_BEFORE = ([[1, 1], [5, 1], [2, 1], [3, 1]] as const).map((sides, playerIndex) => ({ playerIndex, tile: tile(sides) }));

for (const [name, key, frame] of [
  [
    "weekly-challenge-table",
    KEY,
    {
      seats: people([45, 30, 25, 10], [2, 1, 3, 1], [1, 1, 0, 0], [5, 5, 4, 4]),
      game: { phase: "playing", currentRound: 5, currentPlayerIndex: 0, turnId: "t1", deadlineAt: 1_022_000, trickLeaderIndex: 2, requiredNumber: 6, leadTile: tile([6, 4]), currentTrick: [{ playerIndex: 2, tile: tile([6, 4]), declaredNumber: 6 }, { playerIndex: 3, tile: tile([6, 3]) }], completedTricks: [TRICK_BEFORE, TRICK_BEFORE], trickWinners: [0, 1], eventSeq: 9 },
      // Two tricks are over.
      hand: ([[6, 2], [5, 4], [4, 1], [2, 0], [4, 3]] as const).map(tile)
    }
  ],
  [
    "weekly-challenge-final",
    FINAL,
    {
      key: FINAL,
      moment: { kind: "over" },
      seats: people([745, 620, 485, 340], [2, 1, 3, 1], [3, 1, 2, 1], [0, 0, 0, 0]),
      game: { phase: "gameEnd", currentRound: 40, totalRounds: 40, eventSeq: 9 },
      hand: [],
      result: {
        ranking: ([[PLAYER.publicKey, 745], [keyOf("u-ilze"), 620], [keyOf("u-aleks"), 485], [keyOf("u-cids"), 340]] as const).map(([publicKey, points], seat) => ({ kind: "user", seat, points, exactBids: 20 - 3 * seat, lastRoundPoints: 15 - seat, publicKey, place: seat + 1 })) as never
      }
    }
  ]
] as const satisfies readonly (readonly [string, typeof KEY, SeatFrameInput])[]) {
  test(`README: ${name}`, async ({ page }) => {
    await page.setViewportSize(WIDE);
    await mockCup(page, STATES.playing);
    await serve(page, answers());
    const told = key === FINAL ? [] : heats();
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) =>
        ws.onMessage((data) => {
          const send = (message: object): void => ws.send(JSON.stringify(message));
          const { type, clientTime, topics = [] } = JSON.parse(String(data)) as { type: string; clientTime?: number; topics?: string[] };
          if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
          for (const topic of topics) send(told.find((one) => one.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
          if (type !== "HELLO") return;
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          // Nobody is brought to a table whose match is over: they were at it when it ended.
          const { moment, result, ...onTheWay } = frame as SeatFrameInput;
          send(seatFrame(onTheWay));
          send(chatHistory([{ id: "c1", at: WEDNESDAY, text: "Good luck everyone!" }], key));
          if (moment !== undefined && result !== undefined) setTimeout(() => send(seatFrame({ ...onTheWay, moment, result, v: 11 })), 1_500);
        })
    );
    await page.goto("/");
    await page.locator(name.endsWith("final") ? ".cupTableEnd" : ".humanTileButton").first().waitFor();
    if (key !== FINAL) await expect(page.locator(".aroundName")).toHaveCount(3);
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png` });
  });
}

test("README: the multiplayer lobby, with rooms and a chat", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  const now = Date.now();
  const room = (host: string, more: object) => ({ id: host, code: "ABC234", visibility: "public", isPrivate: false, status: "WAITING", seatsTotal: 4, seatsFilled: 2, hostDisplayId: host, createdAt: now, expiresAt: now + 540_000, numberOfRounds: 7, entryFee: 0, ...more });
  const said = ([["Ilze", "Hello! One seat left in my room."], ["Aleks77", "Good luck everyone!"], ["Nora", "Who is in for 14 rounds?"], ["Marta", "Me, give me a minute."]] as const).map(([name, text], nth) => ({ id: `m${nth}`, authorDisplayId: name, text, serverNow: now - 60_000 * (4 - nth), publicKey: keyOf(name) }));
  await playServer(page, { size: { width: 1860, height: 985 } }, (type) =>
    type !== "HELLO"
      ? []
      : [
          { type: "LOBBY_STATE", onlineCount: 9, rooms: [room("Ilze", { seatsFilled: 3 }), room("Aleks77", { numberOfRounds: 14, entryFee: 500 }), room("Cids", { visibility: "private", isPrivate: true })] },
          { type: "CHAT_HISTORY", messages: said }
        ]
  );
  await page.goto("/");
  await page.locator(".mpColumn").first().waitFor();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `${dir}/multiplayer-lobby.png` });
});

/** Friends by invented names, each with a face of their own and where they are; `undefined`: not online. */
const FRIENDS = ([
  ["Aleks77", 7, { kind: "poker", state: "waiting", taken: 2, seats: 4, join: { roomId: "room-1", fee: 0 } }],
  ["Ilze", 17, { kind: "fives", state: "waiting", taken: 3, seats: 4, join: { roomId: "room-2", fee: 500 } }],
  ["Marcin", 12, { kind: "classic", state: "playing" }],
  ["Nora", 32, { kind: "private" }],
  ["Tuisku", 35, null],
  ["Lina", 36, undefined],
  ["Viktor", 14, undefined]
] as const satisfies readonly (readonly [string, number, social.Place | null | undefined])[]).map(([name, face, place]) => ({ person: { u: keyOf(name), name, avatar: avatarOf(face) }, place }));
const [ASKS, ...INVITED] = ([["Kestrel", 11], ["Bram", 34], ["Nadia", 15]] as const).map(([name, face]) => ({ u: keyOf(name), name, avatar: avatarOf(face) }));

/** The social line of a player with these friends. */
const withFriends = (page: Page) => mockSocial(page, { online: FRIENDS.flatMap(({ person: { u }, place }) => (place === undefined ? [] : [{ u, friend: true, online: true, place }])) });

/** What Ilze has written in her own language, with its translation, and who else has written or sat at the player's table today. */
const LETTERS = (() => {
  const letters = ([
    [95, false, "Sveika! Paldies par spēli, pēdējais stiķis bija skaists."],
    [88, true, "Thank you! I was sure you had no trump left."],
    [84, false, "Man bija palicis viens."],
    [21, false, "Vai šovakar uzspēlēsim vēlreiz? Pēc astoņiem esmu brīva."],
    [12, true, "With pleasure. I will open a table at eight and call you."],
    [4, false, "👍"]
  ] as const).map(([minutes, mine, text], nth): social.Letter => ({ seq: nth + 1, at: WEDNESDAY - minutes * 60_000, mine, text }));
  const talkWith = (name: string, last: social.ThreadRow["last"], unread = 0, state: social.ThreadRow["state"] = "open"): social.ThreadRow => ({ id: `talk-${name}`, with: [...FRIENDS.map(({ person }) => person), ASKS!, ...INVITED].find((each) => each.name === name)!, state, last, unread, readSeq: 1 });
  const lastOf = (minutes: number, mine: boolean, text: string): social.ThreadRow["last"] => ({ at: WEDNESDAY - minutes * 60_000, mine, text });
  const ilze = { ...talkWith("Ilze", letters.at(-1)!), readSeq: letters.length };
  const list: Letters = {
    requests: [talkWith("Kestrel", lastOf(36, false, "Good game! Shall we play again on Saturday?"), 1, "asks")],
    threads: [ilze, talkWith("Aleks77", lastOf(52, false, "There is a free seat at my table"), 2), talkWith("Nora", lastOf(26 * 60, true, "See you in the league tomorrow")), talkWith("Viktor", lastOf(3 * 24 * 60, false, "Thank you for the espresso!"))],
    from: "all"
  };
  return {
    "/letters": list,
    "/letters/met": { met: INVITED } satisfies MetToday,
    [`/letters/with/${keyOf("Ilze")}`]: { thread: ilze, letters, may: "open" } satisfies Talk,
    "/letters/read": { thread: ilze },
    "/letters/translate": { translatedText: "Shall we play again tonight? I am free after eight." }
  };
})();

test("README: the tab Letters, with a talk of two friends, one letter of it translated (letters)", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  await withFriends(page);
  const friends: FriendLists = { friends: FRIENDS.map(({ person }) => person), asked: [], asking: [], blocked: [], code: "K7QM2X" };
  await serve(page, answers({ "/friends": friends, "/friends/invited": { invited: [], played: 0, own: null }, ...LETTERS }));
  await page.goto("/");
  await friendsOf(page).click();
  const window = page.locator(".friendsDialog");
  await window.getByRole("tab", { name: "Letters" }).click();
  await window.locator(".ltThread").filter({ hasText: "Ilze" }).click();
  await window.locator(".ltTalk [data-seq='4'] .mpChatTranslateButton").click();
  await expect(window.locator(".mpChatTranslation")).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${dir}/letters.png` });
});

test("README: the window Friends of who came by a friend's link and invites friends in turn, with every amount", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  await withFriends(page);
  const lists: FriendLists = { friends: FRIENDS.map(({ person }) => person), asked: [], asking: [ASKS!], blocked: [], code: "K7QM2X" };
  const [near, far] = INVITED;
  const invited: InvitedFriends = { invited: [{ player: near!, games: 4, days: 2, online: true, state: "plays" }, { player: far!, games: 1, days: 1, online: false, state: "plays" }], played: 1, own: { games: 3, days: 2, online: true } };
  // Who has still to play for the bonus has played no more than that.
  const newcomer = { user: PLAYER, stats: { wins: 1, losses: 2, gamesPlayed: 3 }, rankBadge: null, balance: 12_400 };
  await serve(page, answers({ "/auth/me": newcomer, "/teams/mine": outside(), "/friends": lists, "/friends/invited": invited, ...LETTERS }));
  await page.goto("/");
  await friendsOf(page).click();
  const friends = page.locator(".friendsDialog");
  // The friends, who asks, and the two who came by the link.
  await expect(friends.locator(".personRow")).toHaveCount(FRIENDS.length + 3);
  await settle(page);
  await page.screenshot({ path: `${dir}/friends.png` });
});

/** How the league knows the player, who has been at the top: their level, and the rating after each of the last twelve weeks. */
const LEAGUE_CARD: league.LeaguePlayerCard = {
  league: { level: 9, bestLevel: 10 },
  rating: { now: 1_184, weeks: [1_012, 1_030, 1_024, 1_051, 1_078, 1_070, 1_102, 1_131, 1_124, 1_156, 1_168, 1_184].map((rating, nth) => ({ week: league.weekOf(WEDNESDAY - (12 - nth) * 7 * DAY), rating })) }
};

/** The best of the site, by invented names: what each has won and lost, and the badge that gives. */
const RANKED = [["ShadowFox", 12, 2], ["LunaVega", 14, 3], ["MaxThunder", 16, 4], ["DariusElm", 12, 3], ["PixelMaya", 14, 4], ["NoraKvist", 9, 3], ["OttoBrandt", 7, 3], ["KiraNovak", 9, 4], ["LeoFalcone", 11, 5], ["ZaraHolt", 13, 6], ["RhysMorgan", 11, 6], ["EvaCastellano", 9, 5]] as const;

/** The week of the Analyst, by the same names and the player's: how many rounds of each were judged, and the points lost in one. */
const JUDGED = ([["LunaVega", 5, 112, 3.4], ["NoraKvist", 13, 84, 3.9], ["OttoBrandt", 7, 147, 4.2], ["Marta", 1, 63, 4.6], ["ShadowFox", 2, 98, 5.1], ["KiraNovak", 9, 56, 5.5], ["PixelMaya", 10, 77, 6.2], ["RhysMorgan", 12, 42, 6.8], ["ZaraHolt", 14, 91, 7.3], ["LeoFalcone", 4, 38, 8.1]] as const).map(([username, face, rounds, score], nth) => ({ place: nth + 1, publicKey: username === PLAYER.username ? PLAYER.publicKey : keyOf(username), username, avatar: avatarOf(face), rounds, score }));
const ANALYST_WEEK: AnalystWeek = {
  ...{ shown: "this", week: league.weekOf(WEDNESDAY), endsAt: Date.UTC(2026, 11, 21), serverNow: WEDNESDAY, isFinal: false, isPaused: false, leastRounds: ANALYST_CONFIG.leastRounds },
  top: JUDGED,
  winners: [JUDGED[1]!, JUDGED[4]!, JUDGED[0]!].map((row, nth) => ({ ...row, place: nth + 1 })),
  me: { status: "listed", row: JUDGED.find(({ publicKey }) => publicKey === PLAYER.publicKey)! }
};

/** The teams by invented names, the player's among them: the parts of each crest, the level, the members, the rating, and the place of Monday. */
const RATED = ([
  ["Iron Lions", "IRON", ["round", "chevron", "lion", "sapphire", "silver", "silver"], 27, 10, 1_242, 1],
  [TEAM.name, TEAM.tag, TEAM.crest, TEAM.level, TEAM.members.length, 1_231, 3],
  ["Red Dragons", "RED", ["kite", "stripes", "dragon", "ruby", "gold", "copper"], 24, 9, 1_226, 2],
  ["Night Wolves", "WOLF", ["hexagon", "bend", "wolf", "midnight", "silver", "obsidian"], 19, 10, 1_187, 4],
  ["Phoenix Rising", "PHX", ["french", "rays", "phoenix", "copper", "gold", "gold"], 16, 7, 1_164, 6],
  ["Clover Club", "LUCK", ["spanish", "quarterly", "clover", "emerald", "ivory", "malachite"], 14, 8, 1_139, 5],
  ["Deep Blue", "DEEP", ["banner", "per-fess", "shark", "turquoise", "midnight", "silver"], 11, 6, 1_102, 7],
  ["Seven Ravens", "RVN", ["heater", "per-pale", "raven", "amethyst", "black", "gold"], 9, 5, 1_078, null],
  ["Lightning Six", "SIX", ["lozenge", "cross", "lightning", "black", "gold", "copper"], 6, 4, 1_021, 8]
] as const).map(([name, tag, crest, level, members, rating, rank]) => ({ teamId: tag === TEAM.tag ? TEAM.teamId : `team-${tag}`, name, tag, crest: typeof crest === "string" ? crest : crestOf(crest!), level, members, rating, rank }));
function crestOf([shield, pattern, figure, ground, accent, frame]: readonly [CrestDesign["shield"], CrestDesign["pattern"], CrestDesign["figure"], CrestDesign["ground"], CrestDesign["accent"], CrestDesign["frame"]]): string {
  return crestCode({ shield, pattern, figure, ground, accent, frame });
}
const TEAM_TABLE: TeamTable = { teams: RATED, own: { ...RATED[1]!, place: 2 } };

test.describe("windows, twice as sharp", () => {
  test.use({ deviceScaleFactor: 2 });

  /** The window with a little of what is round it, once it has come to rest. */
  async function windowOf(page: Page, part: string, name: string): Promise<void> {
    await page.locator(part).waitFor();
    await page.waitForTimeout(1_000);
    const { x, y, width, height } = (await page.locator(part).boundingBox())!;
    await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: x - 6, y: y - 6, width: width + 12, height: height + 12 } });
  }

  test("README: the leaderboard's tabs Analyst and Teams (leaderboard-analyst, leaderboard-teams)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockCup(page, STATES.notRegistered);
    await serve(page, answers({ "/auth/leaderboard": { entries: [], me: { status: "unranked", gamesPlayed: 0 }, minGames: 10 }, "/review/week": ANALYST_WEEK, "/teams/table": TEAM_TABLE }));
    await page.goto("/");
    await page.locator(".lobbyLeaderboardButton").click();
    const window = page.locator(".leaderboardDialog");
    for (const [tab, name, rows] of [["Analyst", "leaderboard-analyst", JUDGED.length], ["Teams", "leaderboard-teams", RATED.length]] as const) {
      await window.getByRole("tab", { name: tab, exact: true }).click();
      await expect(window.locator(".leaderboardTable .leaderboardRow:not(.leaderboardHead)")).toHaveCount(rows);
      await settle(page);
      await windowOf(page, ".leaderboardDialog", name);
    }
  });

  test("README: the leaderboard, the settings and the rules", async ({ page }) => {
    const entries = RANKED.map(([username, wins, losses], nth) => ({ rank: nth + 1, publicKey: keyOf(username), username, avatar: avatarOf(nth + 1), wins, losses, gamesPlayed: wins + losses, winRate: wins / (wins + losses), language: "en" }));
    await mockCup(page, STATES.guest);
    await serve(page, { "/auth/leaderboard": { entries, me: { status: "anonymous" }, minGames: 10 }, "/review/week": { ...ANALYST_WEEK, me: null }, "/teams/table": { ...TEAM_TABLE, own: null } });
    // The settings are seen as far as the switch for the notices of a team.
    for (const [button, part, name, height] of [[".lobbyLeaderboardButton", ".leaderboardDialog", "leaderboard", 800], [".lobbySettingsButton", ".settingsDialog", "settings", 836], [".lobbyHelpButton", ".rulesDialog", "rules-singleplayer", 800]] as const) {
      await page.setViewportSize({ width: 1280, height });
      await page.goto("/");
      await page.locator(button).click();
      if (name === "leaderboard") await expect(page.locator(part)).toContainText("EvaCastellano");
      await windowOf(page, part, name);
    }
  });

  test("README: the profile, with the pictures to choose from, and the statistics", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const profile = await openStatistics(page);
    await windowOf(page, ".authDialog", "statistics");
    await profile.getByRole("tab", { name: "Profile" }).click();
    await windowOf(page, ".authDialog", "profile-avatars");
  });

  test("README: the player's own card, with every trophy", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockCup(page, STATES.notRegistered);
    const loadout = { frame: "frame.royal-velvet", title: "title.trump-hunter", plate: "plate.gold", banner: "banner.highroller" };
    await serve(page, answers({
      "/store/owned": { owned: Object.values(loadout) },
      "/store/loadout": worn(loadout),
      "/friends": { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" },
      "/profile/me": { publicStats: true, showcase: null, earned: TROPHY_IDS },
      [`/league/player/${PLAYER.publicKey}`]: LEAGUE_CARD,
      [`/profile/${PLAYER.publicKey}`]: { username: PLAYER.username, avatar: PLAYER.avatar, loadout, trophies: TROPHY_IDS, patron: true, team: { name: TEAM.name, tag: TEAM.tag, crest: TEAM.crest }, stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 } }
    }));
    await page.goto("/");
    await page.locator(".lobbyProfile").click();
    await page.getByRole("button", { name: "My player card" }).click();
    await expect(page.locator(".playerCard")).toHaveAttribute("aria-busy", "false");
    await settle(page);
    await windowOf(page, ".playerCardDialog", "player-card");
  });

  test("README: the rules of the game with people", async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await playServer(page, { size: { width: 1280, height: 800 } }, (type) => (type === "HELLO" ? [{ type: "LOBBY_STATE", rooms: [], onlineCount: 9 }] : []));
    await page.goto("/");
    await page.locator(".mpHelpButton").click();
    await windowOf(page, ".rulesDialog", "rules-multiplayer");
  });
});
