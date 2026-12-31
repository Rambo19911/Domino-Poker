import { CLASSIC_CONFIG, fives, legalPlays, type Rules, type Tile } from "@domino-poker/core/classic";
import { classic, type GiftId, type PublicLoadout, type SeatGift, type ServerEvent } from "@domino-poker/shared";
import { expect } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import type { SaidTexts } from "../../src/chat/SaidTexts.js";
import { classicGateway } from "../../src/classic/classicGateway.js";
import type { ClassicMatches, MatchStart, TableHost } from "../../src/classic/classicMatches.js";
import type { ClassicMoney } from "../../src/classic/classicMoney.js";
import { ClassicRooms } from "../../src/classic/ClassicRooms.js";
import { ClassicTables } from "../../src/classic/ClassicTables.js";
import type { TableTimes } from "../../src/classic/classicTable.js";
import type { EntryFee, MatchBegin, MatchCancel, MatchSettlement } from "../../src/classic/ClassicStore.js";
import type { Seat } from "../../src/classic/room.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway, type MessageBudget } from "../../src/net/WebSocketGateway.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import type { LightningOwners } from "../../src/store/lightning.js";
import type { WalletService } from "../../src/wallet/WalletService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { giftUuid } from "../reactions/purses.js";

/**
 * Classic rooms behind the real gateway, on a fake clock. A test is a client:
 * it connects, says HELLO, sends frames and reads the frames it is sent, each
 * checked against the wire's schema. The money is a ledger in memory (or the
 * real one, for the PostgreSQL suite). The tables are a script the test ends
 * by hand (the rooms' own tests), or the real tables (`tables: "live"`).
 */

/** The live tables' times: the core's clock and pauses, and the server's default bot tempo. */
export const TABLE_TIMES: TableTimes = {
  turnMs: CLASSIC_CONFIG.turnMs,
  passPauseMs: CLASSIC_CONFIG.passPauseMs,
  roundPauseMs: CLASSIC_CONFIG.roundPauseMs,
  botMs: 800
};

export const START_COINS = 5000;

type Message = classic.ClassicServerMessage;
type RoomMessage = Extract<Message, { readonly type: "CLASSIC_ROOM" }>;
type ListMessage = Extract<Message, { readonly type: "CLASSIC_ROOMS" }>;
type ErrorMessage = Extract<Message, { readonly type: "CLASSIC_ERROR" }>;
type ClosedMessage = Extract<Message, { readonly type: "CLASSIC_ROOM_CLOSED" }>;
type TableMessage = Extract<Message, { readonly type: "CLASSIC_STATE" | "CLASSIC_EVENT"; readonly table: classic.ClassicTableView }>;
type FivesTableMessage = Extract<Message, { readonly type: "CLASSIC_STATE" | "CLASSIC_EVENT"; readonly table: classic.FivesTableView }>;
type ChatMessage = Extract<Message, { readonly type: "CLASSIC_CHAT" }>;

/** A ledger in memory with the real one's rule: one movement per key. Debits can be held, as while the database is slow. */
export class MemoryMoney implements ClassicMoney {
  readonly balances = new Map<string, number>();
  /** `<reason>|<userId>|<ref>` → delta. */
  readonly ledger = new Map<string, number>();
  readonly begun: MatchBegin[] = [];
  readonly settled: MatchSettlement[] = [];
  readonly cancelled: MatchCancel[] = [];
  readonly forfeited: string[] = [];
  holdDebits = false;
  private readonly held: (() => void)[] = [];

  balance(userId: string): number {
    return this.balances.get(userId) ?? START_COINS;
  }

  /** How many fees, refunds and prizes the ledger holds. */
  count(reason: "classic_entry" | "classic_refund" | "classic_payout"): number {
    return [...this.ledger.keys()].filter((key) => key.startsWith(`${reason}|`)).length;
  }

  sum(reason: "classic_entry" | "classic_refund" | "classic_payout"): number {
    return [...this.ledger.entries()].filter(([key]) => key.startsWith(`${reason}|`)).reduce((total, [, delta]) => total + Math.abs(delta), 0);
  }

  /** Lets every held debit go on. */
  release(): void {
    this.holdDebits = false;
    for (const go of this.held.splice(0)) go();
  }

  async debit(fee: EntryFee): Promise<boolean> {
    if (this.holdDebits) {
      await new Promise<void>((resolve) => this.held.push(resolve));
    }
    const key = `classic_entry|${fee.userId}|${fee.entryId}`;
    if (this.ledger.has(key)) return true;
    if (this.balance(fee.userId) < fee.fee) return false;
    this.move(key, fee.userId, -fee.fee);
    return true;
  }

