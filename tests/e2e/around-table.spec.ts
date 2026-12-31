import { cup, type league } from "@domino-poker/shared";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { cupTexts } from "../../apps/web/lib/cup/texts";
import { locales } from "../../apps/web/lib/i18n";
import { leagueTexts } from "../../apps/web/lib/league/texts";
import { SCENE_LOOKS } from "../../apps/web/lib/theme";
import { playedFrames } from "../../apps/web/test/cup/played";
import { chatLine, seatFrame, seatsOf } from "../../apps/web/test/cup/table/messages";
import { viewOf } from "../../apps/web/test/cup/views";
import { groupOf, myLeague } from "../../apps/web/test/league/answers";
import { endOf, tableFrame } from "../../apps/web/test/league/leagueServer";
import { keyOf } from "../../apps/web/test/publicKey";
import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, PLAYER, STATES } from "./cup-mocks";
import { coveredBy } from "./full-tables";
import { andPicturesCome } from "./pictures-come";
import { serverPort } from "./ports";
import { readings } from "./readable";

// What goes on around the table: the panel under the table of points, at the table of the weekly league and at one of
// the Weekly Challenge. The server is the test.

const COMPUTERS = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }] as const;
const PHONE = { width: 390, height: 844 };
type Size = { readonly width: number; readonly height: number };

const HAND = [[1, 3], [1, 4], [1, 5], [1, 6], [0, 6], [1, 1], [1, 0]].map(([side1, side2]) => ({ side1: side1!, side2: side2! }));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
const HALF_A_DAY = 12 * 3_600_000;

/** The game server's socket: it welcomes the page, and `answer` says what comes after each other message of it. */
async function mockSocket(page: Page, answer: (message: { readonly type: string; readonly topics?: readonly string[] }) => readonly object[]): Promise<(message: object) => void> {
  let socket: WebSocketRoute | null = null;
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { readonly type: string; readonly clientTime?: number };
        if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        if (message.type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        answer(message).forEach(send);
      });
    }
  );
  return send;
}

async function openLeague(page: Page, size: Size, group: league.LeagueGroupTable): Promise<{ readonly tell: (message: object) => void }> {
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "league-e2e", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language: "en" },
    "/store/owned": { owned: [] },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
    "/league/me": myLeague(),
    "/league/group": group
  };
  await page.setViewportSize(size);
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, body: JSON.stringify(answer ?? {}) });
    }
  );
  const { players } = endOf(25);
  const frame = {
    ...tableFrame({ phase: "playing", currentRound: 4, turnId: "turn-9", hand: HAND, players: players.map((player, seat) => ({ ...player, bid: seat % 2, totalScore: [25, 25, 25, 50][seat]! })) }),
    serverNow: Date.now(),
    dayEndsAt: Date.now() + HALF_A_DAY
  };
  const tell = await mockSocket(page, ({ type }) => (type === "LEAGUE_OPEN" ? [frame] : []));
  await page.addInitScript((endsAt) => {
    localStorage.setItem("domino-poker-auth-token", "league-e2e");
    sessionStorage.setItem("domino-poker-screen", `league-table ${endsAt}`);
  }, Date.now() + HALF_A_DAY);
  await page.goto("/");
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(HAND.length, { timeout: 60_000 });
  return { tell };
}

const BEST: readonly cup.BestPlayer[] = [
  { u: keyOf("u-aleks"), n: "Long_Name_Of_20_Char", a: "avatar-07", lost: 0.4 },
  { u: keyOf("u-cids"), n: "Cids", a: "avatar-12", lost: 1.1 },
  { u: keyOf("u-nora"), n: "NoraBlanc", a: "avatar-21", lost: 2.3 }
];

