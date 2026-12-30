import { CREST_SIZES, parseCrest, type PublicLoadout } from "@domino-poker/shared";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";

import { drawCrest } from "../../apps/server/src/teams/crestImage";
import { fivesFrame, fivesTable, human, listFrame, playingTable, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { seatFrame, seatsOf } from "../../apps/web/test/cup/table/messages";
import { keyOf } from "../../apps/web/test/publicKey";
import { mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { NAMES, openRoomTable } from "./room-table";

// Every kind of table as it opens, for who wears Grand Entrance: a room of Domino Poker, a table of the Weekly Cup and a
// room of Classic Domino or All Fives count to their start, and against bots the table simply opens. The server is played by
// the test, and the crests are drawn by the server's own code.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

const CODES = ["1-2-1-1-9-1-v1", "2-4-6-7-10-2-v1", "3-5-19-3-11-3-v1", "5-11-14-12-9-6-v1"] as const;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const HAND = [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]] as const;
export const GRAND_SHEET = "/assets/shop/entrance/grand-entrance.webp";

export type Seat = 0 | 1 | 2 | 3;
type FivesLaid = NonNullable<NonNullable<Parameters<typeof fivesTable>[1]>["laid"]>;

/** What the four wear: the player at the page has seat 0. `worn`: who has the entrance. */
export const looksOf = (worn: readonly Seat[], hasCrest = true, more: PublicLoadout = {}): readonly PublicLoadout[] =>
  CODES.map((code, seat) => ({ ...more, ...(worn.includes(seat as Seat) ? { entrance: "reward.entrance.grand" } : {}), ...(hasCrest ? { crest: { code, setting: 20 } } : {}) }));

export interface Counting {
  /** The game begins, and the first turn with it: the player's. */
  readonly starts: () => void;
  /** The connection breaks. The page comes back by itself, and is told all anew. */
  readonly drops: () => Promise<void>;
}

/** `left`: how much of the countdown is left as the page hears of it, in ms. */
type Open = (page: Page, looks: readonly PublicLoadout[], left?: number) => Promise<Counting>;

const OWN = { "/auth/me": { user: { id: "e2e", publicKey: keyOf("e2e"), username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 5_000 }, "/store/owned": { owned: [] } };
export const answersOf = (look: PublicLoadout | undefined): Readonly<Record<string, unknown>> => ({ ...OWN, "/store/loadout": { loadout: {}, public: look ?? {}, saved: true } });

const drawn = new Map<string, ReturnType<typeof drawCrest>>();
const crestOf = (code: string): ReturnType<typeof drawCrest> => {
  const known = drawn.get(code) ?? drawCrest(parseCrest(code)!);
  drawn.set(code, known);
  return known;
};
/** Drawn before the page asks: a gate does not wait for one. */
export async function serveCrests(page: Page): Promise<void> {
  await Promise.all(CODES.map(crestOf));
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname.startsWith("/teams/crest/"),
    async (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const pictures = await crestOf(pathname.split("/").at(-1)!);
      await route.fulfill({ headers: CORS, contentType: "image/webp", body: Buffer.from(pictures[CREST_SIZES.find((width) => String(width) === searchParams.get("s"))!]) });
    }
  );
}

const answer = (page: Page, answers: Readonly<Record<string, unknown>>): Promise<unknown> =>
  page.route(
    (url) => Number(url.port) === serverPort && url.pathname in answers,
    (route) => route.fulfill({ headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answers[new URL(route.request().url()).pathname]) })
  );
const silence = (page: Page): Promise<unknown> => page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));

export const signIn = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    localStorage.setItem("domino-poker-auth-token", "e2e");
    localStorage.setItem("domino-poker-classic-tutorial", "used");
  });

interface Socket {
  /** Over the page's newest connection. */
  readonly send: (frame: object) => void;
  readonly drops: () => Promise<void>;
}

/** The socket played by the test: `hear` is told of each message. */
async function socketOf(page: Page, hear: (type: string) => void): Promise<Socket> {
  let socket: WebSocketRoute | null = null;
  const send = (frame: object): void => socket?.send(JSON.stringify(frame));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        hear(type);
      });
    }
  );
  return { send, drops: async () => void (await socket?.close({ code: 1011, reason: "gone" })) };
}

/** Its table has no connection of this file's own. */
const NEVER = async (): Promise<void> => undefined;

export const PLAYERS = ".fixedStage .playerProfileWrap, .mpmStage .mpmProfileWrap, .classicPhone .playerProfileWrap";