  async refund(refund: { readonly entryId: string; readonly userId: string; readonly fee: number }): Promise<void> {
    this.move(`classic_refund|${refund.userId}|${refund.entryId}`, refund.userId, refund.fee);
  }

  async begin(match: MatchBegin): Promise<void> {
    this.begun.push(match);
  }

  async forfeit(_matchId: string, entryId: string): Promise<void> {
    this.forfeited.push(entryId);
  }

  async deleted(): Promise<readonly string[]> {
    return [];
  }

  async settle(settlement: MatchSettlement): Promise<void> {
    this.settled.push(settlement);
    for (const payout of settlement.payouts) {
      this.move(`classic_payout|${payout.userId}|${payout.ref}`, payout.userId, payout.amount);
    }
  }

  async cancel(cancel: MatchCancel): Promise<void> {
    this.cancelled.push(cancel);
  }

  /** Fees in = prizes + burned + refunds, over everything this ledger saw. */
  balanced(): { readonly fees: number; readonly out: number } {
    const burned = [...this.settled, ...this.cancelled].reduce((total, one) => total + one.burned, 0);
    return { fees: this.sum("classic_entry"), out: this.sum("classic_payout") + this.sum("classic_refund") + burned };
  }

  private move(key: string, userId: string, delta: number): void {
    if (this.ledger.has(key)) return;
    this.ledger.set(key, delta);
    this.balances.set(userId, this.balance(userId) + delta);
  }
}

/** The tables, as a script: the test ends a match by hand. */
export class ScriptedMatches implements ClassicMatches {
  readonly started: MatchStart[] = [];
  readonly calls: string[] = [];

  start(match: MatchStart): void {
    this.started.push(match);
  }

  botTakesOver(matchId: string, seat: Seat): void {
    this.calls.push(`bot ${matchId} ${seat}`);
  }

  autopilot(matchId: string, seat: Seat, on: boolean): void {
    this.calls.push(`autopilot ${matchId} ${seat} ${on ? "on" : "off"}`);
  }

  cancel(matchId: string): void {
    this.calls.push(`cancel ${matchId}`);
  }

  play(): "not_playing" {
    return "not_playing";
  }

  active(): void {}

  view(): undefined {
    return undefined;
  }

  record(): undefined {
    return undefined;
  }

  forget(): void {}
}

/** A move a client sends: on the turn it saw. */
export interface ClientMove {
  readonly turnId: number;
  readonly tile: Tile;
  readonly end: fives.Arm;
}

/** What a client that plays does, in either game: on its own turn, the first tile that fits, as its own table shows it. */
export function firstLegal(client: Client): ClientMove | undefined {
  const frame = client.eitherTable();
  if (frame === undefined || frame.you === null) return undefined;
  const { phase, turnId } = frame.table;
  if (phase.kind !== "playing" || phase.turn !== frame.you || phase.hand === undefined) return undefined;
  const [play] = "laid" in phase ? fives.legalPlays(phase.hand, phase.laid) : legalPlays(phase.hand, phase.line);
  return play === undefined ? undefined : { turnId, tile: play.tile, end: play.end };
}

export class Client implements GatewayConnection {
  readonly frames: string[] = [];
  closedWith: { readonly code: number | undefined; readonly reason: string | undefined } | undefined;

  constructor(
    readonly id: string,
    readonly clientId: string,
    readonly userId: string | undefined,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.frames.push(JSON.stringify(event));
  }

  sendSerialized(payload: string): void {
    this.frames.push(payload);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
  }

  bufferedAmount(): number {
    return 0;
  }

  say(message: unknown): void {
    this.gateway.message(this, typeof message === "string" ? message : JSON.stringify(message));
  }

  /** The socket closes at the client's end. */
  drop(): void {
    this.gateway.close(this);
  }

  create(target = 100, entryFee = 100, rules?: Rules): void {
    this.say({ type: "CLASSIC_CREATE", target, entryFee, rules });
  }

  sit(roomId: string, seat: Seat): void {
    this.say({ type: "CLASSIC_SIT", roomId, seat });
  }

  /** `pressedIn`: said late, of a "Leave" pressed while the link was lost, in this match or (`null`) before one. */
  leave(roomId: string, pressedIn?: string | null): void {
    this.say({ type: "CLASSIC_LEAVE", roomId, pressedIn });
  }

  view(roomId: string): void {
    this.say({ type: "CLASSIC_VIEW", roomId });
  }

  play(roomId: string, turnId: number, tile: Tile, end: fives.Arm): void {
    this.say({ type: "CLASSIC_PLAY", roomId, turnId, tile, end });
  }