interface CupSeen {
  readonly field: number;
  readonly done: number;
  readonly wait?: number;
  readonly best?: readonly cup.BestPlayer[] | undefined;
}
async function openCup(page: Page, size: Size, { field, done, wait = 0, best = BEST }: CupSeen): Promise<{ readonly tell: (message: object) => void }> {
  const { view } = STATES.playing;
  const summary = viewOf(view).cup;
  const key = { cupId: summary.id, stage: 0, tableNo: 1 };
  const frames = playedFrames({ field, drawn: 1, done }, summary).map((frame) => {
    const data = structuredClone(frame.data) as never;
    if (frame.topic === "summary") Object.assign((data as { played: object }).played, best.length > 0 ? { best } : {});
    if (frame.topic === "stage:0") (data as { tables: { st: string }[] }).tables.slice(done, done + wait).forEach((table) => (table.st = "wait"));
    return { ...frame, data };
  });
  const me: cup.MeTopic = { status: { phase: "running", player: "playing" } as never, account: viewOf(view).me!, seat: { stage: 0, tableNo: 1, seat: 0, control: "player", race: null } };
  await page.setViewportSize(size);
  await mockCup(page, STATES.playing);
  const seats = seatsOf({ 0: { publicKey: PLAYER.publicKey, bid: 2, points: 25, avatar: "avatar-01" }, 1: { bid: 1, points: 25 }, 2: { bid: 0, points: 25 }, 3: { bid: 1, points: 50, presence: "online" } });
  const tell = await mockSocket(page, ({ type, topics }) => {
    if (type === "HELLO") return [seatFrame({ key, serverNow: Date.now(), seats, hand: HAND, game: { phase: "playing", currentRound: 4, turnId: "t1", currentPlayerIndex: 0 } as never })];
    if (type !== "CUP_SUBSCRIBE") return [];
    return topics!.map((topic) => (topic === "me" ? { type: "CUP_SNAPSHOT", topic, v: 1, now: view.now, data: me } : (frames.find((frame) => frame.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: view.now, topic, data: null })));
  });
  await page.goto("/");
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(HAND.length, { timeout: 60_000 });
  ["Good luck!", "Have fun", "Nice hand, that was close", "gg"].forEach((text, nth) => tell(chatLine(`c${nth}`, view.now + nth, text, key)));
  return { tell };
}

const panelOf = (page: Page) => page.locator(".aroundPanel");
const countsIn = (page: Page) => panelOf(page).locator(".aroundCounts li");
const boxOf = async (part: Locator) => (await part.boundingBox())!;

/** The panel is one with the table of points over it, covers nothing of the table, and keeps every word but a long name whole. */
async function expectAtHome(page: Page): Promise<void> {
  const [points, panel] = [await boxOf(page.locator(".infoPanel").first()), await boxOf(panelOf(page))];
  expect([panel.x, panel.width]).toEqual([points.x, points.width]);
  expect(panel.y).toBeGreaterThan(points.y + points.height);
  expect(panel.y + panel.height).toBeLessThan(page.viewportSize()!.height);
  expect(await coveredBy(panelOf(page))).toEqual([]);
  expect(await cutIn(panelOf(page))).toEqual([]);
}

/** What does not fit in the panel, or touches what stands beside it. */
const cutIn = (panel: Locator): Promise<string[]> =>
  panel.evaluate((element) => {
    const { right: edge, width } = element.getBoundingClientRect();
    const scale = width / (element as HTMLElement).offsetWidth;
    const inner = edge - Number.parseFloat(getComputedStyle(element).paddingRight) * scale;
    // Lower than two lines of the smallest words in it.
    const aLine = 34 * scale;
    const rows = [...element.querySelectorAll(".infoPanelHeader, .aroundCounts, .aroundPart")].map((row) => (row.matches(".aroundPart") ? [row.querySelector("h3")!] : [...row.children]));
    return rows.flatMap((row) => {
      const boxes = row.map((part) => {
        const words = document.createRange();
        words.selectNodeContents(part);
        return words.getBoundingClientRect();
      });
      return boxes.flatMap(({ right, height }, nth) => (right > (boxes[nth + 1]?.left ?? inner) + 0.5 || height > aLine ? [`${row[nth]!.textContent}`] : []));
    });
  });

for (const size of COMPUTERS)
  test(`the league's table has the round, the points and the group in its panel (${size.width})`, async ({ page }) => {
    await openLeague(page, size, groupOf(23));
    await expect(countsIn(page)).toHaveText(["19 Played", "3 Not played"]);
    await expect(panelOf(page)).toContainText("Round 4 of 7");
    await expect(panelOf(page)).toContainText("Points today 25");
    await expect(panelOf(page).locator(".aroundName")).toHaveText(["NoraBlanc", "Long_Name_Of_20_Char", "TileWhisperer"]);
    await expect(page.locator(".cupTablePill")).toHaveCount(0);
    await expectAtHome(page);
  });

