import { dayDeal } from "@domino-poker/core/pyramid";
import { crestCode, CREST_SIZES, parseCrest, seasonAt, TREE_STEPS, TROPHY_IDS, type DailyRewards, type FriendLists, type InvitedFriends, type KeptChat, type PyramidDay, type social } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { chatHistory, KEY, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { keyOf } from "../../apps/web/test/publicKey";
import { asLeader } from "../../apps/web/test/teams/answers";
import { drawCrest } from "../../apps/server/src/teams/crestImage";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, mockLive, PLAYER, START, STATES, WEDNESDAY } from "./cup-mocks";
import { playServer } from "./decor-parts";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { friendsOf } from "./lobby-parts";
import { serverPort } from "./ports";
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

/** What the server says of the player at these paths; `more` is said besides. */
function answers(more: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  const { id: season, endsAt: seasonEndsAt } = seasonAt(WINTER);
  return {
    "/auth/me": { user: PLAYER, stats: { wins: 34, losses: 51, gamesPlayed: 85 }, rankBadge: null, balance: BALANCE },
    "/store/owned": { owned: [], season, seasonEndsAt, serverNow: WINTER },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
    ...more
  };
}

/** Answers at the given paths; any other is left to the mock that lies under this one. */
async function serve(page: Page, said: Readonly<Record<string, unknown>>): Promise<void> {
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
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(600);
}

async function lobby(page: Page, size: { readonly width: number; readonly height: number }, who: "guest" | "player" = "player"): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, who === "guest" ? { view: { guest: true } } : STATES.notRegistered);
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

/** A team by an invented name, led by the player: who is in it, their face, what they wear, and how many hours ago they were here; 0: they are here now. */
const OWLS = ([
  ["Marta", 1, 0, { frame: "frame.gold-casino", title: "title.cool-head" }],
  ["Ilze", 17, 0, {}],
  ["Aleks77", 7, 0, { plate: "plate.gold" }],
  ["Nora", 32, 0, {}],
  ["Tuisku", 35, 0, { frame: "frame.royal-velvet" }],
  ["Marcin", 12, 0.5, {}],
  ["Bram", 34, 2, {}],
  ["Lina", 36, 26, {}],
  ["Viktor", 14, 50, {}]
] as const).map(([name, face, hoursAway, loadout], nth) => ({
  player: { u: nth === 0 ? PLAYER.publicKey : keyOf(name), name, avatar: avatarOf(face) },
  loadout,
  isLeader: nth === 0,
  presence: hoursAway === 0 ? ({ online: true } as const) : { online: false as const, seenAt: WEDNESDAY - hoursAway * 3_600_000 },
  canLead: nth !== 0,
  removal: nth === 0 ? null : { share: 0 }
}));
const owl = (name: string): social.Person => OWLS.find(({ player }) => player.name === name)!.player;
const ASKED = { requestId: "request-2", player: owl("Tuisku"), amount: 500_000, reason: "Same room as Nora" };
const TEAM = asLeader({
  name: "Night Owls",
  tag: "OWL",
  crest: crestCode({ shield: "heater", pattern: "rays", figure: "owl", ground: "emerald", accent: "gold", frame: "gold" }),
  bank: 6_240_000,
  members: OWLS,
  requests: [{ ...ASKED, at: WEDNESDAY - 6 * 60_000 }],
  applicants: [{ u: keyOf("Kestrel"), name: "Kestrel", avatar: avatarOf(11) }],
  nextLeader: owl("Ilze")
});
/** What was written and done today, each so many minutes ago. */
const TALK: readonly (readonly [minutes: number, line: object])[] = [
  [212, { kind: "joined", player: owl("Bram") }],
  [208, { kind: "text", author: owl("Ilze"), text: "Welcome, Bram!" }],
  [96, { kind: "deposit", player: owl("Aleks77"), amount: 750_000 }],
  [58, { kind: "text", author: owl("Ilze"), text: "Who plays tonight?" }],
  [55, { kind: "text", author: owl("Aleks77"), text: "Me. The room opens at 20:00, two seats are free." }],
  [41, { kind: "text", author: owl("Marcin"), text: "Wchodzę! Do zobaczenia o ósmej." }],
  [23, { kind: "request", player: owl("Nora"), requestId: "request-1", amount: 500_000, reason: "Room at 20:00" }],
  [21, { kind: "granted", player: owl("Nora"), by: owl("Marta"), amount: 500_000 }],
  [19, { kind: "text", author: owl("Nora"), text: "Thank you! I will bring it back with a win." }],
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

/** The hall of the team, with its crest as the server draws it. */
async function openTeams(page: Page, size: { readonly width: number; readonly height: number }): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, STATES.notRegistered);
  const online = OWLS.filter(({ player, presence }) => presence.online && player.u !== PLAYER.publicKey).map(({ player: { u } }) => ({ u, friend: false, online: true as const, place: u === keyOf("Ilze") ? ({ kind: "poker", state: "playing" } as const) : null }));
  await mockSocial(page, { online });
  await serve(page, answers({ "/teams/mine": TEAM, "/teams/chat": CHAT, "/teams/chat/read": { readSeq: CHAT.readSeq }, "/switches": { off: [] } }));
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname.startsWith("/teams/crest/"),
    async (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const pictures = await drawCrest(parseCrest(pathname.split("/").at(-1)!)!);
      await route.fulfill({ contentType: "image/webp", body: Buffer.from(pictures[CREST_SIZES.find((width) => String(width) === searchParams.get("s"))!]) });
    }
  );
  await page.goto("/#teams");
  await expect(page.locator(".teamsLayer h2")).toHaveText(TEAM.name);
  await expect(page.locator(".tmChat [data-seq]")).toHaveCount(CHAT.lines.length);
  await expect(page.locator(".tmArt > img")).toHaveJSProperty("naturalWidth", CREST_SIZES.at(-1));
  // The way out has the focus as the screen opens, and shows it.
  await page.locator(".tmCorner button").last().blur();
}