  chat(roomId: string, text: string): void {
    this.say({ type: "CLASSIC_CHAT", roomId, text });
  }

  react(roomId: string, reactionId: string): void {
    this.say({ type: "CLASSIC_REACTION_SEND", roomId, reactionId });
  }

  /** "seat reaction" of each one this client was told of, in order. */
  reactions(): string[] {
    return this.classic().flatMap((frame) => (frame.type === "CLASSIC_REACTION" ? [`${frame.seat} ${frame.reactionId}`] : []));
  }

  /** Gives a gift; `n` stands for its uuid. */
  give(roomId: string, n: number, toSeat: number, giftId: GiftId = "gift.espresso"): void {
    this.say({ type: "CLASSIC_GIFT_SEND", roomId, toSeat, giftId, uuid: giftUuid(n) });
  }

  /** "from>to gift" of each one this client was told of, in order. */
  gifts(): string[] {
    return this.classic().flatMap((frame) => (frame.type === "CLASSIC_GIFT" ? [`${frame.fromSeat}>${frame.toSeat} ${frame.giftId}`] : []));
  }

  /** What each seat shows of its gifts, as this client last saw the room. */
  shownGifts(): (SeatGift | undefined)[] {
    return this.room()!.room.seats.map((seat) => (seat.kind === "free" ? undefined : seat.gift));
  }

  session(): { readonly clientId: string; readonly reconnectToken: string } {
    const welcome = this.frames.map((frame) => JSON.parse(frame) as { type: string; reconnectToken?: string }).find((frame) => frame.type === "WELCOME");
    if (welcome?.reconnectToken === undefined) throw new Error(`${this.id} was not welcomed.`);
    return { clientId: this.clientId, reconnectToken: welcome.reconnectToken };
  }

  types(): string[] {
    return this.frames.map((frame) => (JSON.parse(frame) as { type: string }).type);
  }

  /** Every Classic frame, each read by the wire's schema, which names all a frame may carry. */
  classic(): Message[] {
    return this.frames.flatMap((payload) => {
      const raw = JSON.parse(payload) as { type: string };
      if (!raw.type.startsWith(classic.CLASSIC_MESSAGE_PREFIX)) return [];
      const parsed = classic.classicServerMessageSchema.parse(raw);
      expect(parsed, "a Classic frame carries a field its schema does not name").toEqual(raw);
      return [parsed];
    });
  }

  rooms(): RoomMessage[] {
    return this.classic().filter((frame): frame is RoomMessage => frame.type === "CLASSIC_ROOM");
  }

  /** The last room view: all this client knows of the room it is at or views. */
  room(): RoomMessage | undefined {
    return this.rooms().at(-1);
  }

  lists(): ListMessage[] {
    return this.classic().filter((frame): frame is ListMessage => frame.type === "CLASSIC_ROOMS");
  }

  errors(): ErrorMessage["code"][] {
    return this.classic()
      .filter((frame): frame is ErrorMessage => frame.type === "CLASSIC_ERROR")
      .map((frame) => frame.code);
  }

  /** Every frame of a table of either game, in order. */
  private eitherTables(): (TableMessage | FivesTableMessage)[] {
    return this.classic().filter((frame) => frame.type === "CLASSIC_STATE" || frame.type === "CLASSIC_EVENT");
  }

  eitherTable(): TableMessage | FivesTableMessage | undefined {
    return this.eitherTables().at(-1);
  }

  /** Every frame of a Classic table, in order. */
  tables(): TableMessage[] {
    return this.eitherTables().filter((frame): frame is TableMessage => frame.table.rules !== "fives");
  }

  /** Every frame of an All Fives table, in order. */
  fivesTables(): FivesTableMessage[] {
    return this.eitherTables().filter((frame): frame is FivesTableMessage => frame.table.rules === "fives");
  }

  fivesTable(): FivesTableMessage | undefined {
    return this.fivesTables().at(-1);
  }

  /** The last frame of a Classic table: all this client knows of it. */
  table(): TableMessage | undefined {
    return this.tables().at(-1);
  }

  /** Every chat line this client was sent, in order. */
  lines(): ChatMessage["messages"][number][] {
    return this.classic().flatMap((frame) => (frame.type === "CLASSIC_CHAT" ? frame.messages : []));
  }

  closures(): ClosedMessage[] {
    return this.classic().filter((frame): frame is ClosedMessage => frame.type === "CLASSIC_ROOM_CLOSED");
  }

  /** The id of the room this client was last shown. */
  roomId(): string {
    const id = this.room()?.room.id;
    if (id === undefined) throw new Error(`${this.id} was shown no room.`);
    return id;
  }
}

