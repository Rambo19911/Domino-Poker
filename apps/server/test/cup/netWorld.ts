import { cup, type GiftId, type PublicLoadout, type ServerEvent } from "@domino-poker/shared";
import { expect } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import type { SaidTexts } from "../../src/chat/SaidTexts.js";
import { CupTables, type CupTableOpening, type CupTableSink } from "../../src/cup/CupTables.js";
import type { CupTableCheckpoint, CupTableInput } from "../../src/cup/CupTableHost.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import type { GatewayExtension } from "../../src/net/GatewayExtension.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway, type MessageBudget } from "../../src/net/WebSocketGateway.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import type { WalletService } from "../../src/wallet/WalletService.js";
import { giftUuid } from "../reactions/purses.js";
import { FakeClock } from "./fakeClock.js";
import { publicKeyOf } from "./keys.js";
import { inputOf, PACE, type TableOptions, type Tile } from "./tableWorld.js";

/**
 * Cup tables behind the real gateway, on a fake clock. A test is a client: it
 * opens a connection, says HELLO, sends frames and reads the frames it is sent.
 * Tables are opened the way the cup's conductor will open them, and the sink
 * here stands in for that conductor.
 */

export type TableMessage = cup.SeatTableMessage;
export type PublicMessage = cup.PublicTableMessage;
export type Reply = cup.TableReplyMessage;
type Closed = Extract<cup.TableServerMessage, { readonly type: "CUP_TABLE_CLOSED" }>;
type WatchEnded = Extract<cup.TableServerMessage, { readonly type: "CUP_TABLE_WATCH_ENDED" }>;
export type ChatLine = Extract<cup.TableServerMessage, { readonly type: "CUP_TABLE_CHAT_MESSAGE" }>;
export type ChatHistory = Extract<cup.TableServerMessage, { readonly type: "CUP_TABLE_CHAT_HISTORY" }>;

const isCupFrame = (frame: { readonly type: string }): boolean => frame.type.startsWith(cup.CUP_MESSAGE_PREFIX);

/** A cup frame as its schema reads it. The schema names all a frame may carry, so the two must be equal. */
function readCupFrame(payload: string): cup.TableServerMessage {
  const raw: unknown = JSON.parse(payload);
  const parsed = cup.tableServerMessageSchema.parse(raw);
  expect(parsed, "a cup frame carries a field its schema does not name").toEqual(raw);
  return parsed;
}

let requests = 0;
export const nextRequestId = (): string => `req-${(requests += 1)}`;

export class Client implements GatewayConnection {
  /** Every frame sent down this connection, as its bytes, in order. */
  readonly frames: string[] = [];
  closedWith: { readonly code: number | undefined; readonly reason: string | undefined } | undefined;
  /** What the socket says is still unsent. */
  buffered = 0;
  private read = 0;
  private readonly cupRead: cup.TableServerMessage[] = [];

  constructor(
    readonly id: string,
    readonly clientId: string,
    /** The account it signs in as; a guest has none. */
    readonly userId: string | undefined,
    private readonly gateway: WebSocketGateway,
    private readonly onFrame: (to: Client, payload: string) => void
  ) {}

  send(event: ServerEvent): void {
    this.sendSerialized(JSON.stringify(event));
  }

  sendSerialized(payload: string): void {
    this.frames.push(payload);
    this.onFrame(this, payload);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
  }

  bufferedAmount(): number {
    return this.buffered;
  }

  // ---- what the client does ----

  say(message: unknown): void {
    this.gateway.message(this, typeof message === "string" ? message : JSON.stringify(message));
  }

  /** The socket closes at the client's end. */
  drop(): void {
    this.gateway.close(this);
  }

  /** Sends a request and returns the answer to it. Throws unless exactly one answer came. */
  ask(message: Record<string, unknown>): Reply {
    const before = this.replies().length;
    this.say(message);
    const answers = this.replies().slice(before);
    if (answers.length !== 1) {
      throw new Error(`Expected one answer to ${String(message.type)}, got ${answers.length}.`);
    }
    return answers[0]!;
  }

  bid(table: cup.TableKey, turnId: string, bid: number, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_BID", requestId, table, turnId, bid });
  }

  move(table: cup.TableKey, turnId: string, tile: Tile, declaredNumber?: number, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_MOVE", requestId, table, turnId, tile, ...(declaredNumber !== undefined ? { declaredNumber } : {}) });
  }

  /** Presses a back of `seat` with Crystal Eye. */
  openEye(table: cup.TableKey, turnId: string, seat: number, back = 0, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_OPEN_EYE", requestId, table, turnId, seat, back });
  }

  resume(table: cup.TableKey, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_RESUME", requestId, table });
  }

