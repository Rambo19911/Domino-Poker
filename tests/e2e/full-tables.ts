import type { PlacedTile, Seat } from "@domino-poker/core/classic";
import type { classic, GiftId, GiftRequest, ReactionId, RoomSeatView, SeatGift } from "@domino-poker/shared";
import { expect, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

import { fullLine } from "../../apps/web/test/classic/lines";
import { human, listFrame, playingTable, roomFrame, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { reply, seatFrame, seatsOf, type SeatFrameInput } from "../../apps/web/test/cup/table/messages";
import { keyOf } from "../../apps/web/test/publicKey";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { serverPort } from "./ports";
import { openRoomTable } from "./room-table";

// Not a `*.spec.ts` file, so Playwright does not collect it as a test. The tables of the three
// online games, whose server is the test, as full as they can be: what stands on them besides
// the game (reactions, gifts) is measured against all that a player must see.

const TOKEN_KEY = "domino-poker-auth-token";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
export const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
];
export type Size = (typeof SIZES)[number];

/** What the account at the page has bought, and what the server says it is. */
const OWNED = ["stickers.respect"];
const ANSWERS = {
  "/auth/me": { user: { id: "e2e", publicKey: keyOf("e2e"), username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 5_000 },
  "/store/owned": { owned: OWNED },
  "/store/loadout": { loadout: {}, public: {}, saved: true }
};

export interface OpenTable {
  /** The server says that a seat has reacted. */
  readonly react: (seat: number, id: ReactionId) => void;
  readonly refuse: (code: "reaction_not_owned" | "reaction_rate_limited") => void;
  /** What the server was told: reactions, and tiles played. */
  readonly reactions: readonly string[];
  readonly moves: readonly unknown[];
  /** The gifts it was asked to send. */
  readonly gifts: readonly GiftRequest[];
  /** The table is told of a gift, and has it from then on. */
  readonly give: (fromSeat: number, toSeat: number, giftId: GiftId) => void;
  /** The last gift asked for is paid, and the table is told; or it is not taken. */
  readonly takeGift: () => void;
  readonly refuseGift: (code: string) => void;
}
export type Gifts = Readonly<Record<number, SeatGift>>;
/** `gifts`: what the seats have already. */
type Open = (page: Page, gifts?: Gifts) => Promise<OpenTable>;

/** What a table's server keeps of its gifts. `tell` sends the gift, and then the table with it. */
function giftsOf(before: Gifts, tell: (gift: { readonly fromSeat: number; readonly toSeat: number; readonly giftId: GiftId }) => void) {
  const now: Record<number, SeatGift> = { ...before };
  const asked: GiftRequest[] = [];
  const give = (fromSeat: number, toSeat: number, giftId: GiftId): void => {
    now[toSeat] = { giftId, count: (now[toSeat]?.count ?? 0) + 1 };
    tell({ fromSeat, toSeat, giftId });
  };
  return { now, asked, give, take: () => give(0, asked.at(-1)!.toSeat, asked.at(-1)!.giftId) };
}

const signIn = (page: Page) => page.addInitScript((key) => localStorage.setItem(key, "e2e"), TOKEN_KEY);

/** All that can be worn at an avatar: with it, least room is left. */
const WORN = { title: "title.table-legend", plate: "plate.gold", frame: "frame.gold-casino" };
/** The third of them is a guest. */
const PEOPLE = [{ publicKey: keyOf("e2e"), loadout: WORN }, { publicKey: keyOf("u-janis"), loadout: WORN }, {}, { publicKey: keyOf("u-cids"), loadout: WORN }] as const;

export const openDomino: Open = async (page, before = {}) => {
  await signIn(page);
  const people = (): Partial<RoomSeatView>[] => PEOPLE.map((one, seat) => ({ ...one, gift: gifts.now[seat] }));
  const gifts = giftsOf(before, (gift) => {
    table.tell({ type: "GIFT_RECEIVED", ...gift } as never);
    table.seat(people());
  });
  const table = await openRoomTable(page, { done: 0, trick: [[6, 4], [6, 2], [6, 3]], first: 1, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 0 }, [], ANSWERS, people());
  return {
    react: (seat, reactionId) => table.tell({ type: "REACTION_RECEIVED", seat, reactionId } as never),
    refuse: (code) => table.tell({ type: "ERROR", code, message: "no" } as never),
    reactions: table.reactions,
    moves: table.moves,
    gifts: table.gifts,
    give: gifts.give,
    takeGift: () => gifts.give(0, table.gifts.at(-1)!.toSeat, table.gifts.at(-1)!.giftId),
    refuseGift: (code) => table.tell({ type: "ERROR", code, message: "no" } as never)
  };
};

/** The tiles that Lightning turned up lie open too: here nothing more can be on a table. */
const openCup: Open = async (page, before = {}) => {
  let socket: WebSocketRoute | null = null;
  const reactions: string[] = [];
  const moves: unknown[] = [];
  let asked = "";
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  const open = (seat: 0 | 1 | 2 | 3, tiles: readonly (readonly [number, number])[]) => tiles.map(([side1, side2]) => ({ seat, tile: { side1, side2 } }));
  const input: SeatFrameInput = {
    seats: seatsOf({ 0: { bid: 2, avatar: "avatar-01", loadout: WORN, gift: before[0], patron: true }, 1: { bid: 1, gift: before[1] }, 2: { bid: 3, loadout: WORN, gift: before[2], patron: true }, 3: { bid: 0, presence: "online", loadout: WORN, gift: before[3], patron: true } }),
    game: {
      phase: "playing", currentPlayerIndex: 0, turnId: "t1", deadlineAt: 1_024_000, trickLeaderIndex: 1, requiredNumber: 6, leadTile: { side1: 6, side2: 4 },
      currentTrick: [[6, 4], [6, 2], [6, 3]].map(([side1, side2], nth) => ({ playerIndex: nth + 1, tile: { side1: side1!, side2: side2! }, ...(nth === 0 ? { declaredNumber: 6 } : {}) })),
      revealed: [...open(1, [[4, 4], [5, 1]]), ...open(2, [[5, 5], [4, 2]]), ...open(3, [[2, 2], [3, 1]])],
      eventSeq: 9
    } as never,
    hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]].map(([side1, side2]) => ({ side1: side1!, side2: side2! }))
  };
  const { cupId, stage, tableNo } = seatFrame(input).view;
  const gifts = giftsOf(before, (gift) => send({ type: "CUP_TABLE_GIFT", cupId, stage, tableNo, ...gift }));
  await mockCup(page, { ...STATES.playing, view: { ...STATES.playing.view, balance: ANSWERS["/auth/me"].balance } });
  for (const [path, body] of Object.entries(ANSWERS).slice(1)) await page.route((url) => Number(url.port) === serverPort && url.pathname === path, (route) => route.fulfill({ headers: CORS, body: JSON.stringify(body) }));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; requestId?: string; clientTime?: number; topics?: string[]; reactionId?: string; tile?: unknown };
        if (message.type === "PING") send({ type: "PONG", clientTime: message.clientTime, serverNow: Date.now() });
        if (message.type === "CUP_SUBSCRIBE") for (const topic of message.topics!) send({ type: "CUP_SNAPSHOT", v: 1, now: Date.now(), topic, data: null });
        if (message.type === "CUP_TABLE_REACTION_SEND") {
          asked = message.requestId!;
          reactions.push(message.reactionId!);
        }
        if (message.type === "CUP_TABLE_GIFT_SEND") {
          asked = message.requestId!;
          gifts.asked.push(message as unknown as GiftRequest);
        }
        if (message.type === "CUP_TABLE_MOVE") moves.push(message.tile);
        if (message.type !== "HELLO") return;
        send({ type: "WELCOME", sessionId: "e2e", playerId: "e2e", displayId: "#1", reconnectToken: "e2e", serverNow: Date.now() });
        send(seatFrame(input));
      });
    }
  );
  await page.goto("/");
  await expect(page.locator(".humanTileButton, .mpmHandTile")).toHaveCount(7);
  return {
    react: (seat, reactionId) => send({ type: "CUP_TABLE_REACTION", cupId, stage, tableNo, seat, reactionId }),
    refuse: (code) => send(reply(asked, code)),
    reactions,
    moves,
    gifts: gifts.asked,
    give: gifts.give,
    takeGift: () => {
      send(reply(asked));
      gifts.take();
    },
    refuseGift: (code) => send(reply(asked, code as never))
  };
};