/** A room of Domino Poker: its countdown is told once, as it begins. */
export const openRoom: Open = async (page, looks) => {
  await signIn(page);
  const dealt = { round: 1, done: 0, trick: [], hand: HAND, bids: [-1, -1, -1, -1] };
  const table = await openRoomTable(page, dealt, [], answersOf(looks[0]));
  // It answers all that is asked of the server: only then the crests are asked for.
  await serveCrests(page);
  table.seat(looks.map((loadout, seat) => ({ loadout, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`) })));
  table.tell({ type: "GAME_STARTING", roomId: "r1", startsAt: await page.evaluate(() => Date.now() + 10_000), serverNow: Date.now() });
  return { starts: () => table.show({ ...dealt, bids: [2, 2, 2, 2], turn: 0 }), drops: NEVER };
};

/** A table of the Weekly Cup, which counts a minute: its last ten seconds are still to come. */
export const openCup: Open = async (page, looks, left = 12_000) => {
  let version = 0;
  const server = 1_000_000;
  const seats = seatsOf(Object.fromEntries(looks.map((loadout, seat) => [seat, { kind: "user", publicKey: keyOf(seat === 0 ? "cup-e2e-player" : `u-${seat}`), avatar: `avatar-0${seat + 1}`, displayName: NAMES[seat]!, control: "player", presence: "online", loadout }])));
  /** When the page came for the first time. */
  let at = 0;
  const frame = (more: object): object => seatFrame({ v: ++version, serverNow: server + Date.now() - at, seats, hand: HAND.map(([side1, side2]) => ({ side1, side2 })), ...more } as never);
  const counts = (): object => frame({ moment: { kind: "countdown", startsAt: server + left } });
  await mockCup(page, { ...STATES.playing });
  await serveCrests(page);
  await answer(page, { "/store/loadout": answersOf(looks[0])["/store/loadout"], "/store/owned": { owned: [] } });
  const { send, drops } = await socketOf(page, (type) => {
    if (type !== "HELLO") return;
    at ||= Date.now();
    send(counts());
  });
  await page.goto("/");
  await expect(page.locator(".cupTableMoment")).toBeVisible({ timeout: 20_000 });
  return {
    starts: () => send(frame({ moment: { kind: "play" }, game: { phase: "playing", currentPlayerIndex: 0, turnId: "t1", deadlineAt: server + left + 24_000, eventSeq: 9 } })),
    drops
  };
};

/** A room of Classic Domino or All Fives. `laid`: the tiles that lie on the table of All Fives as the match starts. */
export const openClassic = (rules: "classic" | "fives", laid?: FivesLaid): Open => async (page, looks, left = 10_000) => {
  const people = looks.map((loadout, seat) => human(NAMES[seat]!, { avatar: `avatar-0${seat + 1}`, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`), loadout }));
  const seats = people as unknown as NonNullable<Parameters<typeof roomFrame>[0]>["seats"] & object;
  const more = rules === "fives" ? { rules } : {};
  await signIn(page);
  await silence(page);
  await answer(page, answersOf(looks[0]));
  await serveCrests(page);
  let startsAt = 0;
  const counts = (): object => roomFrame({ seats, pot: 0, state: "COUNTDOWN", startsAt, ...more } as never, 0, Date.now());
  const { send, drops } = await socketOf(page, (type) => {
    if (type !== "CLASSIC_LIST_SUBSCRIBE") return;
    startsAt ||= Date.now() + left;
    send(listFrame([summary({ owner: people[0]!, seats, ...more } as never)], Date.now()));
    send(counts());
  });
  await page.goto(`/#${rules}-rooms`);
  await expect(page.locator(PLAYERS)).toHaveCount(4, { timeout: 20_000 });
  return {
    starts: () => {
      send(roomFrame({ seats, pot: 0, state: "PLAYING", ...more } as never, 0, Date.now()));
      const now = Date.now();
      const clock = { turnClock: { opensAt: now, endsAt: now + 20_000 }, autopilot: [false, false, false, false] } as const;
      send(rules === "classic" ? stateFrame(playingTable(clock, { turn: 0 }), 0, now) : fivesFrame(fivesTable(clock, { turn: 0, ...(laid && { laid }) }), 0, now));
    },
    drops
  };
};

const NOTHING: Counting = { starts: () => undefined, drops: NEVER };

/** Domino Poker against bots, the same deal each time. `chance`: what all of it is drawn with, and so who bids first. */
const againstBots = (chance: number): Open => async (page, looks) => {
  await signIn(page);
  await silence(page);
  await answer(page, answersOf(looks[0]));
  await serveCrests(page);
  await page.goto("/");
  await expect(page.locator(".lobbyProfile")).toContainText("Marta");
  await page.evaluate((drawn) => void (Math.random = () => drawn), chance);
  await expect(async () => {
    await page.locator(".playButton:not(.multiplayerButton):visible, .compactPlayButton:visible").first().click({ timeout: 1_000 });
    await expect(page.locator(PLAYERS)).toHaveCount(4, { timeout: 2_000 });
  }).toPass({ timeout: 25_000 });
  return NOTHING;
};

/** Two bots bid before the player. */
export const openBots = againstBots(0.4);
/** The player bids first. */
export const openBotsInTurn = againstBots(0.9);

/** Classic Domino or All Fives against bots. */
export const openSolo = (rules: "classic" | "fives"): Open => async (page, looks) => {
  await signIn(page);
  await silence(page);
  await answer(page, answersOf(looks[0]));
  await serveCrests(page);
  await page.goto(`/#${rules}`);
  const setup = page.getByRole("dialog");
  await expect(async () => {
    await setup.getByRole("button", { name: "Easy" }).click({ timeout: 1_000 });
    await setup.getByRole("button", { name: "Play", exact: true }).click({ timeout: 1_000 });
    await expect(page.locator(PLAYERS)).toHaveCount(4, { timeout: 2_000 });
  }).toPass({ timeout: 25_000 });
  return NOTHING;
};