  watch(table: cup.TableKey, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_WATCH", requestId, table });
  }

  unwatch(requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_UNWATCH", requestId });
  }

  /** Writes a line into the chat of a table. */
  chat(table: cup.TableKey, text: string, requestId = nextRequestId()): Reply {
    return this.ask({ type: "CUP_TABLE_CHAT_SEND", requestId, table, text });
  }

  /** Reacts to a table. A sticker may be answered later: read `replies`. */
  react(table: cup.TableKey, reactionId: string, requestId = nextRequestId()): void {
    this.say({ type: "CUP_TABLE_REACTION_SEND", requestId, table, reactionId });
  }

  /** Gives a gift; `n` stands for its uuid. Its payment is answered later: read `replies`. */
  give(table: cup.TableKey, n: number, toSeat: number, giftId: GiftId = "gift.espresso", requestId = nextRequestId()): void {
    this.say({ type: "CUP_TABLE_GIFT_SEND", requestId, table, toSeat, giftId, uuid: giftUuid(n) });
  }

  /**
   * Plays the open turn if it is this client's, from nothing but the last table
   * message it was sent: bids 1, or plays the first tile of its hand the table
   * accepts. Returns whether it moved.
   */
  act(): boolean {
    const view = this.table()?.view;
    if (view === undefined || view.game.turnId === undefined || view.game.currentPlayerIndex !== view.you.seat) {
      return false;
    }
    const table = keyOf(view);
    const turnId = view.game.turnId;
    if (view.game.phase === "bidding") {
      return this.bid(table, turnId, 1).ok;
    }
    for (const tile of view.you.hand) {
      for (const declaredNumber of [undefined, tile.side1, tile.side2]) {
        if (this.move(table, turnId, tile, declaredNumber).ok) return true;
      }
    }
    throw new Error(`${this.id} holds no tile the table accepts.`);
  }

  // ---- what the client was sent ----

  /** The bytes of every cup frame but the answers to this connection's own requests: what it was told of its table. */
  told(from = 0): string[] {
    return this.frames.slice(from).filter((frame) => {
      const { type } = JSON.parse(frame) as { type: string };
      return isCupFrame({ type }) && type !== "CUP_TABLE_REPLY";
    });
  }

  /** What a client that comes back in this one's place says in HELLO. */
  session(): { readonly clientId: string; readonly reconnectToken: string } {
    const welcome = this.frames.map((frame) => JSON.parse(frame) as { type: string; reconnectToken?: string }).find((frame) => frame.type === "WELCOME");
    if (welcome?.reconnectToken === undefined) {
      throw new Error(`${this.id} was not welcomed.`);
    }
    return { clientId: this.clientId, reconnectToken: welcome.reconnectToken };
  }

  types(): string[] {
    return this.frames.map((frame) => (JSON.parse(frame) as { type: string }).type);
  }

  /** Every cup frame, each checked against the schema of what may be on the wire. */
  cupFrames(): cup.TableServerMessage[] {
    // Read each frame once: a match is thousands of looks at a few hundred frames.
    for (; this.read < this.frames.length; this.read += 1) {
      const frame = this.frames[this.read]!;
      if (isCupFrame(JSON.parse(frame) as { type: string })) {
        this.cupRead.push(readCupFrame(frame));
      }
    }
    return this.cupRead;
  }

  tables(): TableMessage[] {
    return this.cupFrames().filter((frame): frame is TableMessage => frame.type === "CUP_TABLE");
  }

  /** The last table message: all the client knows of its table. */
  table(): TableMessage | undefined {
    return this.tables().at(-1);
  }

  replies(): Reply[] {
    return this.cupFrames().filter((frame): frame is Reply => frame.type === "CUP_TABLE_REPLY");
  }

  closedTables(): Closed[] {
    return this.cupFrames().filter((frame): frame is Closed => frame.type === "CUP_TABLE_CLOSED");
  }

  /** The public table messages: what a connection that watches is sent. */
  publics(): PublicMessage[] {
    return this.cupFrames().filter((frame): frame is PublicMessage => frame.type === "CUP_TABLE_PUBLIC");
  }

  /** The last public table message: all a watcher knows of the table it watches. */
  watched(): PublicMessage | undefined {
    return this.publics().at(-1);
  }

  /** The lines of chat this connection was sent as they were written, in order. */
  lines(): ChatLine[] {
    return this.cupFrames().filter((frame): frame is ChatLine => frame.type === "CUP_TABLE_CHAT_MESSAGE");
  }

  /** "seat reaction" of each one this connection was told of, in order. */
  reactions(): string[] {
    return this.cupFrames().flatMap((frame) => (frame.type === "CUP_TABLE_REACTION" ? [`${frame.seat} ${frame.reactionId}`] : []));
  }