const SITTING = [
  human("Marta", { avatar: "avatar-01", publicKey: keyOf("e2e"), loadout: WORN }),
  human("Janis", { avatar: "avatar-02", publicKey: keyOf("u-janis"), loadout: WORN }),
  human("Aleks77", { avatar: "avatar-03", loadout: WORN }),
  human("Cids", { avatar: "avatar-04", publicKey: keyOf("u-cids"), loadout: WORN })
] as unknown as classic.ClassicRoomView["seats"];

/** A long line, and hands that are still full. `you`: null for one who watches. */
export const openClassicAs = (you: Seat | null, turn: Seat = 0): Open => async (page, before = {}) => {
  let socket: WebSocketRoute | null = null;
  const reactions: string[] = [];
  const moves: unknown[] = [];
  const send = (message: object): void => socket?.send(JSON.stringify(message));
  const line = fullLine().slice(0, 21).map((tile, nth) => ({ ...tile, seat: (nth % 4) as Seat })) as PlacedTile[];
  const [end] = [line.at(-1)!.right];
  const hand = [[end, 6], [1, 2], [0, 6], [4, 4], [0, 1], [2, 2], [5, 5]].map(([side1, side2]) => ({ side1, side2 }));
  const table = () => playingTable({ turnClock: { opensAt: Date.now(), endsAt: Date.now() + 20_000 } }, { line: { tiles: line, first: 0 }, turn, handCounts: [7, 7, 7, 7], ...(you === null ? { hand: undefined } : { hand }) } as never);
  const room = () => roomFrame({ state: "PLAYING", seats: SITTING.map((seat, nth) => ({ ...seat, gift: gifts.now[nth] })) as never, pot: 0 }, you, Date.now());
  const gifts = giftsOf(before, (gift) => {
    send({ type: "CLASSIC_GIFT", roomId: "room-1", ...gift });
    send(room());
  });
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem("domino-poker-classic-tutorial", "used"));
  await page.route((url) => Number(url.port) === serverPort, (route) => {
    const answer = (ANSWERS as Readonly<Record<string, unknown>>)[new URL(route.request().url()).pathname];
    return route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, body: JSON.stringify(answer ?? {}) });
  });
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const message = JSON.parse(String(data)) as { type: string; clientTime?: number; reactionId?: string; tile?: unknown };
        const { type, clientTime, reactionId, tile } = message;
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: Date.now() });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: Date.now() });
        if (type === "CLASSIC_REACTION_SEND") reactions.push(reactionId!);
        if (type === "CLASSIC_GIFT_SEND") gifts.asked.push(message as unknown as GiftRequest);
        if (type === "CLASSIC_PLAY") moves.push(tile);
        if (type === "CLASSIC_LIST_SUBSCRIBE" && you === null) send(listFrame([summary({ owner: SITTING[0] as never, state: "PLAYING", seats: SITTING })], Date.now()));
        if (type !== (you === null ? "CLASSIC_VIEW" : "CLASSIC_LIST_SUBSCRIBE")) return;
        send(room());
        send(stateFrame(table(), you, Date.now()));
      });
    }
  );
  await page.goto("/#classic-rooms");
  if (you === null) await page.locator(".classicRoomWatch").click();
  await expect(page.locator(".classicLine .classicTile")).toHaveCount(21);
  // The beginning of the player's turn closes any card.
  if (you === turn) await expect(page.locator(".classicPill")).toBeVisible();
  const refuse = (code: string): void => send({ type: "CLASSIC_ERROR", code, roomId: "room-1" });
  return { react: (seat, reactionId) => send({ type: "CLASSIC_REACTION", roomId: "room-1", seat, reactionId }), refuse, reactions, moves, gifts: gifts.asked, give: gifts.give, takeGift: gifts.take, refuseGift: refuse };
};
export const GAMES = [
  { game: "domino", open: openDomino, skip: false, note: "" },
  { game: "classic", open: openClassicAs(0), skip: !CLASSIC_RUN, note: CLASSIC_RUN_NOTE },
  { game: "cup", open: openCup, skip: !CUP_RUN, note: CUP_RUN_NOTE }
] as const;

