import { createHash } from "node:crypto";

import { tileKey, type DominoTile } from "@domino-poker/core";
import { CLASSIC_CONFIG, type ClassicState, type Seat } from "@domino-poker/core/classic";
import { autoBid, autoMove, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { cup, type ServerEvent } from "@domino-poker/shared";
import { expect } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import type { SequencedRoomEvent } from "../../src/rooms/RoomEngine.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import type { MatchStartedRecord } from "../../src/storage/StoragePort.js";
import type { LightningOwners } from "../../src/store/lightning.js";
import type { EyeOwners } from "../../src/teams/eyeTeams.js";
import { ClassicWorld, firstLegal } from "../classic/classicWorld.js";
import { FakeClock } from "../cup/fakeClock.js";
import { isOver, NetWorld, type TableMessage } from "../cup/netWorld.js";
import { FOUR, hex, SEED } from "../cup/tableWorld.js";
import { publicKeyOf } from "../cup/keys.js";

/**
 * A whole game of each kind behind the real gateway, with everything that was
 * sent to anyone and, beside each frame, what was true at that instant. The
 * truth is read from the game itself, never from a frame.
 */

export interface Tile {
  readonly side1: number;
  readonly side2: number;
}

/** What is so at the table at one instant, whoever may know it. */
export interface Truth {
  /** Every seat's hand, seat 0 first; empty while nothing is hidden. */
  readonly hands: readonly (readonly Tile[])[];
  /** Each seat's charged tile, once its owner may know it. */
  readonly charged: readonly (Tile | undefined)[];
  readonly revealed: readonly { readonly seat: number; readonly tile: Tile }[];
}

export interface Sent {
  /** The receiver's seat; `null` for a spectator and anyone else without one. */
  readonly seat: Seat | null;
  readonly payload: string;
  readonly truth: Truth;
}

export interface WholeGame {
  readonly sent: readonly Sent[];
  readonly logged: readonly string[];
  /** What no client and no log line may hold any part of. */
  readonly seeds: readonly string[];
}

const NOTHING: Truth = { hands: [], charged: [], revealed: [] };

function truthOf(hands: Truth["hands"], lightning: MultiplayerGameState["lightning"] | ClassicState["lightning"]): Truth {
  return {
    hands,
    charged: [0, 1, 2, 3].map((seat) => lightning?.charges.find((charge) => charge.seat === seat)?.tile),
    revealed: lightning?.revealed ?? []
  };
}

const dominoPokerTruth = (state: MultiplayerGameState): Truth => truthOf(state.coreState.players.map((player) => player.hand), state.lightning);

/** The seat of one of the four accounts; nobody else has one. */
export const seatOf = (userId: string | undefined): Seat | null => {
  const at = FOUR.findIndex((name) => name === userId);
  return at < 0 ? null : (at as Seat);
};

type Connection = GatewayConnection & { readonly userId: string | undefined; readonly frames: string[] };

/** Every frame of every connection opened from now on, told as it is sent, with the account it is sent to; a guest has none. */
export function overhear(gateway: WebSocketGateway, onFrame: (userId: string | undefined, payload: string) => void): void {
  const open = gateway.open.bind(gateway);
  gateway.open = (connection) => {
    const { frames, userId } = connection as Connection;
    frames.push = (...payloads) => {
      payloads.forEach((payload) => onFrame(userId, payload));
      return Array.prototype.push.apply(frames, payloads);
    };
    open(connection);
  };
}

/** Whoever of the accounts asked about is named here owns Lightning. */
export const owning =
  (...names: readonly string[]): LightningOwners =>
  async (userIds) =>
    new Set(userIds.filter((userId) => names.includes(userId)));

export interface GameOptions {
  /** Left out: a server that never asks. */
  readonly owners?: LightningOwners;
  /** Who has Crystal Eye in a room, and with which team. Left out: a server that never asks. */
  readonly eye?: EyeOwners;
}

// ---- Domino Poker, in a room ----

export const ROOM_SEED = "5f0c2a9be71d4836a4c1d29e60b7f358";

export class Player implements GatewayConnection {
  readonly frames: string[] = [];

  constructor(
    readonly id: string,
    readonly userId: string | undefined
  ) {}

  send(event: ServerEvent): void {
    this.frames.push(JSON.stringify(event));
  }

  close(): void {
    /* no-op */
  }

  events(): ServerEvent[] {
    return this.frames.map((frame) => JSON.parse(frame) as ServerEvent);
  }

  typed<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }>[] {
    return this.events().filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type);
  }
}

