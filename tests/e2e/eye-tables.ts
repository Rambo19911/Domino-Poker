import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout, ServerEvent } from "@domino-poker/shared";
import { expect, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { reply, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { cupFrame, roomSnapshot, type Game } from "../../apps/web/test/eye/games";
import { mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { openRoomTable, type EyeAsk } from "./room-table";

// A game with Crystal Eye in a room and at a table of the Weekly Cup, seen by one of the four or by somebody who watches:
// the test is the server, the game is played by the rules themselves, and the page is sent what they allow it. Against bots
// the page plays the game by itself, with the real bots.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export type Looks = Partial<Record<Seat, PublicLoadout>>;
/** The next state of the game comes from the server. */
export interface Shows {
  (state: Game): void;
  /** What the server was asked to open. It answers nothing by itself. */
  readonly asked: readonly EyeAsk[];
  /** It refuses the last of them. */
  readonly refuse: (code: string) => void;
}

/** A page that has just come is silent for a second. */
export const QUIET_MS = 1_100;

/** What her account answers, wherever it is asked: she has the Sage too, whose button stands beside the Eye's. */
const MARTA = {
  "/auth/me": { user: { id: "eye-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language: "en" },
  "/store/owned": { owned: ["reward.eye.crystal", "bot.sage.apprentice"] },
  "/store/loadout": { loadout: {}, public: {}, saved: true }
} as const;

export async function openRoom(page: Page, state: Game, seat: Seat, looks: Looks = {}): Promise<Shows> {
  const people = [0, 1, 2, 3].map((nth) => ({ loadout: looks[nth as Seat] ?? {} }));
  const hand = roomSnapshot(state, seat).hand.map(({ side1, side2 }) => [side1, side2] as const);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "eye-e2e"));
  const table = await openRoomTable(page, { done: 0, trick: [], hand, turn: 1 }, [], MARTA, people);
  // The server tells an opened tile with the number of the last event: it is none itself.
  const shows = Object.assign((next: Game): void => table.tell({ type: "STATE_SNAPSHOT", roomId: "r1", seq: 10, serverNow: Date.now(), snapshot: roomSnapshot(next, seat) } as unknown as ServerEvent), {
    asked: table.eyes,
    refuse: (code: string) => table.tell({ type: "ERROR", code, message: "refused", requestId: table.eyes.at(-1)!.requestId } as ServerEvent)
  });
  shows(state);
  await page.waitForTimeout(QUIET_MS);
  return shows;
}

/** `seat` null: somebody who watches. */
export async function openCup(page: Page, first: Game, seat: Seat | null, looks: Looks = {}): Promise<Shows> {
  let socket: WebSocketRoute | null = null;
  let state = first;
  let v = 10;
  let key: SeatFrameInput["key"];
  const asked: EyeAsk[] = [];
  const setup = seat === null ? STATES.watching : STATES.playing;
  const live = seat === null ? playedFrames({ field: 64, drawn: 1, done: 0 }, viewOf(setup.view).cup) : [];
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  const show = (): void => send(cupFrame(state, seat, { looks, v: (v += 1), serverNow: Date.now(), ...(key === undefined ? {} : { key }) }));
  await mockCup(page, setup);
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { readonly type: string; readonly requestId?: string; readonly clientTime?: number; readonly topics?: readonly string[]; readonly table?: SeatFrameInput["key"] };
        if (message.type === "HELLO") {
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          if (seat !== null) show();
        } else if (message.type === "CUP_TABLE_OPEN_EYE") asked.push(message as unknown as EyeAsk);
        else if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        else if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send(live.find((frame) => frame.topic === topic) ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        else if (message.type === "CUP_TABLE_WATCH") {
          key = message.table;
          send(reply(message.requestId!));
          show();
        }
      });
    }
  );
  await page.goto("/");
  if (seat === null) {
    await page.locator("[data-cup-branch]:visible").click();
    await page.locator(".cupArena").getByRole("tab").nth(1).click();
    await page.locator("button.cupGridCard").first().click();
    await page.locator(".cupCardOpen:visible").click();
  }
  await expect(page.locator(".playerProfileWrap, .mpmProfileWrap")).toHaveCount(4, { timeout: 20_000 });
  await page.waitForTimeout(QUIET_MS);
  return Object.assign(
    (next: Game): void => {
      state = next;
      show();
    },
    { asked, refuse: (code: string) => send(reply(asked.at(-1)!.requestId, code)) }
  );
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
export type BotsAt = "plain" | "arena";

/** The page from which Marta begins a game against bots, or against the bosses: it knows that she has the Eye, and the Sage. */
export async function openBots(page: Page, at: BotsAt): Promise<void> {
  const answers: Readonly<Record<string, unknown>> = {
    ...MARTA,
    "/weekly/tasks": weeklyTasks(),
    "/switches": { off: [] }
  };
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "eye-e2e"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? {}) });
    }
  );
  const known = Promise.all(["/store/owned", "/switches"].map((path) => page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === "GET")));
  await page.goto(at === "arena" ? "/#boss-arena" : "/");
  await known;
}

