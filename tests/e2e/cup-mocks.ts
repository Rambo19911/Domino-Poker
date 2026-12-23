import { readFileSync } from "node:fs";

import type { Page, Route, WebSocketRoute } from "@playwright/test";

import type { CupDonationErrorCode, CupErrorCode } from "@domino-poker/shared";

import { LAST_PAID, LAST_REFUNDED, lastAs, OPENS, START, viewOf, WEDNESDAY, type ViewInput } from "../../apps/web/test/cup/views";
import { PUBLIC_KEY } from "../../apps/web/test/publicKey";
import { serverPort } from "./ports";

// The Weekly Cup's server, played by the test: `GET /cup/current` and the three
// commands, answered from one object the test can change while the page is open.
// No request of these specs reaches a real game server: every other address on
// the server's port answers 404, as a server without that route would. The socket
// does reach it, without the cup's frames: a server that has a cup of its own would
// tell the page about that one.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export { OPENS, START, WEDNESDAY };

/**
 * The client asks for the cup only when it is built with the cup on, and the
 * run of every other spec has it off (see `playwright.config.ts`). The cup's
 * specs skip themselves unless the run is theirs: `CUP_E2E=1`.
 */
export const CUP_RUN = process.env.CUP_E2E === "1";
export const CUP_RUN_NOTE = "the cup's specs need a client built with the cup on: run with CUP_E2E=1";

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";

export const PLAYER = { id: "cup-e2e-player", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" } as const;

export type CupCommandName = "register" | "withdraw" | "check-in";

/** What a command is answered with: the cup after it, a refusal, or no answer at all. */
export type CommandAnswer =
  | { readonly view: ViewInput }
  | { readonly refuse: CupErrorCode }
  | { readonly fail: "offline" | "server" | "rate_limited" };

export interface CupWorld {
  /** The cup the server has; null for a server with the cup switched off. */
  view: ViewInput | null;
  /** The server cannot be reached, or answers with an error. */
  down: "offline" | "server" | null;
  /** How long the server takes to answer a command, in milliseconds. */
  commandDelayMs: number;
  /** How long the server takes to answer a question about the cup, in milliseconds. */
  viewDelayMs: number;
  onCommand: (command: CupCommandName) => CommandAnswer;
  /** Every command the page sent, in order. */
  readonly commands: { readonly command: CupCommandName; readonly cupId: unknown }[];
  /** What the page asked to give, in order, and what each is answered with. */
  readonly donations: { readonly cupId: string; readonly amount: number; readonly donationId: string }[];
  onDonation: (amount: number) => { readonly view: ViewInput } | { readonly refuse: CupDonationErrorCode } | { readonly fail: "offline" | "rate_limited" };
  /** How many times the page asked for the cup. */
  asked: number;
}

export interface CupSetup {
  readonly view: ViewInput | null;
  /** A signed-in account; a guest without it. */
  readonly signedIn?: boolean;
  /** The instant the page's clock starts at. The view's own `now` if left out. */
  readonly at?: number;
}

/**
 * Sets the page's clock, signs the account in, and answers the cup's routes.
 * Call before `page.goto`.
 */
export async function mockCup(page: Page, setup: CupSetup): Promise<CupWorld> {
  const world: CupWorld = {
    view: setup.view,
    down: null,
    commandDelayMs: 0,
    viewDelayMs: 0,
    onCommand: () => ({ refuse: "CUP_NOT_CURRENT" }),
    commands: [],
    donations: [],
    onDonation: () => ({ refuse: "CUP_DONATIONS_CLOSED" }),
    asked: 0
  };
  const signedIn = setup.signedIn ?? false;
  const balance = setup.view?.balance ?? 50_000;

  await page.clock.install({ time: new Date(setup.at ?? setup.view?.now ?? WEDNESDAY) });
  if (signedIn) {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key as string, value as string),
      [AUTH_TOKEN_STORAGE_KEY, "cup-e2e-token"]
    );
  }

  await page.route(
    (url) => Number(url.port) === serverPort,
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: CORS });
      }
      if (path === "/auth/me") {
        return signedIn
          ? json(route, 200, { user: PLAYER, stats: null, rankBadge: null, balance })
          : json(route, 401, { error: "unauthorized" });
      }
      if (path === "/cup/current") {
        world.asked += 1;
        if (world.viewDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, world.viewDelayMs));
        }
        return answerView(route, world);
      }
      if (path === "/cup/patrons") {
        const { cup } = viewOf({ guest: true });
        return world.down === null ? json(route, 200, { cupId: cup.id, patrons: world.view?.patrons ?? [] }) : json(route, 500, { error: "internal_error" });
      }
      if (path === "/cup/donate") {
        const gift = request.postDataJSON() as CupWorld["donations"][number];
        world.donations.push(gift);
        await new Promise((resolve) => setTimeout(resolve, world.commandDelayMs));
        const answer = world.onDonation(gift.amount);
        if ("view" in answer) {
          world.view = answer.view;
          return answerView(route, world);
        }
        if ("refuse" in answer) return json(route, answer.refuse === "CUP_INSUFFICIENT_COINS" ? 402 : 409, { error: answer.refuse });
        return answer.fail === "offline" ? route.abort("connectionrefused") : json(route, 429, { error: "rate_limited" });
      }
      const command = /^\/cup\/(register|withdraw|check-in)$/u.exec(path)?.[1] as CupCommandName | undefined;
      if (command !== undefined) {
        const body = request.postDataJSON() as { cupId?: unknown } | null;
        world.commands.push({ command, cupId: body?.cupId });
        if (world.commandDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, world.commandDelayMs));
        }
        const answer = world.onCommand(command);
        if ("view" in answer) {
          world.view = answer.view;
          return answerView(route, world);
        }
        if ("refuse" in answer) {
          return json(route, answer.refuse === "CUP_INSUFFICIENT_COINS" ? 402 : 409, { error: answer.refuse });
        }
        if (answer.fail === "offline") return route.abort("connectionrefused");
        return answer.fail === "rate_limited"
          ? json(route, 429, { error: "rate_limited" })
          : json(route, 500, { error: "internal_error" });
      }
      return json(route, 404, { error: "not_found" });
    }
  );
  await withoutCupFrames(page);
  return world;
}