/** A server with rooms on a clock the test moves, at the tempo of the real one. */
export class RoomWorld {
  readonly clock = new FakeClock();
  readonly started: MatchStartedRecord[] = [];
  readonly events: SequencedRoomEvent[] = [];
  readonly gateway: WebSocketGateway;
  readonly rooms: RoomManager;
  /** The room that was made last. */
  roomId = "";
  private connections = 0;
  private requests = 0;
  private made = 0;

  constructor(options: GameOptions & { readonly preGameDelayMs?: number; readonly mayStartGame?: () => boolean; readonly seed?: string } = {}) {
    const clock = this.clock.now;
    const displayIds = new DisplayIdRegistry();
    this.rooms = new RoomManager({
      clock,
      displayIds,
      createRoomId: () => (this.roomId = `room-${(this.made += 1)}`),
      createRoomCode: () => `CODE${this.made}`,
      createSeed: () => options.seed ?? ROOM_SEED,
      createTurnScheduler: this.clock.createScheduler,
      preGameDelayMs: options.preGameDelayMs ?? 10_000,
      botPaceMs: 800,
      trickPauseMs: 1_700,
      onMatchStarted: (record) => this.started.push(record),
      onMatchEvents: (events) => this.events.push(...events)
    });
    const router = new CoreMessageRouter({
      rooms: this.rooms,
      chat: new LobbyChat({ clock }),
      ...(options.mayStartGame !== undefined ? { mayStartGame: options.mayStartGame } : {}),
      ...(options.owners !== undefined ? { lightningOwners: options.owners } : {}),
      ...(options.eye !== undefined ? { eyeOwners: options.eye } : {})
    });
    this.gateway = new WebSocketGateway({
      clock,
      displayIds,
      router,
      createReconnectToken: () => "token",
      resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" })
    });
    this.rooms.setUserIdResolver((clientId) => this.gateway.getUserId(clientId));
    this.rooms.setGameUpdateSink((roomId, events) => router.deliverServerGameUpdate(this.gateway, roomId, events, clock()));
  }

  /** The device is the account's own, so a second connection of an account takes the first one's place. */
  async connect(userId: string | undefined, reconnect = false, device = `device-${userId ?? "guest"}`): Promise<Player> {
    const player = new Player(`conn-${(this.connections += 1)}`, userId);
    this.gateway.open(player);
    this.say(player, {
      type: "HELLO",
      protocolVersion: "1",
      clientBuild: "test",
      clientId: device,
      ...(userId !== undefined ? { authToken: userId } : {}),
      ...(reconnect ? { reconnectToken: "token" } : {})
    });
    await flush();
    expect(player.typed("WELCOME")).toHaveLength(1);
    return player;
  }

  say(player: Player, message: Record<string, unknown>): void {
    this.gateway.message(player, JSON.stringify(message));
  }

  state(): MultiplayerGameState | undefined {
    const { engines } = this.rooms as unknown as { readonly engines: ReadonlyMap<string, { getGameState(): MultiplayerGameState }> };
    return engines.get(this.roomId)?.getGameState();
  }

  /** The room with everyone in their seat, one below the other, and the rest filled with bots; the first is its host. */
  async seat(players: readonly Player[], numberOfRounds = 3): Promise<void> {
    const [host, ...others] = players;
    this.say(host!, { type: "CREATE_ROOM", numberOfRounds });
    others.forEach((player, index) => this.say(player, { type: "JOIN_ROOM", roomId: this.roomId, seatIndex: index + 1 }));
    if (players.length < 4) this.say(host!, { type: "FILL_SEATS_WITH_BOTS" });
    await flush();
  }

  async start(host: Player): Promise<void> {
    this.say(host, { type: "START_GAME" });
    await flush();
  }

