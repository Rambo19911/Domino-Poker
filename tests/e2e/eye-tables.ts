import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout, ServerEvent } from "@domino-poker/shared";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";

import { reply, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf } from "../../apps/web/test/cup/views";
import { cupFrame, roomSnapshot, type Game } from "../../apps/web/test/eye/games";
import { mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { openRoomTable } from "./room-table";

// A game with Crystal Eye in a room and at a table of the Weekly Cup, seen by one of the four or by somebody who watches:
// the test is the server, the game is played by the rules themselves, and the page is sent what they allow it.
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