/**
 * The page's socket to the real server, with nothing of the cup passing either way. On the
 * context, so that a spec which plays the socket itself (`mockLive`, on the page) comes first.
 */
async function withoutCupFrames(page: Page): Promise<void> {
  const ofCup = (data: string | Buffer): boolean => (JSON.parse(String(data)) as { type: string }).type.startsWith("CUP_");
  await page.context().routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((data) => {
        if (!ofCup(data)) server.send(data);
      });
      server.onMessage((data) => {
        if (!ofCup(data)) ws.send(data);
      });
    }
  );
}

function answerView(route: Route, world: CupWorld): Promise<void> {
  if (world.down === "offline") return route.abort("connectionrefused");
  if (world.down === "server") return json(route, 500, { error: "internal_error" });
  if (world.view === null) return json(route, 404, { error: "not_found" });
  const guest = route.request().headers()["authorization"] === undefined;
  return json(route, 200, viewOf({ ...world.view, guest: guest || world.view.guest === true }));
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH, OPTIONS"
};

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(body) });
}

/** The cup's states a player can meet, each as the server would send it. */
/**
 * The states a player meets. Most carry last week's cup, as every week after
 * the first does; `notRegistered` and `noCoins` are the very first cup, with
 * none before it. A finished or cancelled cup is the current one only for the
 * seconds until it is settled; after that it is `last`, beside the next cup.
 */
const WITH_LAST = { last: LAST_PAID } as const;