/** All that a player must see at a table: tiles, numbers, clocks, names and buttons. The rest is felt and faces. */
const MUST_BE_SEEN = [
  ".playedTileWithLabel", ".trickInfo", ".humanTileButton", ".hiddenTile", ".revealedTile", ".playerStats", ".yourTurnIndicator", ".hintButton", ".infoPanel", ".profileName", ".profileTitle", ".mpSeatStatus", ".cupTablePill", ".cupTableChatDock",
  ".mpmTrickTile", ".mpmHandTile", ".mpmBadge", ".mpmTableTopLabel", ".mpmSummary", ".mpmLeaveButton", ".mpmProfileTitle", ".cupTableChatToggle",
  ".classicTile", ".classicBack", ".classicRow", ".classicPill", ".classicChip", ".classicCount", ".classicChatToggle", ".classicRoundNo", ".classicChatDock",
  ".safeControls .uiIconButton", ".reactionButton", ".avatarRankBadge", ".autoPlayMark", ".sageMark"
].join(", ");

/** What of the table a part covers, in words; a hair's breadth is not covering. */
export function coveredBy(part: Locator): Promise<string[]> {
  return part.evaluate((element, seen) => {
    const at = element.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(seen)]
      .filter((each) => each !== element && !element.contains(each) && each.getClientRects().length > 0 && getComputedStyle(each).visibility !== "hidden")
      .filter((each) => {
        const box = each.getBoundingClientRect();
        return Math.min(box.right, at.right) - Math.max(box.left, at.left) > 0.5 && Math.min(box.bottom, at.bottom) - Math.max(box.top, at.top) > 0.5;
      })
      .map((each) => `${each.className} "${each.textContent?.slice(0, 20)}"`);
  }, MUST_BE_SEEN);
}
