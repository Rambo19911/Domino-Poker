import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout, ServerEvent } from "@domino-poker/shared";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";

import type { EyePress } from "../../apps/web/lib/sp/spTable";
import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { reply, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { cupFrame, roomSnapshot, type Game } from "../../apps/web/test/eye/games";
import { mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { openRoomTable } from "./room-table";

// A game with Crystal Eye in a room and at a table of the Weekly Cup, seen by one of the four or by somebody who watches:
// the test is the server, the game is played by the rules themselves, and the page is sent what they allow it. Against bots
// the page plays the game by itself, with the real bots.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export type Looks = Partial<Record<Seat, PublicLoadout>>;
/** The next state of the game comes from the server. */
export type Shows = (state: Game) => void;

/** A page that has just come is silent for a second. */
export const QUIET_MS = 1_100;

export async function openRoom(page: Page, state: Game, seat: Seat, looks: Looks = {}): Promise<Shows> {
  const people = [0, 1, 2, 3].map((nth) => ({ loadout: looks[nth as Seat] ?? {} }));
  const hand = roomSnapshot(state, seat).hand.map(({ side1, side2 }) => [side1, side2] as const);
  const table = await openRoomTable(page, { done: 0, trick: [], hand, turn: 1 }, [], {}, people);
  // The server tells an opened tile with the number of the last event: it is none itself.
  const shows: Shows = (next) => table.tell({ type: "STATE_SNAPSHOT", roomId: "r1", seq: 10, serverNow: Date.now(), snapshot: roomSnapshot(next, seat) } as unknown as ServerEvent);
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
        } else if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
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
  return (next) => {
    state = next;
    show();
  };
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
export type BotsAt = "plain" | "arena";

/** The page from which Marta begins a game against bots, or against the bosses: it knows that she has the Eye. */
export async function openBots(page: Page, at: BotsAt): Promise<void> {
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "eye-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 5_000, language: "en" },
    "/store/owned": { owned: ["reward.eye.crystal"] },
    "/store/loadout": { loadout: {}, public: {}, saved: true },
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

/** Marta presses a back: what the page has for it, until it has a button. */
export const pressBack = (page: Page, press: EyePress): Promise<void> =>
  page.locator(".gameShell").evaluate((shell, pressed) => {
    interface Hook {
      readonly memoizedState: unknown;
      readonly next: Hook | null;
    }
    interface Fiber {
      readonly memoizedState: Hook | null;
      readonly return: Fiber | null;
    }
    const isTable = ({ memoizedState }: Hook): boolean => typeof memoizedState === "object" && memoizedState !== null && "seenByEye" in memoizedState;
    const key = Object.keys(shell).find((name) => name.startsWith("__reactFiber$"))!;
    for (let fiber: Fiber | null = (shell as unknown as Record<string, Fiber>)[key]!; fiber !== null; fiber = fiber.return) {
      const hooks: Hook[] = [];
      for (let hook = fiber.memoizedState; hook; hook = hook.next) hooks.push(hook);
      const table = hooks.findIndex(isTable);
      if (table < 0) continue;
      // After its table `useSpTable` holds how the game goes on, and then `openEye`.
      const [openEye] = hooks[table + 2]!.memoizedState as readonly [(press: EyePress) => void];
      return openEye(pressed);
    }
    throw new Error("there is no game against bots on the page");
  }, press);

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