  /** "from>to gift" of each one this connection was told of, in order. */
  gifts(): string[] {
    return this.cupFrames().flatMap((frame) => (frame.type === "CUP_TABLE_GIFT" ? [`${frame.fromSeat}>${frame.toSeat} ${frame.giftId}`] : []));
  }

  /** The answers to its requests: "ok", or why not. */
  answers(): string[] {
    return this.replies().map((reply) => (reply.ok ? "ok" : reply.code));
  }

  histories(): ChatHistory[] {
    return this.cupFrames().filter((frame): frame is ChatHistory => frame.type === "CUP_TABLE_CHAT_HISTORY");
  }

  watchesEnded(): WatchEnded[] {
    return this.cupFrames().filter((frame): frame is WatchEnded => frame.type === "CUP_TABLE_WATCH_ENDED");
  }
}

export const keyOf = (key: cup.TableKey): cup.TableKey => ({ cupId: key.cupId, stage: key.stage, tableNo: key.tableNo });

/** The conductor's part: it is handed checkpoints and results, and says when a checkpoint is saved. */
export class RecordingSink implements CupTableSink {
  readonly checkpoints: CupTableCheckpoint[] = [];
  readonly results: cup.MatchResult[] = [];
  /** Leave checkpoints unsaved, as while the database write is under way. */
  hold = false;
  /** Fail in these calls, as a conductor with a fault would. */
  throwOn: readonly ("checkpoint" | "result")[] = [];

  constructor(private readonly tables: () => CupTables) {}

  onCheckpoint(checkpoint: CupTableCheckpoint): void {
    this.checkpoints.push(checkpoint);
    if (this.throwOn.includes("checkpoint")) {
      throw Object.assign(new Error("SECRET-IN-MESSAGE"), { code: "57014" });
    }
    if (!this.hold) {
      this.tables().checkpointSaved(keyOf(checkpoint), checkpoint.rounds.length);
    }
  }

  onResult(result: cup.MatchResult): void {
    this.results.push(result);
    if (this.throwOn.includes("result")) {
      throw new Error("SECRET-IN-MESSAGE");
    }
  }
}

export interface ConnectOptions {
  /** Whether the client names the cup capability in HELLO. Default: it does. */
  readonly cup?: boolean;
  /** The connection whose place this one takes: the same device, coming back. Default: a new device. */
  readonly inPlaceOf?: Client;
}

export class NetWorld {
  readonly clock: FakeClock;
  readonly logged: string[] = [];
  readonly tables: CupTables;
  readonly gateway: WebSocketGateway;
  readonly sink: RecordingSink;
  /** What every table was opened with, in order; a table opened again is here again. */
  readonly inputs: CupTableInput[] = [];
  /** Every frame sent to anyone, in the order sent, and how many tables had been opened by then. */
  readonly sent: { readonly to: Client; readonly payload: string; readonly tablesThen: number }[] = [];
  /** The username of an account whose username is not its id, as for every account outside a test. */
  readonly usernames = new Map<string, string>();
  private connections = 0;

  /**
   * `messageBudget`: how fast one connection may send; the gateway's own default
   * unless a test is about more requests than that. `tables`: the registry to
   * attach, for a test of whoever builds it; it must run on the clock it is given.
   * `extension`: what the gateway is given instead of the bare tables, built
   * around them, for a test of the cup's whole extension.
   */
  constructor(
    options: {
      readonly messageBudget?: MessageBudget;
      readonly tables?: (clock: FakeClock) => CupTables;
      readonly extension?: (tables: CupTables, clock: FakeClock) => GatewayExtension;
      /** What the tables' chats mask words with, as the lobby's chat does. Default: nothing is masked. */
      readonly chatFilter?: (text: string) => string;
      /** Where every line of the tables' chats is remembered. */
      readonly said?: SaidTexts;
      /** What each account wears, read as it signs in and by `gateway.refreshLoadout`. Default: nobody's look is known. */
      readonly looks?: (userId: string) => Promise<PublicLoadout>;
      /** What each account owns. Default: nobody owns a sticker. */
      readonly listOwned?: (userId: string) => Promise<readonly string[]>;
      /** What pays for gifts. Default: nobody has coins for one. */
      readonly purse?: Pick<WalletService, "spend">;
      /** The instant the world's clock starts at, for a test that is about a date. */
      readonly startAt?: number;
    } = {}
  ) {
    this.clock = new FakeClock(options.startAt);
    const clock = this.clock.now;
    const displayIds = new DisplayIdRegistry();
    this.tables =
      options.tables?.(this.clock) ??
      new CupTables({
        clock,
        createScheduler: this.clock.createScheduler,
        pace: PACE,
        log: (line) => this.logged.push(line),
        loadoutOf: (link) => this.gateway.getSeatProfile(link.clientId)?.loadout,
        ...(options.chatFilter !== undefined ? { chatFilter: options.chatFilter } : {}),
        said: options.said,
        ...(options.listOwned !== undefined ? { listOwned: options.listOwned } : {}),
        gifts: options.purse && new GiftTill(options.purse)
      });
    this.sink = new RecordingSink(() => this.tables);
    this.gateway = new WebSocketGateway({
      clock,
      displayIds,
      ...(options.messageBudget !== undefined ? { messageBudget: options.messageBudget } : {}),
      router: new CoreMessageRouter({ rooms: new RoomManager({ clock, displayIds }), chat: new LobbyChat({ clock }) }),
      resolveAuth: async (token) =>
        token.startsWith("token-of-")
          ? { userId: token.slice(9), publicKey: publicKeyOf(token.slice(9)), username: this.usernames.get(token.slice(9)) ?? token.slice(9), avatar: "avatar-01", title: "student" }
          : undefined,
      ...(options.looks !== undefined ? { resolveLoadout: options.looks } : {})
    });
    this.gateway.attach(options.extension?.(this.tables, this.clock) ?? this.tables);
  }

