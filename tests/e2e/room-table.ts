import type { GiftRequest, PublicLoadout, RoomSeatView, ServerEvent } from "@domino-poker/shared";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import type { EyePress } from "../../apps/web/lib/sp/spTable";
import { serverPort } from "./ports";

// A multiplayer room's table whose server is the test: it sends the page one moment of
// the game after another, as the game server does, and hears what the player does.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const NAMES = ["Marta", "Janis", "Aleks77", "Cids"] as const;
export type Tile = readonly [number, number];

/** One moment of a round, seen by Marta in seat 0. */
export interface RoomMoment {
  /** Of the seven rounds: the last while it is left out. */
  readonly round?: number;
  /** The tricks finished before this one. */
  readonly done: number;
  /** A trump leads this trick. */
  readonly trumpLead?: boolean;
  /** The tiles of this trick so far, in the order they came, from the seat `first`. */
  readonly trick: readonly Tile[];
  readonly first?: number;
  readonly hand: readonly Tile[];
  /** Who has the turn; nobody while it is left out. */
  readonly turn?: number | undefined;
  readonly bids?: readonly number[];
  /** The tricks each has, without this one. */
  readonly taken?: readonly number[];
  /** Who takes the trick once it is whole. */
  readonly taker?: number;
  readonly dealer?: number;
  /** The seats the server plays for. */
  readonly auto?: readonly number[];
  /** The match is over. */
  readonly ended?: boolean;
}

const tileOf = ([side1, side2]: Tile) => ({ side1, side2 });

function snapshotOf(moment: RoomMoment, seq: number, people: readonly Partial<RoomSeatView>[]): ServerEvent {
  const { round = 7, done, trumpLead = false, trick, first = 1, hand, turn, taker = 0, bids = [2, 2, 2, 2], taken = [0, 0, 0, 0], dealer = 0, auto = [], ended = false } = moment;
  // With its fourth tile a trick is counted and off the table: the client holds it there by itself.
  const whole = trick.length === 4;
  const plays = trick.map((tile, nth) => ({ playerIndex: (first + nth) % 4, tile: tileOf(tile), ...(nth === 0 && tile[0] !== tile[1] ? { declaredNumber: tile[0] } : {}) }));
  const tricks = done + (whole ? 1 : 0);
  const [lead] = trick;
  const snapshot = {
    gameId: "r1", phase: ended ? "gameEnd" : tricks === 7 ? "roundEnd" : "playing", currentRound: round, totalRounds: 7, dealerIndex: dealer, currentPlayerIndex: turn ?? taker, trickLeaderIndex: first,
    isTrumpLead: trumpLead, isAceLead: false, ...(!whole && lead !== undefined ? { leadTile: tileOf(lead), requiredNumber: lead[0] } : {}),
    currentTrick: whole ? [] : plays,
    completedTricks: Array.from({ length: tricks }, () => (whole ? plays : [])),
    trickWinners: Array.from({ length: tricks }, () => taker), trickValidations: [],
    players: NAMES.map((_, index) => ({
      playerId: `p${index}`, name: `Player ${index}`, seatIndex: index, isAI: people[index]?.isAI ?? false, status: auto.includes(index) ? "auto_play" : "active", connectionState: "connected", inactiveScore: 0, autoPlayEnabled: false,
      bid: bids[index], tricksWon: taken[index]! + (whole && index === taker ? 1 : 0), totalScore: 40 + index * 10, handCount: 7 - done - (plays.some(({ playerIndex }) => playerIndex === index) ? 1 : 0)
    })),
    eventSeq: seq, ...(turn === undefined ? {} : { turnId: `t${seq}`, deadlineAt: Date.now() + 24_000 }), viewerPlayerId: "p0", hand: hand.map(tileOf)
  };
  return { type: "STATE_SNAPSHOT", roomId: "r1", seq, serverNow: Date.now(), snapshot } as unknown as ServerEvent;
}

export interface RoomTable {
  /** The next moment of the game comes from the server. */
  readonly show: (moment: RoomMoment) => void;
  /** The server refuses what the player did. */
  readonly refuse: () => void;
  /** The tiles the player has put down, as the server was told. */
  readonly moves: readonly unknown[];
  /** What the player has reacted with, as the server was told. It answers nothing by itself. */
  readonly reactions: readonly string[];
  /** The gifts it was asked to send. Neither does it answer these. */
  readonly gifts: readonly GiftRequest[];
  /** The backs it was asked to open with Crystal Eye. To these it says nothing either. */
  readonly eyes: readonly EyeAsk[];
  /** What is told of the four from now on. */
  readonly seat: (people: readonly Partial<RoomSeatView>[]) => void;
  /** Any other event of the server. */
  readonly tell: (event: ServerEvent) => void;
}

/** A press on a back, as the server is told of it. */
export interface EyeAsk extends EyePress {
  readonly requestId: string;
}

/** `slams`: the effect each of the four wears. `answers`: what the server says at a path; at any other it knows nothing. `people`: what else is told of the four, instead of an account's name, avatar and look. */
export async function openRoomTable(page: Page, moment: RoomMoment, slams: readonly (string | undefined)[] = [], answers: Readonly<Record<string, unknown>> = {}, people: readonly Partial<RoomSeatView>[] = []): Promise<RoomTable> {
  let now = moment;
  let seq = 1;
  let socket: WebSocketRoute | null = null;
  const moves: unknown[] = [];
  const reactions: string[] = [];
  const gifts: GiftRequest[] = [];
  const eyes: EyeAsk[] = [];
  const send = (event: object): void => socket?.send(JSON.stringify(event));
  const seats = NAMES.map<RoomSeatView>((displayId, index) => {
    const loadout: PublicLoadout = slams[index] === undefined ? {} : { slam: slams[index] };
    return { index, kind: "human", displayId, isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, loadout, ...people[index] };
  });
  const roomOf = (seats: readonly RoomSeatView[]) => ({ id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "IN_GAME", seatsFilled: 4, seatsTotal: 4, hostDisplayId: "Marta", createdAt: Date.now(), expiresAt: Date.now() + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats });
  let room = roomOf(seats);
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await page.route(
    // The pictures of crests come from whoever serves them, before the table opens or later.
    (url) => Number(url.port) === serverPort && !url.pathname.startsWith("/teams/crest/"),
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, body: JSON.stringify(answer ?? {}) });
    }
  );
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; clientTime?: number; move?: unknown; reactionId?: string };
        const { type, clientTime, move, reactionId } = message;
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "SUBMIT_MOVE") moves.push(move);
        if (type === "SEND_REACTION") reactions.push(reactionId!);
        if (type === "SEND_GIFT") gifts.push(message as unknown as GiftRequest);
        if (type === "OPEN_EYE") eyes.push(message as unknown as EyeAsk);
        if (type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        send({ type: "LOBBY_STATE", rooms: [], onlineCount: 4 });
        send({ type: "ROOM_VIEW", room });
        send(snapshotOf(now, seq, people));
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(moment.hand.length);
  return {
    show: (next) => {
      now = next;
      send(snapshotOf(next, (seq += 1), people));
    },
    refuse: () => send({ type: "ERROR", code: "MOVE_REJECTED", message: "refused", requestId: "r" }),
    moves,
    reactions,
    gifts,
    eyes,
    seat: (next) => {
      room = roomOf(seats.map((seat, index) => ({ ...seat, ...next[index] })));
      send({ type: "ROOM_VIEW", room });
    },
    tell: send
  };
}