  /** One step: whoever of `players` has the turn makes a move the game allows; with nobody, the next timer fires. */
  step(players: readonly Player[]): void {
    const state = this.state();
    const turn = state?.currentTurn;
    const mover = turn === undefined ? undefined : players.find((player) => String((seatOf(player.userId) ?? -1) + 1) === turn.playerId);
    if (state === undefined || turn === undefined || mover === undefined) {
      const next = this.clock.nextFireAt();
      if (next === undefined) throw new Error("No timer is waiting.");
      this.clock.advance(next - this.clock.now());
      return;
    }
    const request = { roomId: this.roomId, turnId: turn.turnId, requestId: `r${(this.requests += 1)}` };
    this.say(
      mover,
      turn.phase === "bidding"
        ? { type: "SUBMIT_BID", ...request, bid: autoBid(state, turn.playerId)!.bid }
        : { type: "SUBMIT_MOVE", ...request, move: autoMove(state, turn.playerId) }
    );
  }
}

/** Lets every promise that can end, end. */
export const flush = async (): Promise<void> => {
  for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
};

/**
 * Four accounts: the fourth never moves, so the clock moves for it, and the
 * third drops as soon as a tile is face up and comes back. A fifth account and
 * a guest look at the room from the lobby.
 */
export async function playRoom(options: GameOptions = {}): Promise<WholeGame & { readonly world: RoomWorld }> {
  const world = new RoomWorld(options);
  const sent: Sent[] = [];
  /** An event is sent after what it tells, and again to whoever comes back: it is held against what was so when it happened. */
  const then = new Map<number, Truth>();
  const record = world.events.push.bind(world.events);
  world.events.push = (...events) => {
    events.forEach(({ seq }) => then.set(seq, dominoPokerTruth(world.state()!)));
    return record(...events);
  };
  overhear(world.gateway, (userId, payload) => {
    const event = JSON.parse(payload) as ServerEvent;
    const state = world.state();
    const now = state === undefined ? NOTHING : dominoPokerTruth(state);
    sent.push({ seat: seatOf(userId), payload, truth: event.type === "GAME_EVENT" ? then.get(event.seq)! : now });
  });

  const [ann, ben, cid, dan] = [await world.connect("ann"), await world.connect("ben"), await world.connect("cid"), await world.connect("dan")];
  const others = [await world.connect("eve"), await world.connect(undefined)];
  await world.seat([ann, ben, cid, dan]);
  others.forEach((other) => world.say(other, { type: "VIEW_ROOM", roomId: world.roomId }));
  await world.start(ann);
  others.forEach((other) => world.say(other, { type: "VIEW_ROOM", roomId: world.roomId }));

  let third = cid;
  let cameBack = false;
  for (let steps = 0; world.state() !== undefined; steps += 1) {
    if (steps > 2_000) throw new Error("The game did not end.");
    const { coreState, lightning } = world.state()!;
    // Without Lightning no tile is ever face up: then it drops in the second round.
    if (!cameBack && ((lightning?.revealed.length ?? 0) > 0 || coreState.currentRound === 2)) {
      cameBack = true;
      world.gateway.close(third);
      world.step([ann, ben]);
      third = await world.connect("cid", true);
      world.say(third, { type: "PLAYER_RESUME", roomId: world.roomId });
      world.say(third, { type: "REQUEST_SNAPSHOT", roomId: world.roomId, lastSeq: 0 });
      world.say(third, { type: "REQUEST_SNAPSHOT", roomId: world.roomId });
      others.forEach((other) => world.say(other, { type: "REQUEST_SNAPSHOT", roomId: world.roomId }));
    }
    world.step([ann, ben, third]);
  }
  expect(third.typed("GAME_EVENT").map((entry) => entry.event.type)).toContain("GAME_OVER");
  return { world, sent, logged: [], seeds: [ROOM_SEED] };
}

// ---- Classic, in a room ----

export const CLASSIC_SEED = "c83e61f7a20b4d95b6e8f04a7d1c2935";