export interface WorldOptions {
  readonly money?: ClassicMoney;
  readonly messageBudget?: MessageBudget;
  /** The usernames of accounts whose name is not their id. */
  readonly usernames?: ReadonlyMap<string, string>;
  /** The avatars of accounts, as others are told them; `avatar-of-<id>` for the rest. */
  readonly avatars?: ReadonlyMap<string, string>;
  /** `false`: the gateway as `index.ts` builds it with CLASSIC_MODE=off, with no Classic extension. */
  readonly attach?: boolean;
  /** `live`: the real tables; otherwise a script the test ends by hand. */
  readonly tables?: "scripted" | "live";
  /** `true`: as with CLASSIC_FIVES=on. */
  readonly fives?: boolean;
  /** The seed of each match, in order; `seed` for every one if not given. */
  readonly seeds?: () => string;
  /** Default: always. */
  readonly mayStartGame?: () => boolean;
  readonly matchChanged?: () => void;
  /** What each account wears; without it nobody wears anything. */
  readonly looks?: (userId: string) => Promise<PublicLoadout>;
  /** Who owns Lightning; without it nobody is asked about. */
  readonly lightningOwners?: LightningOwners;
  /** What each account owns; without it nobody owns a sticker. */
  readonly listOwned?: (userId: string) => Promise<readonly string[]>;
  /** Where every line of the rooms' chats is remembered. */
  readonly said?: SaidTexts;
  /** What pays for gifts; without it nobody has coins for one. */
  readonly purse?: Pick<WalletService, "spend">;
}

export class ClassicWorld {
  readonly clock = new FakeClock();
  readonly memory = new MemoryMoney();
  readonly money: ClassicMoney;
  readonly matches = new ScriptedMatches();
  /** The real tables, in a world built with `tables: "live"`. */
  live: ClassicTables | undefined;
  /** Accounts or clients that play in MP or the cup now (J19). */
  readonly busy = new Set<string>();
  readonly logged: string[] = [];
  readonly rooms: ClassicRooms;
  readonly gateway: WebSocketGateway;
  private connections = 0;
  private roomIds = 0;

  constructor(options: WorldOptions = {}) {
    this.money = options.money ?? this.memory;
    const clock = this.clock.now;
    const displayIds = new DisplayIdRegistry();
    this.rooms = new ClassicRooms({
      clock,
      createScheduler: this.clock.createScheduler,
      money: this.money,
      matches: (host: TableHost): ClassicMatches => {
        if (options.tables !== "live") return this.matches;
        this.live = new ClassicTables({ host, clock, createScheduler: this.clock.createScheduler, times: TABLE_TIMES });
        return this.live;
      },
      busyElsewhere: (person) => this.busy.has(person.userId ?? person.clientId),
      mayStartGame: options.mayStartGame ?? (() => true),
      matchChanged: options.matchChanged ?? (() => undefined),
      newRoomId: () => `00000000-0000-4000-8000-${String((this.roomIds += 1)).padStart(12, "0")}`,
      newSeed: options.seeds ?? (() => "seed"),
      lightningOwners: options.lightningOwners,
      listOwned: options.listOwned,
      said: options.said,
      gifts: options.purse && new GiftTill(options.purse),
      fives: options.fives,
      log: (line) => this.logged.push(line)
    });
    this.gateway = new WebSocketGateway({
      clock,
      displayIds,
      ...(options.messageBudget !== undefined ? { messageBudget: options.messageBudget } : {}),
      router: new CoreMessageRouter({ rooms: new RoomManager({ clock, displayIds }), chat: new LobbyChat({ clock }) }),
      resolveAuth: async (token) => {
        const userId = token.slice("token-of-".length);
        if (!token.startsWith("token-of-")) return undefined;
        return {
          userId,
          publicKey: publicKeyOf(userId),
          username: options.usernames?.get(userId) ?? userId,
          avatar: options.avatars?.get(userId) ?? `avatar-of-${userId}`,
          title: "student"
        };
      },
      ...(options.looks !== undefined ? { resolveLoadout: options.looks } : {})
    });
    if (options.attach === false) return;
    this.gateway.attach(
      classicGateway(this.rooms, {
        clock,
        profileOf: (link) => {
          const profile = link.userId === undefined ? undefined : this.gateway.getSeatProfile(link.clientId);
          return { avatar: profile?.avatar ?? null, loadout: profile?.loadout };
        }
      })
    );
  }