/** She begins one, each time with the same deal: she is the first to bid, and is asked for it. */
export async function startBots(page: Page, at: BotsAt): Promise<void> {
  const start = at === "arena" ? page.locator(".bossChallenge button").first() : page.locator(".playButton:not(.multiplayerButton):visible, .compactPlayButton:visible").first();
  await expect(start).toBeVisible();
  // Not from the page's start: React names its own things by chance too.
  await page.evaluate(() => void (Math.random = () => 0.98));
  await pressUntil(start, page.locator(".bidDialog"));
}

/** Whatever the game asks of Marta she answers, until `done`. */
export async function playsUntil(page: Page, done: () => Promise<boolean>, timeout = 120_000): Promise<void> {
  const asked = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled");
  const own = page.locator(".humanTileButton.valid, .mpmHandTile.valid");
  await expect(async () => {
    if (!(await done())) await ((await asked.count()) > 0 ? asked : own).first().click({ timeout: 250 }).catch(() => undefined);
    expect(await done()).toBe(true);
  }).toPass({ timeout, intervals: [100] });
}

/** The button of the Eye, and once it is pressed the backs that may be opened. */
export const jewel = (page: Page): Locator => page.locator(".eyeButton");
export const backs = (page: Page): Locator => page.locator(".eyeTouch");

/** On a phone the avatar of the `side` is pressed first: 1 on the left, 2 across, 3 on the right. */
export async function takeUp(page: Page, side: 1 | 2 | 3): Promise<void> {
  await pressUntil(jewel(page), page.locator(".eyeTouch, .eyeAsks").first());
  const asks = page.locator(".eyeAsks > .openPlayer");
  if ((await asks.count()) > 0) await asks.nth(side - 1).click();
}

/** The player opens a back of a hand that holds nothing open yet: the `back`-th from the avatar, from 0. */
export async function pressBack(page: Page, { side, back }: { readonly side: 1 | 2 | 3; readonly back: number }): Promise<void> {
  await takeUp(page, side);
  const all = await backs(page).count();
  const isPhone = (await page.locator(".mpmStage").count()) > 0;
  await backs(page).nth(isPhone ? back : ((side - 1) * all) / 3 + back).click();
}

/** Everything the Eye has set in motion stands at `ms` of its moment, so that a picture can be taken of it; null: it goes on. */
export const holdEye = (page: Page, ms: number | null): Promise<number> =>
  page.evaluate((at) => {
    const moves = document.getAnimations().filter(({ effect }) => (effect as KeyframeEffect | null)?.target?.closest(".eyedTile, .eyeScene") != null);
    for (const motion of moves) {
      if (at === null) motion.play();
      else {
        motion.pause();
        motion.currentTime = at;
      }
    }
    return moves.length;
  }, ms);