  /** Opens a connection and finishes its handshake: signed in as `userId`, or as a guest. */
  async connect(userId: string | undefined, options: ConnectOptions = {}): Promise<Client> {
    const id = `conn-${(this.connections += 1)}`;
    const session = options.inPlaceOf?.session();
    const client = new Client(id, session?.clientId ?? `device-${id}`, userId, this.gateway, (to, payload) =>
      this.sent.push({ to, payload, tablesThen: this.inputs.length })
    );
    this.gateway.open(client);
    client.say({
      type: "HELLO",
      protocolVersion: "1",
      clientBuild: "test",
      clientId: client.clientId,
      ...(session !== undefined ? { reconnectToken: session.reconnectToken } : {}),
      ...(userId !== undefined ? { authToken: `token-of-${userId}` } : {}),
      ...(options.cup === false ? {} : { capabilities: [cup.CUP_CAPABILITY] })
    });
    // The handshake of a signed-in client ends a few promise turns later; no timer is involved.
    for (let turns = 0; turns < 100 && !client.types().includes("WELCOME"); turns += 1) {
      await Promise.resolve();
    }
    expect(client.types()).toContain("WELCOME");
    return client;
  }

  /** One connection for each account, in order. */
  async connectAll(userIds: readonly string[]): Promise<Client[]> {
    const clients: Client[] = [];
    for (const userId of userIds) {
      clients.push(await this.connect(userId));
    }
    return clients;
  }

  /** Opens a table as the conductor will: from an input, with the sink to report to, and saying how it is opened if not as usual. */
  open(options: TableOptions = {}, opening?: CupTableOpening): cup.TableKey {
    const input = inputOf({ ...options, clock: this.clock });
    this.inputs.push(input);
    if (opening === undefined) {
      this.tables.open(input, this.sink);
    } else {
      this.tables.open(input, this.sink, opening);
    }
    return { cupId: input.cupId, stage: input.table.stage, tableNo: input.table.tableNo };
  }

  /** Rebuilds a table from a checkpoint as it comes back from the database. */
  restore(checkpoint: CupTableCheckpoint, options: TableOptions = {}, opening?: CupTableOpening): cup.TableKey {
    const input = inputOf({ ...options, clock: this.clock });
    this.inputs.push(input);
    if (opening === undefined) {
      this.tables.restore(input, JSON.parse(JSON.stringify(checkpoint)), this.sink);
    } else {
      this.tables.restore(input, JSON.parse(JSON.stringify(checkpoint)), this.sink, opening);
    }
    return { cupId: input.cupId, stage: input.table.stage, tableNo: input.table.tableNo };
  }

  /**
   * Runs the clock until `done()` holds. While it does not, each of `players`
   * moves as soon as the turn is its own; everyone else is left to the clock.
   */
  play(players: readonly Client[], done: () => boolean): void {
    const doneOrActed = (): boolean => {
      if (done()) return true;
      // A turn opens only when the clock moves, so there is one move to make at an instant, by one seat.
      for (let moves = 0; players.some((player) => player.closedWith === undefined && player.act()); moves += 1) {
        if (done()) return true;
        if (moves >= 8) {
          throw new Error("A move was answered ok, and the turn is still that seat's.");
        }
      }
      return done();
    };
    this.clock.runUntil(doneOrActed);
  }
}

/** Whether the last table message a client was sent shows the match over. */
export const isOver = (client: Client): boolean => client.table()?.view.moment.kind === "over";