/** Four accounts, a spectator with an account and a guest who watches; the second drops in the match and comes back. */
export async function playClassicRoom(options: GameOptions = {}): Promise<WholeGame & { readonly world: ClassicWorld }> {
  const world = new ClassicWorld({ tables: "live", seeds: () => CLASSIC_SEED, ...(options.owners !== undefined ? { lightningOwners: options.owners } : {}) });
  const sent: Sent[] = [];
  const game = (): ClassicState | undefined => {
    const { tables } = world.live as unknown as { readonly tables: ReadonlyMap<string, { readonly table: { readonly game: ClassicState } }> };
    return [...tables.values()][0]?.table.game;
  };
  const truth = (): Truth => {
    const state = game();
    return state?.phase.kind === "playing" ? truthOf(state.phase.hands, state.lightning) : NOTHING;
  };
  overhear(world.gateway, (userId, payload) => sent.push({ seat: seatOf(userId), payload, truth: truth() }));

  const [ann, ben, cid, dan, eve] = (await world.connectAll([...FOUR, "eve"])) as [ClassicClient, ClassicClient, ClassicClient, ClassicClient, ClassicClient];
  const guest = await world.connect(undefined);
  const roomId = await world.roomOf(ann, 100, 100);
  [eve, guest].forEach((viewer) => viewer.view(roomId));
  ([ben, cid, dan] as const).forEach((client, index) => client.sit(roomId, (index + 1) as Seat));
  await world.settle();
  await world.advance(CLASSIC_CONFIG.countdownMs);
  expect(ann.room()!.room.state).toBe("PLAYING");

  const over = (): boolean => ann.room()!.room.state !== "PLAYING";
  await world.playOut(roomId, [ann, ben, cid, dan], () => (game()?.lightning?.revealed.length ?? 0) > 0 || game()?.round === 2, firstLegal);
  ben.drop();
  await world.settle();
  const again = await world.connect("ben", { inPlaceOf: ben });
  await world.settle();
  await world.playOut(roomId, [ann, again, cid, dan], over, firstLegal);
  return { world, sent, logged: world.logged, seeds: [CLASSIC_SEED] };
}

type ClassicClient = Awaited<ReturnType<ClassicWorld["connect"]>>;

// ---- a table of the cup ----

export const CUP_STAGE = 2;
export const CUP_TABLE = 7;

/** The game of the one table that is open, as the server has it. */
export function gameAtTable(world: NetWorld): MultiplayerGameState | undefined {
  const { tables } = world.tables as unknown as { readonly tables: ReadonlyMap<string, { readonly host: { readonly engine: { getGameState(): MultiplayerGameState } } }> };
  return [...tables.values()][0]?.host.engine.getGameState();
}

/** Four accounts and a watcher; the fourth never moves, and the second drops in the match and comes back. */
export async function playCupTable(options: { readonly lightningSeats?: readonly Seat[] } = {}): Promise<WholeGame & { readonly world: NetWorld }> {
  const world = new NetWorld();
  const sent: Sent[] = [];
  const truth = (): Truth => {
    const game = gameAtTable(world);
    if (game === undefined) return NOTHING;
    const now = dominoPokerTruth(game);
    // Round 1 is dealt before the start, and until then not even the owner may know what of theirs is charged.
    return world.clock.now() < world.inputs[0]!.startsAt ? { ...now, charged: [] } : now;
  };
  overhear(world.gateway, (userId, payload) => sent.push({ seat: seatOf(userId), payload, truth: truth() }));

  const clients = await world.connectAll(FOUR);
  const eve = await world.connect("eve");
  const key = world.open({ stage: CUP_STAGE, tableNo: CUP_TABLE, startsIn: 5_000, ...options });
  expect(eve.watch(key)).toMatchObject({ ok: true });

  const [ann, ben, cid] = clients as [CupClient, CupClient, CupClient];
  const shown = (): boolean => ann.table()!.view.game.currentRound === 2 || truth().revealed.length > 0;
  world.play([ann, ben, cid], shown);
  ben.drop();
  const again = await world.connect("ben", { inPlaceOf: ben });
  world.play([ann, again, cid], () => isOver(ann));
  return { world, sent, logged: world.logged, seeds: [hex(SEED)] };
}

type CupClient = Awaited<ReturnType<NetWorld["connect"]>>;

// ---- the same as before ----

/**
 * A frame as it was when the fingerprints were recorded, before a person was told by a public
 * key: the cup said the account's id in its place, Classic said nothing. So the rest of every
 * frame is still compared byte for byte.
 */