  /** Opens a connection and finishes its handshake: signed in as `userId`, or a guest. `fives`: a page that knows All Fives. */
  async connect(userId: string | undefined, options: { readonly inPlaceOf?: Client; readonly classic?: boolean; readonly fives?: boolean } = {}): Promise<Client> {
    const id = `conn-${(this.connections += 1)}`;
    const session = options.inPlaceOf?.session();
    const client = new Client(id, session?.clientId ?? `device-${id}`, userId, this.gateway);
    this.gateway.open(client);
    client.say({
      type: "HELLO",
      protocolVersion: "1",
      clientBuild: "test",
      clientId: client.clientId,
      ...(session !== undefined ? { reconnectToken: session.reconnectToken } : {}),
      ...(userId !== undefined ? { authToken: `token-of-${userId}` } : {}),
      ...(options.classic === false ? {} : { capabilities: [classic.CLASSIC_CAPABILITY, ...(options.fives === true ? [classic.FIVES_CAPABILITY] : [])] })
    });
    for (let turns = 0; turns < 100 && !client.types().includes("WELCOME"); turns += 1) {
      await Promise.resolve();
    }
    expect(client.types()).toContain("WELCOME");
    return client;
  }

  async connectAll(userIds: readonly string[], options: { readonly fives?: boolean } = {}): Promise<Client[]> {
    const clients: Client[] = [];
    for (const userId of userIds) clients.push(await this.connect(userId, options));
    return clients;
  }

  /** Every queued change and every debit under way is done. */
  async settle(): Promise<void> {
    await this.rooms.idle();
  }

  /** Moves the clock, firing every timer on the way, and lets what they queued run. */
  async advance(ms: number): Promise<void> {
    this.clock.advance(ms);
    await this.settle();
  }

  /**
   * Moves the clock by `ms` one due timer at a time, letting what each queued
   * run before the next fires: a table's timer is set by the task its last one
   * queued, so a match plays on as it would with real timers.
   */
  async run(ms: number): Promise<void> {
    const until = this.clock.now() + ms;
    for (let next = this.clock.nextFireAt(); next !== undefined && next <= until; next = this.clock.nextFireAt()) {
      this.clock.advance(Math.max(0, next - this.clock.now()));
      await this.settle();
    }
    await this.advance(until - this.clock.now());
  }

  /** Runs the clock until `done`, failing rather than hanging if it never is. */
  async runUntil(done: () => boolean, limitMs = 4 * 60 * 60_000): Promise<void> {
    const until = this.clock.now() + limitMs;
    while (!done()) {
      const next = this.clock.nextFireAt();
      if (next === undefined || next > until) throw new Error("the clock ran out before it was done");
      this.clock.advance(Math.max(0, next - this.clock.now()));
      await this.settle();
    }
  }

  /**
   * Plays the clock on until `done`. Before each timer, every one of `players`
   * whose `choose` gives a move sends it (once per turn), and the room takes it
   * before the clock moves on: people who play at once, and a clock for those
   * who do not.
   */
  async playOut(roomId: string, players: readonly Client[], done: () => boolean, choose: (client: Client) => ClientMove | undefined = firstLegal): Promise<void> {
    const sent = new Set<string>();
    for (let guard = 0; !done(); guard += 1) {
      if (guard > 200_000) throw new Error("the match did not end");
      const moves = players.flatMap((client) => {
        const move = choose(client);
        const key = `${client.id}:${move?.turnId}`;
        if (move === undefined || sent.has(key)) return [];
        sent.add(key);
        return [() => client.play(roomId, move.turnId, move.tile, move.end)];
      });
      moves.forEach((send) => send());
      if (moves.length > 0) {
        await this.settle();
        continue;
      }
      const next = this.clock.nextFireAt();
      if (next === undefined) throw new Error("nothing is left to happen and it is not done");
      this.clock.advance(Math.max(0, next - this.clock.now()));
      await this.settle();
    }
  }

  /** A paid room with its owner seated and paid. */
  async roomOf(owner: Client, entryFee = 100, target = 100, rules?: Rules): Promise<string> {
    owner.create(target, entryFee, rules);
    await this.settle();
    return owner.roomId();
  }

  /** An All Fives room of `people`, with the owner's bots in the seats they leave, and its countdown run: the match is on. */
  async fivesMatch(people: readonly Client[], entryFee = 100, target = 50): Promise<string> {
    const owner = people[0]!;
    const roomId = await this.roomOf(owner, entryFee, target, "fives");
    for (const seat of [1, 2, 3] as const) {
      const person = people[seat];
      if (person === undefined) owner.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
      else person.sit(roomId, seat);
    }
    await this.settle();
    await this.advance(CLASSIC_CONFIG.countdownMs);
    expect(owner.room()!.room).toMatchObject({ rules: "fives", state: "PLAYING" });
    return roomId;
  }
}
