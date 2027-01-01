import { once } from "node:events";

import { cup, PROTOCOL_VERSION, type PublicLoadout, type ServerEvent, type StateSnapshotEvent } from "@domino-poker/shared";
import { expect } from "vitest";

import { playsOf, type Play, type Seen } from "../../../../tools/load-test/src/plays.js";
import type { Account, Server } from "./server.js";

/** Pages that play Domino Poker by themselves, at the table of a room and at one of the Weekly Challenge. */

type Snapshot = StateSnapshotEvent["snapshot"];
type Frame = ServerEvent | cup.TableServerMessage;
type Told<Type extends Frame["type"]> = Extract<Frame, { readonly type: Type }>;

/** A table as whoever sits at it sees it. */
export type View = Seen & Pick<Snapshot, "currentRound" | "ownEye" | "eyeTiles"> & {
  /** What each seat wears, if anything. */
  readonly looks: readonly (PublicLoadout | undefined)[];
};

export interface Page {
  readonly name: string;
  /** What it is called at the tables: an account by its name, a guest by a number. */
  readonly displayId: string;
  say(message: object): void;
  /** The last message of a type, once there is one. */
  told<Type extends Frame["type"]>(type: Type): Promise<Told<Type>>;
  /** Its table, once it is like this. */
  sees(what: string, isIt: (view: View) => boolean): Promise<View>;
  close(): Promise<void>;
}

/** By the id a browser has chosen: the word by which the server knows it again, whatever release that is. */
const reconnectTokens = new Map<string, string>();
let requests = 0;

/**
 * Whoever sits at a table says at once what they play. Who `usesEye` opens the first back of the next seat before that, in
 * each round and as soon as the server lets them. `who` is a name for a guest.
 */
export async function openPage(server: Server, who: Account | string, { usesEye = false } = {}): Promise<Page> {
  const [name, token] = typeof who === "string" ? [who, undefined] : [who.name, who.token];
  const line = await server.line("/ws");
  const last = new Map<Frame["type"], Frame>();
  let looks: View["looks"] = [];
  let view: View | undefined;
  let saidIn = "";
  /** What it says if the server refuses what it said last. */
  let refused: { readonly requestId: string; readonly otherwise: () => void } | undefined;

  const say = (message: object): void => line.send(JSON.stringify(message));
  const ask = (message: object, otherwise: () => void): void => {
    const requestId = `way-back-${(requests += 1)}`;
    refused = { requestId, otherwise };
    say({ ...message, requestId });
  };
  const play = (words: Words, [first, ...rest]: readonly Play[]): void => {
    if (first !== undefined) ask("bid" in first ? words.bid(first.bid) : words.move(first.move), () => play(words, rest));
  };
  const look = (seen: View, words: Words): void => {
    view = seen;
    const opens = usesEye && seen.ownEye === "ready";
    const turn = `${seen.turnId}, ${opens ? "the Eye" : "the game"}`;
    const plays = playsOf(seen);
    if (plays.length === 0 || turn === saidIn) return;
    saidIn = turn;
    if (opens) ask(words.eye((seen.currentPlayerIndex + 1) % 4), () => undefined);
    else play(words, plays);
  };
  const hear = (frame: Frame): void => {
    last.set(frame.type, frame);
    if ("room" in frame && typeof frame.room === "object") looks = frame.room.seats.map(({ loadout }) => loadout);
    if (frame.type === "STATE_SNAPSHOT") look({ ...frame.snapshot, looks }, wordsOfRoom(frame));
    else if (frame.type === "CUP_TABLE") {
      // Left out where something has just happened at the table.
      if (frame.events.length === 0) looks = frame.view.seats.map((seat) => (seat.kind === "user" ? seat.loadout : undefined));
      look(viewOfCup(frame, looks), wordsOfCup(frame));
    } else if ((frame.type === "ERROR" || (frame.type === "CUP_TABLE_REPLY" && !frame.ok)) && frame.requestId === refused?.requestId) refused?.otherwise();
  };
  line.on("message", (data) => hear(JSON.parse(String(data)) as Frame));

  const told: Page["told"] = async <Type extends Frame["type"]>(type: Type) => {
    await expect.poll(() => last.has(type), { message: `${name} is told ${type}; so far: ${[...last.keys()].join(", ")}`, timeout: 120_000 }).toBe(true);
    return last.get(type) as Told<Type>;
  };
  const known = reconnectTokens.get(name);
  say({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "way-back", clientId: name, capabilities: [cup.CUP_CAPABILITY], ...(token === undefined ? {} : { authToken: token }), ...(known === undefined ? {} : { reconnectToken: known }) });
  const { displayId, reconnectToken } = await told("WELCOME");
  reconnectTokens.set(name, reconnectToken);
  return {
    ...{ name, displayId, say, told },
    sees: async (what, isIt) => {
      let found: View | undefined;
      await expect.poll(() => (found ??= view !== undefined && isIt(view) ? view : undefined) !== undefined, { message: `${name} sees ${what}`, timeout: 240_000, interval: 20 }).toBe(true);
      return found!;
    },
    close: async () => {
      line.close();
      await once(line, "close");
    }
  };
}

/** How a bid, a move and a press with the Eye are said at a table. */
interface Words {
  bid(bid: number): object;
  move(move: Extract<Play, { readonly move: unknown }>["move"]): object;
  eye(seat: number): object;
}

const wordsOfRoom = ({ roomId, snapshot: { turnId } }: StateSnapshotEvent): Words => ({
  bid: (bid) => ({ type: "SUBMIT_BID", roomId, turnId, bid }),
  move: (move) => ({ type: "SUBMIT_MOVE", roomId, turnId, move }),
  eye: (seat) => ({ type: "OPEN_EYE", roomId, turnId, seat, back: 0 })
});

const wordsOfCup = ({ view: { cupId, stage, tableNo, game } }: cup.SeatTableMessage): Words => {
  const about = { table: { cupId, stage, tableNo }, turnId: game.turnId };
  return {
    bid: (bid) => ({ type: "CUP_TABLE_BID", ...about, bid }),
    move: (move) => ({ type: "CUP_TABLE_MOVE", ...about, ...move }),
    eye: (seat) => ({ type: "CUP_TABLE_OPEN_EYE", ...about, seat, back: 0 })
  };
};

/** The seats of the cup by their numbers, for there nobody has an id. */
const viewOfCup = ({ view: { game, seats, you } }: cup.SeatTableMessage, looks: View["looks"]): View => ({
  ...game,
  ...you,
  players: seats.map(({ seat }) => ({ playerId: String(seat) })),
  viewerPlayerId: String(you.seat),
  looks
});

/** Four accounts at a table for one round, so that nobody waits for a bot. Answers the id of the game. */
export async function playTogether(server: Server, [host, ...guests]: readonly Account[]): Promise<string> {
  const hosts = await openPage(server, host!);
  const others = await Promise.all(guests.map((who) => openPage(server, who)));
  hosts.say({ type: "CREATE_ROOM", numberOfRounds: 1 });
  const { room } = await hosts.told("ROOM_CREATED");
  for (const [n, page] of others.entries()) {
    page.say({ type: "JOIN_ROOM", roomId: room.id, seatIndex: n + 1 });
    await page.told("ROOM_JOINED");
  }
  hosts.say({ type: "START_GAME" });
  for (const page of [hosts, ...others]) {
    await page.sees("the end of the game", ({ phase }) => phase === "gameEnd");
    await page.close();
  }
  return room.id;
}