export const STATES = {
  guest: { view: { guest: true, ...WITH_LAST } },
  notRegistered: { view: {}, signedIn: true },
  noCoins: { view: { balance: 5_000 }, signedIn: true },
  registered: { view: { entry: "registered", ...WITH_LAST, myLast: lastAs.eliminated(0) }, signedIn: true },
  checkInOpen: {
    view: { entry: "registered", state: "check_in", now: OPENS + 5 * 60_000 + 13_000, checkedIn: 9, ...WITH_LAST },
    signedIn: true
  },
  checkedIn: { view: { entry: "checked_in", state: "check_in", now: OPENS + 8 * 60_000, checkedIn: 17, ...WITH_LAST }, signedIn: true },
  playing: {
    view: {
      entry: "playing",
      state: "running",
      now: START + 9 * 60_000,
      checkedIn: 22,
      standing: { kind: "playing", stage: 0, tableNo: 5 },
      ...WITH_LAST
    },
    signedIn: true
  },
  eliminated: {
    view: {
      entry: "eliminated",
      state: "running",
      now: START + 40 * 60_000,
      checkedIn: 22,
      standing: { kind: "eliminated", stage: 0 },
      ...WITH_LAST
    },
    signedIn: true
  },
  finalist: {
    view: {
      entry: "finalist",
      state: "finished",
      now: START + 4 * 3_600_000,
      checkedIn: 22,
      standing: { kind: "finalist", place: 2 },
      ...WITH_LAST
    },
    signedIn: true
  },
  noShow: { view: { entry: "no_show", state: "running", now: START + 9 * 60_000, checkedIn: 21, ...WITH_LAST }, signedIn: true },
  watching: { view: { state: "running", now: START + 9 * 60_000, checkedIn: 22, ...WITH_LAST }, signedIn: true },
  finished: { view: { state: "finished", now: START + 4 * 3_600_000, checkedIn: 22, ...WITH_LAST }, signedIn: true },
  cancelled: {
    view: {
      entry: "checked_in",
      state: "cancelled",
      cancelReason: "below_min_field",
      now: START + 60_000,
      entries: 6,
      checkedIn: 5,
      ...WITH_LAST
    },
    signedIn: true
  },
  /** The week after a final the account played in: the next cup is open, the last one is told. */
  afterFinal: { view: { ...WITH_LAST, myLast: lastAs.finalist(3, 84_000) }, signedIn: true },
  /** The week after a cup that was cancelled, with the account's fee returned. */
  afterCancelled: { view: { last: LAST_REFUNDED, myLast: lastAs.refunded }, signedIn: true }
} as const satisfies Record<string, CupSetup>;

export type StateName = keyof typeof STATES;

/** A frame of a recording made against the Docker cup (`apps/web/test/cup/live/*.json`). */
export type RecordedFrame = { readonly type: string; readonly topic?: string; readonly [key: string]: unknown };

export interface LiveWorld {
  /** Every cup frame the page sent, in order. */
  readonly sent: { readonly type: string; readonly [key: string]: unknown }[];
  /** How many sockets the page opened. */
  opened: number;
  /** Closes the page's socket and refuses new ones until `restore`. */
  drop: () => void;
  restore: () => void;
}

/**
 * The game server's socket, played by the test: it welcomes the page, answers
 * PING, and answers the cup's live frames from recordings of a real cup (named
 * files of `apps/web/test/cup/live`, or frames the test made itself):
 * a subscription with the snapshot of each topic, a list with the recorded page.
 * Call before `page.goto`.
 */
export async function mockLive(page: Page, recordings: readonly (string | readonly RecordedFrame[])[]): Promise<LiveWorld> {
  const frames = recordings.flatMap((each) =>
    typeof each === "string"
      ? (JSON.parse(readFileSync(new URL(`../../apps/web/test/cup/live/${each}`, import.meta.url), "utf8")) as RecordedFrame[])
      : each
  );
  const snapshot = (topic: string) => frames.find((frame) => frame.type === "CUP_SNAPSHOT" && frame.topic === topic);
  const listOf = (type: string) => frames.find((frame) => frame.type === type);
  let open: WebSocketRoute | null = null;
  let refusing = false;
  const world: LiveWorld = {
    sent: [],
    opened: 0,
    drop: () => {
      refusing = true;
      void open?.close({ code: 1006 });
    },
    restore: () => {
      refusing = false;
    }
  };
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      if (refusing) {
        void ws.close({ code: 1006 });
        return;
      }
      world.opened += 1;
      open = ws;
      const send = (frame: object) => ws.send(JSON.stringify(frame));
      ws.onMessage((data) => {
        const frame = JSON.parse(String(data)) as { type: string; [key: string]: unknown };
        if (frame.type === "HELLO") {
          send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
          return;
        }
        if (frame.type === "PING") {
          send({ type: "PONG", clientTime: frame.clientTime, serverNow: Date.now() });
          return;
        }
        if (!frame.type.startsWith("CUP_")) return;
        world.sent.push(frame);
        if (frame.type === "CUP_SUBSCRIBE") {
          for (const topic of frame.topics as string[]) {
            const recorded = snapshot(topic);
            // A stage nobody recorded is one not drawn yet: the server sends it as null.
            send(recorded ?? { type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
          }
        } else if (frame.type === "CUP_PLAYERS") {
          send({ ...listOf("CUP_PLAYERS_PAGE"), requestId: frame.requestId, next: null });
        } else if (frame.type === "CUP_CHAMPIONS") {
          send({ ...listOf("CUP_CHAMPIONS_LIST"), requestId: frame.requestId });
        }
      });
    }
  );
  return world;
}