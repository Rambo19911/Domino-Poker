import { cup, type classic } from "@domino-poker/shared";
import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { human, matchOverTable, playingTable, roomFrame, stateFrame } from "../../apps/web/test/classic/rooms/frames";
import { playedFrames } from "../../apps/web/test/cup/played";
import { seatFrame, seatsOf } from "../../apps/web/test/cup/table/messages";
import { viewOf } from "../../apps/web/test/cup/views";
import { keyOf } from "../../apps/web/test/publicKey";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, PLAYER, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { openRoomTable } from "./room-table";

// The window with a match's result, on each table that has one, on a phone held sideways: its buttons are
// on the screen whatever stands above them, and every row of the list can be brought to view.
//
// RESULT_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.RESULT_SHOTS_DIR;
const SIDEWAYS = [
  { width: 844, height: 390 },
  { width: 667, height: 375 }
] as const;
const [FIRST] = SIDEWAYS;
const LONG_NAME = "Long_Name_Of_20_Char";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });

/** What of the window cannot be seen or pressed as it stands, and which rows no scrolling brings to view. */
const outOfReach = (window: Locator): Promise<string[]> =>
  window.evaluate((element) => {
    const lost: string[] = [];
    const inside = (rect: DOMRect): boolean => rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
    const onTop = (part: Element): boolean => {
      const { left, top, width, height } = part.getBoundingClientRect();
      return [0.1, 0.9].every((down) => part.contains(document.elementFromPoint(left + width / 2, top + height * down)));
    };
    if (!inside(element.getBoundingClientRect())) lost.push("the window");
    for (const button of element.querySelectorAll("button")) if (!inside(button.getBoundingClientRect()) || !onTop(button)) lost.push(`button ${button.textContent}`);
    for (const row of element.querySelectorAll("dl > div, tbody tr")) {
      row.scrollIntoView({ block: "nearest" });
      if (!inside(row.getBoundingClientRect()) || !onTop(row)) lost.push(`row ${row.textContent}`);
    }
    for (const list of element.querySelectorAll("dl")) list.scrollTop = 0;
    element.scrollTop = 0;
    return lost;
  });

async function keepsItsButtons(page: Page, window: Locator, name: string): Promise<void> {
  await expect(window).toBeVisible({ timeout: 15_000 });
  for (const size of SIDEWAYS) {
    await page.setViewportSize(size);
    await window.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    if (shots !== undefined) {
      await page.addStyleTag({ content: "nextjs-portal { display: none }" });
      await page.screenshot({ path: `${shots}/${name}-${size.width}.png` });
    }
    expect.soft(await outOfReach(window), `${name} at ${size.width}x${size.height}`).toEqual([]);
  }
}

test("single player: a round's result and the game's", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(FIRST);
  // A game against the bosses has the tallest rows, and this one is a round long.
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "result-e2e", publicKey: "x", username: LONG_NAME, avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language: "en" },
    "/weekly/tasks": weeklyTasks({ boss30: { exactRounds: 1 } })
  };
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "result-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/#boss-arena");
  await expect(async () => {
    await page.locator(".bossChallenge button").first().click({ timeout: 1_000 });
    await expect(page.locator(".gameShell")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  const window = page.locator(".summaryDialog");
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
  const mine = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  await expect(async () => {
    if ((await window.count()) === 0) await ((await question.count()) > 0 ? question : mine).click({ timeout: 250 }).catch(() => undefined);
    expect(await window.count()).toBe(1);
  }).toPass({ timeout: 200_000, intervals: [100] });
  await keepsItsButtons(page, window.filter({ has: page.locator("table") }), "round");
  await window.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Skip" }).click({ timeout: 10_000 });
  await keepsItsButtons(page, window.filter({ has: page.locator(".finalScores") }), "single-player");
});

test("a multiplayer room", async ({ page }) => {
  await page.setViewportSize(FIRST);
  const last = { done: 6, trick: [[6, 6], [6, 4], [6, 3], [6, 2]], hand: [], taker: 2 } as const;
  const table = await openRoomTable(page, last);
  table.show({ ...last, ended: true });
  const window = page.locator(".summaryDialog");
  await expect(page.locator(".victory").or(window).first()).toBeVisible({ timeout: 15_000 });
  await keepsItsButtons(page, window, "room");
});

test.describe("Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  // The owner's window in a room for coins says the most.
  test("a room for coins, as its owner sees it", async ({ page }) => {
    const now = Date.now();
    const seats = ["Marta", LONG_NAME, "Aleks77", "Cids"].map((name, seat) => human(name, { avatar: `avatar-0${seat + 1}` })) as unknown as classic.ClassicRoomView["seats"];
    await page.setViewportSize(FIRST);
    await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) =>
        ws.onMessage((data) => {
          const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
          const send = (frame: object) => ws.send(JSON.stringify(frame));
          if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
          if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
          if (type !== "CLASSIC_LIST_SUBSCRIBE") return;
          send(roomFrame({ state: "PLAYING", seats, entryFee: 1_000, pot: 4_000 }, 0, now));
          send(stateFrame(playingTable(), 0, now));
          send(roomFrame({ state: "RESULT", seats, entryFee: 1_000, pot: 4_000, payout: { shares: [1_000, 2_600, 0, 0], burned: 400 }, decideBy: now + 600_000 }, 0, now));
          send(stateFrame(matchOverTable(), 0, now));
        })
    );
    await page.goto("/#classic-rooms");
    const window = page.locator(".classicResult");
    await expect(page.locator(".victory").or(window).first()).toBeVisible({ timeout: 60_000 });
    await keepsItsButtons(page, window, "classic");
  });
});

