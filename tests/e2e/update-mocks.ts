import { readFileSync } from "node:fs";

import type { Page, WebSocketRoute } from "@playwright/test";
import type { update } from "@domino-poker/shared";

import { bot, human, listFrame, playingTable, ROOM, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { serverPort } from "./ports";

// The game server of the update service's specs, played by the test: `/update/status`,
// the account, and the socket with one multiplayer room or one Classic room in it. No
// request of these specs reaches a real server: every other address answers 404.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** The version the page is built with: `NEXT_PUBLIC_APP_VERSION` is the repository's VERSION. */
export const PAGE_VERSION = readFileSync(new URL("../../VERSION", import.meta.url), "utf8").trim();
/** The version the update brings. */
export const NEXT_VERSION = `${PAGE_VERSION.split(".")[0]}.${Number(PAGE_VERSION.split(".")[1]) + 1}`;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

/** What `/update/status` answers: a status, a server from before the service (`old`), or no server (`down`). */
export type StatusAnswer = Pick<update.UpdateStatus, "version" | "notice"> | "old" | "down";

/** Where the socket's player is as it is welcomed. */
export type Place = "lobby" | "mp-room" | "mp-table" | "classic-rooms" | "classic-room" | "classic-table";

type Frame = { readonly type: string; readonly [key: string]: unknown };

export interface UpdateWorld {
  status: StatusAnswer;
  /** How far the server's clock is ahead of the page's. */
  clockAheadMs: number;
  /** How many times the page asked for the status. */
  asked: number;
  place: Place;
  /** Frames the server answers a kind of request with, instead of its usual ones. */
  readonly answers: Map<string, readonly Frame[]>;
  /** Every frame the page sent, in order. */
  readonly sent: Frame[];
  /** How many sockets the page opened. */
  opened: number;
  /** Closes the page's socket with this code. */
  close(code: number): Promise<void>;
  /** Sends a frame to the page. */
  tell(frame: Frame): void;
}

/** The countdown as the server tells it, `leftMs` before the update. */
export function countdown(world: Pick<UpdateWorld, "clockAheadMs">, now: number, leftMs: number): StatusAnswer {
  return { version: PAGE_VERSION, notice: { phase: "countdown", version: NEXT_VERSION, deadline: now + world.clockAheadMs + leftMs } };
}

const mpFrames = JSON.parse(readFileSync(new URL("../../apps/web/test/mp/live/table.json", import.meta.url), "utf8")) as Frame[];
/** The multiplayer room of `mp-room` and `mp-table`. */
export const MP_ROOM = (mpFrames[1]!.room as { id: string }).id;
/** A long turn from now on, so nobody's clock runs out while a picture is taken. */
const mpTable = mpFrames.map((frame) =>
  frame.type === "STATE_SNAPSHOT" ? { ...frame, serverNow: Date.now(), snapshot: { ...(frame.snapshot as object), deadlineAt: Date.now() + 3_600_000 } } : frame
);
/** The same table before its first turn, as it counts down to it. */
export const MP_BEFORE_START: readonly Frame[] = [
  { ...mpTable[2]!, snapshot: { ...(mpTable[2]!.snapshot as object), turnId: undefined } },
  { type: "GAME_STARTING", roomId: MP_ROOM, startsAt: Date.now() + 3_600_000, serverNow: Date.now() }
];
const WELCOME = { sessionId: "e2e", playerId: "e2e", displayId: "#83892", reconnectToken: "e2e" } as const;
const classicSeats = [human("Marta"), bot, bot, bot] as const;
const ONE_HOUR = 3_600_000;

/** What the server sends by itself to a player at each place. */
function framesAt(place: Place): readonly Frame[] {
  const now = Date.now();
  switch (place) {
    case "lobby":
    case "classic-rooms":
      return [];
    case "mp-room":
      return [mpTable[0]!];
    case "mp-table":
      return [mpTable[1]!, mpTable[2]!];
    case "classic-room":
      return [roomFrame({ expiresAt: now + ONE_HOUR, seats: [human("Marta"), bot, { kind: "free" }, { kind: "free" }] }, 0, now)];
    case "classic-table":
      return [
        roomFrame({ state: "PLAYING", seats: classicSeats }, 0, now),
        stateFrame(playingTable({ turnClock: { opensAt: now, endsAt: now + ONE_HOUR } }), 0, now)
      ];
  }
}

/** Answers for the whole server. Call before `page.goto`; after `mockCup`, which it then lies over. */
export async function mockUpdate(page: Page, setup: { readonly place?: Place; readonly signedIn?: boolean; readonly language?: string; readonly over?: "cup" } = {}): Promise<UpdateWorld> {
  let open: WebSocketRoute | null = null;
  const world: UpdateWorld = {
    status: { version: PAGE_VERSION, notice: null },
    clockAheadMs: 0,
    asked: 0,
    place: setup.place ?? "lobby",
    answers: new Map(),
    sent: [],
    opened: 0,
    close: async (code) => open?.close({ code }),
    tell: (frame) => open?.send(JSON.stringify(frame))
  };
  if (setup.signedIn) {
    await page.addInitScript(() => window.localStorage.setItem("domino-poker-auth-token", "update-e2e-token"));
  }
  await page.route(
    (url) => Number(url.port) === serverPort,
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (path === "/update/status") {
        // What the server was when it was asked, not what the test has made of it since.
        const { status } = world;
        world.asked += 1;
        if (status === "down") return route.abort("connectionrefused");
        if (status === "old") return json(404, { error: "not_found" });
        // A page on its way to a new load has no clock to read.
        const now = await page.evaluate(() => Date.now()).catch(() => Date.now());
        return json(200, { ...status, serverNow: now + world.clockAheadMs });
      }
      if (setup.over === "cup") return route.fallback();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (path === "/auth/me" && setup.signedIn) {
        return json(200, {
          user: { id: "update-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" },
          stats: { wins: 34, losses: 51, gamesPlayed: 85 },
          rankBadge: null,
          balance: 20_000,
          language: setup.language ?? "en"
        });
      }
      return json(404, { error: "not_found" });
    }
  );
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      if (world.status === "down") {
        void ws.close({ code: 1006 });
        return;
      }
      world.opened += 1;
      open = ws;
      const send = (frame: Frame) => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const frame = JSON.parse(String(data)) as Frame;
        if (frame.type === "PING") return send({ type: "PONG", clientTime: frame.clientTime, serverNow: Date.now() });
        world.sent.push(frame);
        const answers = world.answers.get(frame.type);
        if (answers !== undefined) return answers.forEach(send);
        if (frame.type === "HELLO") {
          send({ type: "WELCOME", ...WELCOME, serverNow: Date.now(), ...(setup.signedIn ? { goldBalance: 20_000 } : {}) });
          send({ type: "LOBBY_STATE", rooms: [], onlineCount: 3 });
          framesAt(world.place).forEach(send);
        }
        if (frame.type === "CLASSIC_LIST_SUBSCRIBE") {
          send(listFrame([summary(), summary({ id: "room-2", target: 50, seats: [human("Pēteris"), human("Ilze"), bot, { kind: "free" }] })], Date.now()));
        }
      });
    }
  );
  return world;
}

export { ROOM };

const SCREEN_KEY = "domino-poker-screen";

/** Opens the app where its player is. */
export async function openAt(page: Page, place: Place): Promise<void> {
  if (place.startsWith("mp-")) {
    await page.addInitScript(([key]) => window.sessionStorage.setItem(key!, "mp-lobby"), [SCREEN_KEY]);
  }
  await page.goto(place.startsWith("classic-") ? "/#classic-rooms" : "/");
}