const asBeforeKeys = (payload: string): string =>
  payload.startsWith('{"type":"CLASSIC_')
    ? payload.replace(/,"publicKey":(?:"[0-9a-f]{32}"|null)/gu, "")
    : payload.replace(/"publicKey":"([0-9a-f]{32})"/gu, (_all, key: string) => `"userId":"${[...FOUR, "eve"].find((name) => publicKeyOf(name) === key)}"`);

/** Up to 8.7 a 0-6 led as a 6 was sent as an ace. Nothing else about it was different. */
const asBeforeSix = (payload: string): string =>
  JSON.stringify(JSON.parse(payload), (_key, value: unknown) => (isZeroSixLedAsSix(value) ? { ...value, isAceLead: true } : value));

const isZeroSixLedAsSix = (value: unknown): value is object => {
  if (typeof value !== "object" || value === null || !("isAceLead" in value)) return false;
  const { leadTile, requiredNumber } = value as { leadTile?: DominoTile; requiredNumber?: number };
  return requiredNumber === 6 && leadTile !== undefined && tileKey(leadTile) === "0-6";
};

/**
 * Up to 10.2 a room and a table of the cup went on 800 ms after a trick whose last tile a person laid, or the clock for
 * them, as if it had ended none; now they rest the 1700 ms that they rest after the server's own. So every moment that came
 * after such a trick was 900 ms earlier for each one before it. Nothing else about it was different.
 */
function asBeforePause(sent: readonly Sent[]): (payload: string) => string {
  /** By number: whoever comes back to a room is sent an event again, at a later moment. */
  const endedAt = new Map<number, number>();
  for (const { payload } of sent) {
    const message = JSON.parse(payload) as ServerEvent | TableMessage;
    if (!personEndedTrick(message)) continue;
    const number = message.type === "GAME_EVENT" ? message.seq : message.v;
    if (!endedAt.has(number)) endedAt.set(number, message.serverNow);
  }
  const CLOCK_START = 1_000_000;
  const { moveClockMs, dealPauseMs, roundPauseMs } = cup.CUP_CONFIG;
  /** Moments still to come, by how long before them they were set: a turn's end, when an idle room goes, and what a table of the cup shows. */
  const inRoom: Readonly<Record<string, number>> = { deadlineAt: 10_000, expiresAt: 3_600_000 };
  const inCup: Readonly<Record<string, number>> = { deadlineAt: moveClockMs, dealing: dealPauseMs, round_result: roundPauseMs };
  const before = (moment: number): number => moment - 900 * [...endedAt.values()].filter((end) => end < moment).length;
  return (payload) => {
    const ahead = payload.startsWith('{"type":"CUP_') ? inCup : inRoom;
    return JSON.stringify(
      JSON.parse(payload, function (this: { readonly kind?: string }, key, value: unknown) {
        if (typeof value !== "number" || value < CLOCK_START) return value;
        const setBefore = ahead[key === "until" ? this.kind! : key] ?? 0;
        return before(value - setBefore) + setBefore;
      })
    );
  };
}

/** Whether a trick ended with it that the server did not end by itself. The four of `playRoom` are all people; at a table of the cup the autopilot plays for the fourth in the end. */
function personEndedTrick(message: ServerEvent | TableMessage): message is Extract<ServerEvent, { type: "GAME_EVENT" }> | TableMessage {
  if (message.type === "GAME_EVENT") return message.event.type === "TRICK_COMPLETED";
  if (message.type !== "CUP_TABLE" || !message.events.some(({ type }) => type === "trick")) return false;
  const mover = message.view.seats[message.events.find(({ type }) => type === "move")!.seat]!;
  return message.events.some(({ type }) => type === "timeout") || (mover.kind === "user" && mover.control === "player");
}

/** Everything that was sent, but the frames with an id made up anew every time: the server's for a connection, the test's for a request. */
export function fingerprint(game: WholeGame): string {
  const beforePause = asBeforePause(game.sent);
  const said = game.sent.filter(({ payload }) => !/^\{"type":"(WELCOME|CUP_TABLE_REPLY)"/u.test(payload));
  return `${said.length} ${createHash("sha256").update(said.map(({ seat, payload }) => `${seat}${asBeforeKeys(asBeforeSix(beforePause(payload)))}`).join("\n")).digest("hex").slice(0, 16)}`;
}