test.describe("the Weekly Cup", () => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);

  test("its final, with the prizes", async ({ page }) => {
    const people = [PLAYER.publicKey, "u-long", "u-aleks", "u-cids"].map((key, seat) => ({ publicKey: seat === 0 ? key : keyOf(key), displayName: [PLAYER.username, LONG_NAME, "Aleks77", "Cids"][seat]! }));
    const { cup: summary } = viewOf(STATES.playing.view);
    // Every stage is drawn, and only the final is not over.
    const stages = cup.plan(summary.checkedIn).length;
    const live = playedFrames({ field: summary.checkedIn, drawn: stages }, summary);
    const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: playerIndex } }));
    const frame = (ended: boolean) =>
      seatFrame({
        key: { cupId: summary.id, stage: stages - 1, tableNo: 1 },
        v: ended ? 11 : 10,
        seats: seatsOf(Object.fromEntries(people.map((person, seat) => [seat, { kind: "user", ...person, avatar: `avatar-0${seat + 1}`, control: "player", presence: "online", bid: 2, tricksWon: 1, points: 90 - seat * 10, handCount: 0 }]))),
        hand: [],
        serverNow: Date.now(),
        game: { phase: ended ? "gameEnd" : "roundEnd", currentRound: 40, totalRounds: 40, completedTricks: Array.from({ length: 7 }, () => trick), currentTrick: [], trickWinners: Array.from({ length: 7 }, () => 2) },
        ...(ended ? { result: { ranking: people.map(({ publicKey }, seat) => ({ kind: "user", seat, points: 90 - seat * 10, exactBids: 2, lastRoundPoints: 0, publicKey, place: seat + 1 })) } as unknown as cup.TableResultView, moment: { kind: "over" } } : {})
      });
    let socket: WebSocketRoute | null = null;
    await page.setViewportSize(FIRST);
    await mockCup(page, STATES.playing);
    await page.routeWebSocket(
      (url) => Number(url.port) === serverPort && url.pathname === "/ws",
      (ws) => {
        socket = ws;
        ws.onMessage((data) => {
          const message = JSON.parse(String(data)) as { readonly type: string; readonly clientTime?: number; readonly topics?: readonly string[] };
          const send = (frame: object) => ws.send(JSON.stringify(frame));
          if (message.type === "HELLO") {
            send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
            send(frame(false));
          } else if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
          else if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send(live.find((frame) => frame.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        });
      }
    );
    await page.goto("/");
    // The table has to be seen in play to end before its player's eyes.
    await expect(page.locator(".cupTableLayer")).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1_200);
    (socket as WebSocketRoute | null)!.send(JSON.stringify(frame(true)));
    const window = page.locator(".cupTableEnd");
    await expect(page.locator(".victory").or(window).first()).toBeVisible({ timeout: 60_000 });
    await keepsItsButtons(page, window, "cup");
  });
});