test("Teams: the screen of a team, with its bank, its people and its chat", async ({ page }) => {
  await openTeams(page, WIDE);
  await settle(page);
  await page.screenshot({ path: `${dir}/teams.png` });
});

test("Teams: the crest on its stand, with nothing before it", async ({ page }) => {
  await openTeams(page, SHARE);
  // What stands beside the hall is out of the way, equally much on either side.
  await page.addStyleTag({ content: ".tmHead, .tmCorner, .tmTeam, .tmChat, .cupPanel::before, .cupPanel::after { visibility: hidden } .tmRoom { grid-template-columns: 1fr 3fr 1fr }" });
  await settle(page);
  await page.screenshot({ path: `${dir}/teams-share.png` });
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

// From here on README's own pictures, in the shapes it has had them in: each has the name of its file in `Screenshots/`.
// Those that show a window without any of the game's signs are not here.

/** The wheel with all the games round it, as large as a computer shows it. */
const FULL = { width: 1920, height: 1080 } as const;

/** Opens the lobby in the look of a season, which its owner wears; `earned`: what they have. */
async function inSeason(page: Page, season: "winter" | "spring" | "summer" | "autumn", size: { readonly width: number; readonly height: number }): Promise<void> {
  const theme = `reward.theme.${season}`;
  await page.setViewportSize(size);
  await page.addInitScript((id) => {
    localStorage.setItem("domino-poker-theme", id);
    localStorage.setItem("domino-poker-auth-token", "public-shots");
  }, season);
  await mockCup(page, STATES.notRegistered);
  await serve(page, answers({ "/store/loadout": { loadout: { theme }, public: {}, saved: true }, "/profile/me": { publicStats: true, showcase: null, earned: [theme] } }));
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").waitFor();
  await expect(page.locator("html")).toHaveAttribute("data-theme", season);
}

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("README: the lobby in winter, where snow falls", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 }));
    await inSeason(page, "winter", WIDE);
    await settle(page);
    await page.waitForTimeout(12_000);
    await page.screenshot({ path: `${dir}/season-winter-lobby.png` });
  });
});