test("in every language the words of the panel stand whole in their rows", async ({ page }) => {
  await openLeague(page, COMPUTERS[0], groupOf(23));
  await expect(countsIn(page)).toHaveCount(2);
  const cut: string[] = [];
  const say = async (code: string, round: string, beside: string, parts: readonly string[]): Promise<void> => {
    await panelOf(page).evaluate((panel, words) => {
      panel.querySelector(".roundTitle")!.textContent = words.round;
      panel.querySelector(".aroundBeside")!.firstChild!.textContent = words.beside;
      const list = panel.querySelector(".aroundCounts")!;
      while (list.children.length < words.parts.length) list.append(list.children[0]!.cloneNode(true));
      [...list.children].forEach((item, nth) => {
        item.querySelector("b")!.textContent = "40";
        item.lastChild!.textContent = words.parts[nth]!;
      });
    }, { round, beside, parts });
    cut.push(...(await cutIn(panelOf(page))).map((words) => `${code}: ${words}`));
  };
  for (const { code } of locales) {
    const t = leagueTexts(code);
    await say(code, t("roundOf", { round: 7, rounds: 7 }), t("pointsToday"), [t("played"), t("notPlayed")]);
  }
  for (const { code } of locales) {
    const t = cupTexts(code);
    await say(code, t("ttRoundOf", { round: 7, rounds: 7 }), "", [t("tbFilterLive"), t("tbFilterDone"), t("arWaiting")]);
  }
  expect(cut).toEqual([]);
});

test("in every look the words of the panel, and what is said of the days of others, can be read", async ({ page }) => {
  test.setTimeout(240_000);
  await openLeague(page, COMPUTERS[0], groupOf(23));
  await expect(countsIn(page)).toHaveCount(2);
  const unread: string[] = [];
  for (const look of ["", ...THEME_SLUGS, ...SCENE_LOOKS]) {
    await andPicturesCome(page, () => page.evaluate((id) => void (document.documentElement.dataset.theme = id), look));
    const read = await readings(page, panelOf(page).locator("*"));
    expect(read.length, look).toBeGreaterThan(8);
    unread.push(...read.filter(({ words, contrast }) => /[\p{L}\p{N}]/u.test(words) && contrast < 4.5).map(({ words, contrast }) => `${look}: ${contrast.toFixed(2)} "${words}"`));
  }
  expect(unread).toEqual([]);
});

test("on a phone there is no panel: the round and the points stay at the top", async ({ page }) => {
  await openLeague(page, PHONE, groupOf(23));
  await expect(page.locator(".leagueTop .cupTablePill")).toHaveText(["Round 4 of 7", "Points today 25"]);
  await expect(panelOf(page)).toHaveCount(0);
});

test.describe("at a table of the Weekly Challenge", () => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);

  /** A chat must show so many lines. */
  const LINES = 5;

  for (const size of COMPUTERS)
    test(`the panel stands between the points and the chat, and leaves the chat its room (${size.width})`, async ({ page }) => {
      await openCup(page, size, { field: 160, done: 9, wait: 4 });
      await expect(countsIn(page)).toHaveText(["27 Playing", "9 Finished", "4 Waiting"]);
      await expect(panelOf(page).locator(".aroundName")).toHaveText(["Long_Name_Of_20_Char", "Cids", "NoraBlanc"]);
      await expect(page.locator(".cupTablePill"), "which table it is stays at the top").toHaveText(["Heats, table 1"]);
      await expectAtHome(page);
      const [panel, chat] = [await boxOf(panelOf(page)), await boxOf(page.locator(".cupTableChatDock"))];
      expect(chat.y).toBeGreaterThan(panel.y + panel.height);
      const line = page.locator(".cupTableChatDock .mpChatMessage");
      await expect(line).toHaveCount(4);
      const [first, second] = [await boxOf(line.nth(0)), await boxOf(line.nth(1))];
      const feed = await boxOf(line.first().locator(".."));
      expect(feed.height).toBeGreaterThanOrEqual(LINES * (second.y - first.y));
    });

  test("one table has no others, and where nobody is told who plays best there is no hole", async ({ page }) => {
    await openCup(page, COMPUTERS[0], { field: 4, done: 0, best: [] });
    await expect(panelOf(page)).toContainText("Round 4 of 7");
    await expect(panelOf(page).locator(".aroundPart")).toHaveCount(0);
    await expectAtHome(page);
  });

  test("on a phone the round stays at the top", async ({ page }) => {
    await openCup(page, PHONE, { field: 160, done: 9 });
    await expect(page.locator(".cupTableTop .cupTablePill")).toHaveText(["Heats, table 1", "Round 4 of 7"]);
    await expect(panelOf(page)).toHaveCount(0);
  });
});