for (const season of ["spring", "summer", "autumn"] as const) {
  test(`README: a table in ${season}`, async ({ page }) => {
    await inSeason(page, season, WIDE);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("dialog", { name: /How many tricks/iu }).waitFor();
    await settle(page);
    await page.screenshot({ path: `${dir}/season-${season}-table.png` });
  });
}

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
  await page.goto("/");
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
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) =>
        ws.onMessage((data) => {
          const send = (message: object): void => ws.send(JSON.stringify(message));
          const { type, clientTime, topics = [] } = JSON.parse(String(data)) as { type: string; clientTime?: number; topics?: string[] };
          if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
          for (const topic of topics) send({ type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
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

test("README: the window Friends of who came by a friend's link and invites friends in turn, with every amount", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await mockCup(page, STATES.notRegistered);
  await withFriends(page);
  const lists: FriendLists = { friends: FRIENDS.map(({ person }) => person), asked: [], asking: [ASKS!], blocked: [], code: "K7QM2X" };
  const [near, far] = INVITED;
  const invited: InvitedFriends = { invited: [{ player: near!, games: 4, days: 2, online: true, state: "plays" }, { player: far!, games: 1, days: 1, online: false, state: "plays" }], played: 1, own: { games: 3, days: 2, online: true } };
  // Who has still to play for the bonus has played no more than that.
  const newcomer = { user: PLAYER, stats: { wins: 1, losses: 2, gamesPlayed: 3 }, rankBadge: null, balance: 12_400 };
  await serve(page, answers({ "/auth/me": newcomer, "/friends": lists, "/friends/invited": invited }));
  await page.goto("/");
  await friendsOf(page).click();
  const friends = page.locator(".friendsDialog");
  // The friends, who asks, and the two who came by the link.
  await expect(friends.locator(".personRow")).toHaveCount(FRIENDS.length + 3);
  await settle(page);
  await page.screenshot({ path: `${dir}/friends.png` });
});

/** The best of the site, by invented names: what each has won and lost, and the badge that gives. */
const RANKED = [["ShadowFox", 12, 2], ["LunaVega", 14, 3], ["MaxThunder", 16, 4], ["DariusElm", 12, 3], ["PixelMaya", 14, 4], ["NoraKvist", 9, 3], ["OttoBrandt", 7, 3], ["KiraNovak", 9, 4], ["LeoFalcone", 11, 5], ["ZaraHolt", 13, 6], ["RhysMorgan", 11, 6], ["EvaCastellano", 9, 5]] as const;

test.describe("windows, twice as sharp", () => {
  test.use({ deviceScaleFactor: 2 });

  /** The window with a little of what is round it, once it has come to rest. */
  async function windowOf(page: Page, part: string, name: string): Promise<void> {
    await page.locator(part).waitFor();
    await page.waitForTimeout(1_000);
    const { x, y, width, height } = (await page.locator(part).boundingBox())!;
    await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: x - 6, y: y - 6, width: width + 12, height: height + 12 } });
  }

  test("README: the leaderboard, the settings and the rules", async ({ page }) => {
    const entries = RANKED.map(([username, wins, losses], nth) => ({ rank: nth + 1, publicKey: keyOf(username), username, avatar: avatarOf(nth + 1), wins, losses, gamesPlayed: wins + losses, winRate: wins / (wins + losses), language: "en" }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockCup(page, STATES.guest);
    await serve(page, { "/auth/leaderboard": { entries, me: { status: "anonymous" }, minGames: 10 } });
    for (const [button, part, name] of [[".lobbyLeaderboardButton", ".leaderboardDialog", "leaderboard"], [".lobbySettingsButton", ".settingsDialog", "settings"], [".lobbyHelpButton", ".rulesDialog", "rules-singleplayer"]] as const) {
      await page.goto("/");
      await page.locator(button).click();
      if (name === "leaderboard") await expect(page.locator(part)).toContainText("EvaCastellano");
      await windowOf(page, part, name);
    }
  });

  test("README: the player's own card, with every trophy", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockCup(page, STATES.notRegistered);
    const loadout = { frame: "frame.royal-velvet", title: "title.trump-hunter", plate: "plate.gold", banner: "banner.highroller" };
    await serve(page, answers({
      "/store/owned": { owned: Object.values(loadout) },
      "/store/loadout": { loadout, public: loadout, saved: true },
      "/friends": { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" },
      "/profile/me": { publicStats: true, showcase: null, earned: TROPHY_IDS },
      [`/profile/${PLAYER.publicKey}`]: { username: PLAYER.username, avatar: PLAYER.avatar, loadout, trophies: TROPHY_IDS, patron: true, stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 } }
    }));
    await page.goto("/");
    await page.locator(".lobbyProfile").click();
    await page.getByRole("button", { name: "My player card" }).click();
    await page.locator(".cardHead").waitFor();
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
