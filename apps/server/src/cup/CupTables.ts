import {
  cup,
  maxIdentifierLength,
  type CupTableChatErrorCode,
  type CupTableErrorCode,
  type CupTableReplyCode,
  type CupTableWatchErrorCode,
  type EyeErrorCode,
  type GiftRequest,
  type PublicKey,
  type PublicLoadout,
  type ReactionId
} from "@domino-poker/shared";

import type { PlayedRound } from "@domino-poker/analyst/playedRound";

import type { SatTogether } from "../letters/meetings.js";
import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import { noGiftTill, type GiftTill } from "../reactions/GiftTill.js";
import { TableGifts, type GiftVerdict } from "../reactions/TableGifts.js";
import { TableReactions, type ReactionVerdict } from "../reactions/TableReactions.js";
import type { Pace } from "../rooms/pacing.js";
import { eyeRefusal } from "../teams/eyeTeams.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import {
  CupTableHost,
  type CupTableCheckpoint,
  type CupTableDeps,
  type CupTableInput,
  type CupTableOutcome,
  type CupTableUpdate
} from "./CupTableHost.js";
import { failureKind } from "./failureKind.js";
import type { SaidTexts } from "../chat/SaidTexts.js";
import { TableChat } from "../chat/tableChat.js";

/**
 * The cup's live tables and the connections of the accounts that sit at them.
 *
 * A seat belongs to an account, so this is where an account's connections meet
 * its table: every connection of a seated account is sent the seat's view when
 * it opens and after every update, an account is present while it has at least
 * one connection, and a request from a connection is the account's request.
 *
 * It keeps nothing: no row is written here. Whoever opens a table is handed its
 * checkpoints and its result (`CupTableSink`) and says when a checkpoint is
 * saved. To the gateway it is an extension that knows the capability `cup1`;
 * the gateway knows nothing of the cup.
 *
 * A table message holds a hand, so it is sent to connections of that seat's
 * account on this instance only, and never through the rooms' event bus.
 *
 * A table is watched by connections, not by accounts: a signed-in connection
 * may watch one live table at a time, and is sent the table's public message
 * when it starts and after every update. That message is made of the public
 * view alone, once for all who watch.
 *
 * Each table has one chat for its seats and its watchers. A seated account
 * writes from any of its connections, a watcher from the connection that
 * watches; everyone at the table is sent each line. A reaction and
 * a gift go to all of them too, but only a seat may send one, while its match
 * is on.
 */

/** As in the design: a connection with more than this still unsent is closed, to open again and be sent the table whole. */
export const CUP_SLOW_CLIENT_BYTES = 512 * 1024;

/** How many answers a table keeps for each account, to answer a copy of a request as it answered the request. */
const REMEMBERED_REPLIES = 64;

/**
 * A table's versions start at its deal attempt times this. A table rebuilt
 * after a crash has a higher deal attempt and remembers no version, and so its
 * versions still come after every one sent before the crash.
 */
const VERSIONS_PER_DEAL_ATTEMPT = 2 ** 32;

/** What the opener of a table is handed. `CupTableListener` says when, and what a throw means. */
export interface CupTableSink {
  /** A round is over; the next is dealt after `checkpointSaved`. */
  onCheckpoint(checkpoint: CupTableCheckpoint, played?: PlayedRound): void;
  /** The match is over. Called once. */
  onResult(result: cup.MatchResult, played?: PlayedRound): void;
}

/** How a table is opened, where that is not the draw's to say. */
export interface CupTableOpening {
  /**
   * How many connections may watch the table at once: `limited` to
   * `cup.CUP_TABLE_AUDIENCE.maxWatchers`, as every table is unless its opener
   * says otherwise, or `unlimited`, as the final is.
   */
  readonly watchers?: "limited" | "unlimited";
  /** A server opened the table before: a round 1 it deals at once is dealt anew, and it says so. */
  readonly openedBefore?: boolean;
}

export interface CupTablesDeps {
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly pace: Pace;
  /** One line for each failure: the table or the account, and the kind of failure. Never what a message held. */
  readonly log?: (line: string) => void;
  /** Masks blocked words in every line of every table's chat: the function the lobby's chat is given. Left out, nothing is masked. */
  readonly chatFilter?: (text: string) => string;
  /** Where every line of the tables' chats is remembered as said: the lobby's own, for the translation. */
  readonly said?: SaidTexts | undefined;
  /** What an account owns, asked as it sends a sticker. Left out, nobody owns one. */
  readonly listOwned?: (userId: string) => Promise<readonly string[]>;
  /** Where gifts are paid for, one for every game of the server. Left out, nobody has coins for one. */
  readonly gifts?: GiftTill | undefined;
  /** What the connection's account wears; `undefined` until it is known. Left out, nobody's look is shown. */
  readonly loadoutOf?: (link: ExtensionLink) => PublicLoadout | undefined;
  /** Told who has a seat, as a table is opened and at the end of its match. Left out, nobody is. */
  readonly satTogether?: SatTogether | undefined;
}

/** Why a request is refused, if it is. */
type Refused = CupTableReplyCode | undefined;
/** An answer as it is sent, or on its way: only a reaction that waits for what its sender owns, and a gift that is being paid, are not answered at once. */
type Answer = string | Promise<string>;

/** Someone at a table who may write in its chat and be answered: a seated account, or a connection that watches. */
interface Voice {
  /** Whose turn to write its lines take. */
  readonly userId: string;
  /** How its lines are signed. */
  readonly author: cup.TableChatAuthor;
  /** The answers it was given, by request id, oldest first: a copy of a request is answered as the request was. */
  readonly replies: Map<string, Answer>;
}

interface LiveTable {
  readonly key: cup.TableKey;
  /** "cup/stage/table": the key as a map's key and as logs name the table. */
  readonly name: string;
  readonly host: CupTableHost;
  /** The accounts with a seat, in seat order. */
  readonly accounts: readonly string[];
  /** The version of what the table shows now: one higher with every update. */
  v: number;
  /** The voice of each account with a seat, and of no other. */
  readonly seated: ReadonlyMap<string, Voice>;
  /** The connections that watch the table, each with its voice. */
  readonly watchers: Map<ExtensionLink, Voice>;
  /** How many of them the table takes. */
  readonly maxWatchers: number;
  /** The one chat of its seats and its watchers. */
  readonly chat: TableChat<cup.TableChatAuthor>;
  /** The reactions to its match. The host knows nothing of them, so they are in no view, checkpoint or result. */
  readonly reactions: TableReactions;
  /** The gifts of its match, which the host does not know of either: they are added to the views as they are sent, and to no version. */
  readonly gifts: TableGifts;
}

type Refusal = Exclude<CupTableOutcome, { readonly ok: true }>;

const nameOf = (key: cup.TableKey): string => `${key.cupId}/${key.stage}/${key.tableNo}`;

/** The game's reasons, as a client is told them. What the game refuses for any other reason is a move it does not allow. */
function codeOf(refusal: Refusal): CupTableErrorCode | EyeErrorCode {
  if (refusal.reason !== "rejected") {
    return "CUP_TABLE_NOT_SEATED";
  }
  switch (refusal.code) {
    case "turn_not_started":
    case "wrong_player":
      return "CUP_TABLE_NOT_YOUR_TURN";
    case "turn_id_mismatch":
    case "ACTION_TOO_LATE":
      return "CUP_TABLE_TURN_PASSED";
    default:
      return eyeRefusal(refusal.code) ?? "CUP_TABLE_MOVE_REJECTED";
  }
}

/** Why a gift was not taken, as a cup table says it. */
function giftRefusal(error: Extract<GiftVerdict, { readonly ok: false }>["error"]): CupTableReplyCode {
  switch (error) {
    case "not_playing":
      return "CUP_TABLE_NOT_SEATED";
    case "account_needed":
      return "CUP_TABLE_SIGN_IN_REQUIRED";
    case "own_seat":
      return "CUP_TABLE_BAD_REQUEST";
    default:
      return error;
  }
}

/** The id of a request, if it is one an answer can repeat: read even when the rest of the request cannot be. */
function requestIdOf(frame: unknown): string | undefined {
  const id = (frame as { readonly requestId?: unknown } | null)?.requestId;
  return typeof id === "string" && id !== "" && id.length <= maxIdentifierLength ? id : undefined;
}

const REPLY = "CUP_TABLE_REPLY";

/** A message as it is sent. Everything the tables send is written through here, so it is one of the wire's shapes. */
const frameOf = (message: cup.TableServerMessage): string => JSON.stringify(message);

const replyFrame = (reply: cup.TableReplyMessage): string => frameOf(reply);

const okFrame = (requestId: string): string => replyFrame({ type: REPLY, requestId, ok: true });

const answerFrame = (requestId: string, refused: Refused): string =>
  refused === undefined ? okFrame(requestId) : replyFrame({ type: REPLY, requestId, ok: false, code: refused });

function sendAnswer(link: ExtensionLink, answer: Answer): void {
  if (answer instanceof Promise) {
    void answer.then((late) => link.send(late));
  } else {
    link.send(answer);
  }
}

/** The view as a message with `events` carries it: what people wear is left out of the messages about play (`cup/protocol`). */
function viewBeside<V extends cup.PublicTableView>(events: readonly cup.TableEvent[], view: V): V {
  if (events.length === 0) {
    return view;
  }
  const bare = (seat: cup.SeatView): cup.SeatView => (seat.kind === "user" ? { ...seat, loadout: undefined } : seat);
  const [a, b, c, d] = view.seats;
  return { ...view, seats: [bare(a), bare(b), bare(c), bare(d)] };
}

/** The view with the gifts beside its seats. */
function withGifts<V extends cup.PublicTableView>(gifts: TableGifts, view: V) {
  const given = (seat: cup.SeatView) => {
    const gift = gifts.at(seat.seat);
    return gift === undefined ? seat : { ...seat, gift };
  };
  const [a, b, c, d] = view.seats;
  return { ...view, seats: [given(a), given(b), given(c), given(d)] as const };
}

/** What only an account with a seat may ask of its table. */
type SeatRequest = Extract<cup.TableClientMessage, { readonly type: "CUP_TABLE_BID" | "CUP_TABLE_MOVE" | "CUP_TABLE_OPEN_EYE" | "CUP_TABLE_RESUME" }>;

export class CupTables implements GatewayExtension {
  readonly capability = cup.CUP_CAPABILITY;
  readonly messagePrefix = cup.CUP_MESSAGE_PREFIX;
  readonly maxBufferedBytes = CUP_SLOW_CLIENT_BYTES;

  private readonly clock: Clock;
  private readonly createScheduler: () => TurnTimerScheduler;
  private readonly pace: Pace;
  private readonly log: (line: string) => void;
  private readonly chatFilter: ((text: string) => string) | undefined;
  private readonly said: SaidTexts | undefined;
  private readonly listOwned: (userId: string) => Promise<readonly string[]>;
  private readonly giftTill: GiftTill;
  private readonly loadoutOf: (link: ExtensionLink) => PublicLoadout | undefined;
  private readonly satTogether: SatTogether;
  private readonly tables = new Map<string, LiveTable>();
  /** The table each seated account sits at: one at most. */
  private readonly tableOf = new Map<string, LiveTable>();
  /** The open connections of each signed-in account that has any. */
  private readonly links = new Map<string, Set<ExtensionLink>>();
  /** The table each watching connection watches: one at most. */
  private readonly watching = new Map<ExtensionLink, LiveTable>();
  /** How many sendings to a whole table are under way, and what waits for them to end. */
  private sending = 0;
  private readonly afterSending: (() => void)[] = [];

  constructor(deps: CupTablesDeps) {
    this.clock = deps.clock;
    this.createScheduler = deps.createScheduler;
    this.pace = deps.pace;
    this.log = deps.log ?? ((line) => console.error(line));
    this.chatFilter = deps.chatFilter;
    this.said = deps.said;
    this.listOwned = deps.listOwned ?? (async () => []);
    this.giftTill = deps.gifts ?? noGiftTill();
    this.loadoutOf = deps.loadoutOf ?? (() => undefined);
    this.satTogether = deps.satTogether ?? (() => undefined);
  }

  /** How many tables are live. */
  get size(): number {
    return this.tables.size;
  }

  /** How many people have a seat at a live table, connected or not. */
  playingHumans(): number {
    return this.tableOf.size;
  }

  /** Whether the account has a seat in a match that is not over: it plays in the cup now, itself or its autopilot (Classic's J19 asks this). */
  isPlaying(userId: string): boolean {
    const table = this.tableOf.get(userId);
    return table !== undefined && table.host.result() === undefined;
  }

  /** Who has a seat in a match that is not over, connected or not. A table stays live after its match, until the stage is over. */
  playing(): readonly PublicKey[] {
    const matches = [...this.tables.values()].filter(({ host }) => host.result() === undefined);
    return matches.flatMap(({ seated }) => [...seated.values()].map(({ author }) => author.publicKey));
  }

  /** How many connections watch the table now. None watch a table that is not live. */
  watcherCount(key: cup.TableKey): number {
    return this.tables.get(nameOf(key))?.watchers.size ?? 0;
  }

  /** Every live table of a cup as anyone may see it, with how many connections watch it: what the cup's live topics show. */
  publicViews(cupId: string): { readonly view: cup.PublicTableView; readonly watchers: number }[] {
    return [...this.tables.values()].filter((table) => table.key.cupId === cupId).map((table) => ({ view: table.host.publicView(), watchers: table.watchers.size }));
  }

  // ---- for whoever runs the cup ----

  /**
   * Opens a table as the draw made it. Its accounts' connections are sent it at
   * once. Throws, and opens nothing, if the table cannot be made of `input`, is
   * already open, or one of its accounts still sits at another live table.
   * Connections of its accounts that watch another table stop watching it.
   */
  open(input: CupTableInput, sink: CupTableSink, opening: CupTableOpening = {}): void {
    this.seat(input, sink, opening, (deps) => CupTableHost.open(input, deps, opening.openedBefore === true));
  }

  /** The same for a table rebuilt from `checkpoint`, a value read back from storage. */
  restore(input: CupTableInput, checkpoint: unknown, sink: CupTableSink, opening: CupTableOpening = {}): void {
    this.seat(input, sink, opening, (deps) => CupTableHost.restore(input, checkpoint, deps));
  }

  /** The checkpoint of `rounds` finished rounds of the table is saved. Nothing for a table that is not live. */
  checkpointSaved(key: cup.TableKey, rounds: number): void {
    this.tables.get(nameOf(key))?.host.checkpointSaved(rounds);
  }

  /** Every live table is told whether the server can save (`CupTableHost.pause`). */
  pause(paused: boolean): void {
    for (const table of this.tables.values()) {
      table.host.pause(paused);
    }
  }

  /** What the table waits for (`CupTableHost.waitingFor`); nothing for a table that is not live. */
  waitingFor(key: cup.TableKey): cup.TableWait | undefined {
    return this.tables.get(nameOf(key))?.host.waitingFor();
  }

  /** Moves on a table whose timer was lost (`CupTableHost.nudge`). Nothing for a table that is not live. */
  nudge(key: cup.TableKey): void {
    this.tables.get(nameOf(key))?.host.nudge();
  }

  /**
   * Stops a table and forgets it: its timers, its seats, its answers, its chat, its reactions and its gifts. Its
   * accounts' connections and the connections that watch it are told it is
   * closed, and those watch nothing from then on. Nothing for a table that is
   * not live, so it can be called again.
   */
  dispose(key: cup.TableKey): void {
    const table = this.tables.get(nameOf(key));
    if (table === undefined) {
      return;
    }
    table.host.dispose();
    this.tables.delete(table.name);
    for (const userId of table.accounts) {
      this.tableOf.delete(userId);
    }
    table.v += 1;
    const closed = frameOf({ type: "CUP_TABLE_CLOSED", ...table.key, v: table.v });
    this.sendToAll(table, () => closed, () => closed);
    for (const link of table.watchers.keys()) {
      this.watching.delete(link);
    }
  }

  /** Disposes of every table. */
  stop(): void {
    for (const table of [...this.tables.values()]) {
      this.dispose(table.key);
    }
  }

  // ---- for the gateway ----

  connected(link: ExtensionLink): void {
    const userId = link.userId;
    if (userId === undefined) {
      return;
    }
    const table = this.tableOf.get(userId);
    const links = this.links.get(userId);
    // It may wear something new since it was last here: a change is told only to connections that are open.
    table?.host.setLoadout(userId, this.loadoutOf(link));
    if (links === undefined) {
      // The others are told before this connection is listed, so all it is sent is the table as it then is.
      table?.host.setPresence(userId, "online");
      this.links.set(userId, new Set([link]));
    } else {
      links.add(link);
    }
    if (table !== undefined) {
      link.send(this.tableFrame(table, userId, []));
      this.sendHistory(table, link);
    }
  }

  profileChanged(link: ExtensionLink): void {
    if (link.userId !== undefined) {
      this.tableOf.get(link.userId)?.host.setLoadout(link.userId, this.loadoutOf(link));
    }
  }

  disconnected(link: ExtensionLink): void {
    this.stopWatching(link);
    const userId = link.userId;
    const links = userId === undefined ? undefined : this.links.get(userId);
    if (userId === undefined || links === undefined || !links.delete(link) || links.size > 0) {
      return;
    }
    this.links.delete(userId);
    // A connection is closed for being slow in the middle of a sending: the table says so after it.
    this.afterSending.push(() => this.tableOf.get(userId)?.host.setPresence(userId, "offline"));
    this.settle();
  }

  message(link: ExtensionLink, frame: unknown): void {
    const requestId = requestIdOf(frame);
    const refuse = (code: CupTableReplyCode): void =>
      link.send(replyFrame({ type: REPLY, ...(requestId !== undefined ? { requestId } : {}), ok: false, code }));
    const { userId, publicKey } = link;
    if (userId === undefined || publicKey === undefined) {
      return refuse("CUP_TABLE_SIGN_IN_REQUIRED");
    }
    const parsed = cup.tableClientMessageSchema.safeParse(frame);
    if (!parsed.success) {
      return refuse("CUP_TABLE_BAD_REQUEST");
    }
    const request = parsed.data;
    // No answer about watching is remembered: asked twice, either request ends where it ended the first time.
    if (request.type === "CUP_TABLE_WATCH") {
      const refused = this.watch(link, { userId, publicKey }, request.table);
      return refused === undefined ? link.send(okFrame(request.requestId)) : refuse(refused);
    }
    if (request.type === "CUP_TABLE_UNWATCH") {
      this.stopWatching(link);
      return link.send(okFrame(request.requestId));
    }
    const table = this.tables.get(nameOf(request.table));
    const seated = table?.seated.get(userId);
    if (request.type === "CUP_TABLE_CHAT_SEND") {
      const voice = seated ?? table?.watchers.get(link);
      if (table === undefined || voice === undefined) {
        return refuse("CUP_TABLE_CHAT_NOT_AT_TABLE");
      }
      return sendAnswer(link, this.answer(voice.replies, request.requestId, () => this.say(table, voice, request.text)));
    }
    if (table === undefined || seated === undefined) {
      return refuse("CUP_TABLE_NOT_SEATED");
    }
    if (request.type === "CUP_TABLE_REACTION_SEND") {
      return sendAnswer(link, this.answer(seated.replies, request.requestId, () => this.react(table, seated, request.reactionId)));
    }
    if (request.type === "CUP_TABLE_GIFT_SEND") {
      return sendAnswer(link, this.answer(seated.replies, request.requestId, () => this.give(table, seated, request)));
    }
    sendAnswer(
      link,
      this.answer(seated.replies, request.requestId, () => {
        const outcome = this.apply(table.host, userId, request);
        return outcome.ok ? undefined : codeOf(outcome);
      })
    );
  }

  // ---- a table's life ----

  private seat(input: CupTableInput, sink: CupTableSink, opening: CupTableOpening, build: (deps: CupTableDeps) => CupTableHost): void {
    const key: cup.TableKey = { cupId: input.cupId, stage: input.table.stage, tableNo: input.table.tableNo };
    const name = nameOf(key);
    if (this.tables.has(name)) {
      throw new Error(`Cup table ${name} is already open.`);
    }
    const accounts = input.table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));
    const elsewhere = accounts.find((userId) => this.tableOf.has(userId));
    if (elsewhere !== undefined) {
      throw new Error(`Cup table ${name}: account ${elsewhere} still sits at ${this.tableOf.get(elsewhere)?.name}.`);
    }
    // Until the table is listed nothing is sent: who is connected is part of the first thing sent.
    const listed: { table?: LiveTable } = {};
    const host = build({
      clock: this.clock,
      createScheduler: this.createScheduler,
      pace: this.pace,
      listener: {
        onUpdate: (update) => {
          if (listed.table !== undefined) {
            this.tell(listed.table, update);
          }
        },
        onCheckpoint: (checkpoint, played) => sink.onCheckpoint(checkpoint, played),
        onResult: (result, played) => {
          this.satTogether(accounts);
          sink.onResult(result, played);
        }
      },
      onListenerError: (error, during) => this.log(`[cup] table ${name}: ${during} failed (${failureKind(error)})`)
    });
    // From here its accounts' connections belong to this table: what they watched, they watch no more, and are told.
    for (const userId of accounts) {
      for (const link of this.links.get(userId) ?? []) {
        const watched = this.stopWatching(link);
        if (watched !== undefined) {
          link.send(frameOf({ type: "CUP_TABLE_WATCH_ENDED", ...watched.key, reason: "seated" }));
        }
      }
    }
    for (const userId of accounts) {
      const [link] = this.links.get(userId) ?? [];
      if (link !== undefined) {
        host.setPresence(userId, "online");
        host.setLoadout(userId, this.loadoutOf(link));
      }
    }
    const seated = new Map(
      input.table.seats.flatMap((seat): [string, Voice][] =>
        seat.kind === "user"
          ? [
              [
                seat.userId,
                {
                  userId: seat.userId,
                  author: { role: "seat", publicKey: input.publicKeys[seat.userId]!, name: input.displayNames[seat.userId]!, seat: seat.seat },
                  replies: new Map()
                }
              ]
            ]
          : []
      )
    );
    const table: LiveTable = {
      key,
      name,
      host,
      accounts,
      v: input.dealAttempt * VERSIONS_PER_DEAL_ATTEMPT,
      seated,
      watchers: new Map(),
      maxWatchers: opening.watchers === "unlimited" ? Number.POSITIVE_INFINITY : cup.CUP_TABLE_AUDIENCE.maxWatchers,
      chat: new TableChat(this.clock, this.chatFilter, this.said),
      reactions: new TableReactions(this.listOwned),
      gifts: new TableGifts(this.giftTill, name, this.clock())
    };
    // A table rebuilt after a crash has rounds behind it: they end no gift given from now on.
    table.gifts.roundOver(host.roundsOver());
    listed.table = table;
    this.tables.set(name, table);
    for (const userId of accounts) {
      this.tableOf.set(userId, table);
    }
    this.sendToAll(table, (userId) => this.tableFrame(table, userId, []));
    this.satTogether(accounts);
  }

  /**
   * The table changed: every connection of every seated account is sent its
   * seat's view and what happened, and every connection that watches is sent
   * the public view and the same.
   */
  private tell(table: LiveTable, update: CupTableUpdate): void {
    table.gifts.roundOver(table.host.roundsOver());
    table.v += 1;
    const events = table.host.hints(update);
    this.sendToAll(
      table,
      (userId) => this.tableFrame(table, userId, events),
      () => this.publicFrame(table, events)
    );
  }

  /**
   * One frame for each account, sent to each of its connections, and one frame
   * for all who watch, made only if anyone does and sent to each as the same
   * bytes. A connection that is closed on the way (it was too slow) is not
   * shown offline until everyone has been sent this, so versions reach
   * everyone in order.
   */
  private sendToAll(table: LiveTable, frameFor: (userId: string) => string, frameForWatchers?: () => string): void {
    this.sending += 1;
    try {
      for (const userId of table.accounts) {
        const links = this.links.get(userId);
        if (links !== undefined) {
          const frame = frameFor(userId);
          links.forEach((link) => link.send(frame));
        }
      }
      if (frameForWatchers !== undefined && table.watchers.size > 0) {
        const frame = frameForWatchers();
        // A watcher that is closed on the way leaves the map as it is walked, which a map allows.
        table.watchers.forEach((_voice, link) => link.send(frame));
      }
    } finally {
      this.sending -= 1;
    }
    this.settle();
  }

  private settle(): void {
    while (this.sending === 0) {
      const next = this.afterSending.shift();
      if (next === undefined) {
        return;
      }
      next();
    }
  }

  /** What a table message says beside its view: the same whoever it is for. */
  private updateOf(table: LiveTable, events: readonly cup.TableEvent[]): Omit<cup.PublicTableMessage, "type" | "view"> {
    const result = table.host.result();
    return {
      v: table.v,
      serverNow: this.clock(),
      events: [...events],
      ...(result !== undefined ? { result: cup.tableResultView(result, table.host.publicView().seats) } : {})
    };
  }

  /** The whole of what the account's seat may know of the table, as it is sent: without looks beside events. */
  private tableFrame(table: LiveTable, userId: string, events: readonly cup.TableEvent[]): string {
    // Only accounts of the table are asked for, and each of them has a seat.
    return frameOf({ type: "CUP_TABLE", ...this.updateOf(table, events), view: withGifts(table.gifts, viewBeside(events, table.host.seatView(userId)!)) });
  }

  /** The whole of what anyone may know of the table, as it is sent to those who watch. */
  private publicFrame(table: LiveTable, events: readonly cup.TableEvent[]): string {
    return frameOf({ type: "CUP_TABLE_PUBLIC", ...this.updateOf(table, events), view: withGifts(table.gifts, viewBeside(events, table.host.publicView())) });
  }

  // ---- watching ----

  /**
   * The connection watches the table named, in place of the one it watched,
   * and is sent it. Returns why not, if not; then nothing changed. A table
   * whose match is over counts as not live.
   */
  private watch(link: ExtensionLink, { userId, publicKey }: cup.KeyedPlayer, key: cup.TableKey): CupTableWatchErrorCode | undefined {
    const table = this.tables.get(nameOf(key));
    if (table === undefined) {
      return "CUP_TABLE_WATCH_NOT_LIVE";
    }
    const own = this.tableOf.get(userId);
    if (own === table) {
      return "CUP_TABLE_WATCH_OWN_TABLE";
    }
    if (own !== undefined && own.host.result() === undefined) {
      return "CUP_TABLE_WATCH_STILL_PLAYING";
    }
    if (table.watchers.has(link)) {
      return undefined;
    }
    // A table that is over is played no more: nobody new watches it. One who watched it to its end watches on.
    if (table.host.result() !== undefined) {
      return "CUP_TABLE_WATCH_NOT_LIVE";
    }
    if (table.watchers.size >= table.maxWatchers) {
      return "CUP_TABLE_WATCH_FULL";
    }
    this.stopWatching(link);
    table.watchers.set(link, { userId, author: { role: "spectator", publicKey, name: link.displayId }, replies: new Map() });
    this.watching.set(link, table);
    link.send(this.publicFrame(table, []));
    this.sendHistory(table, link);
    return undefined;
  }

  /** The connection watches nothing. Returns the table it watched, if it watched one. */
  private stopWatching(link: ExtensionLink): LiveTable | undefined {
    const table = this.watching.get(link);
    if (table !== undefined) {
      this.watching.delete(link);
      table.watchers.delete(link);
    }
    return table;
  }

  // ---- the chat ----

  /**
   * A line for the table's chat. If the chat takes it, everyone at the table is
   * sent it, as the same bytes, its author too. Returns why not, if not.
   */
  private say(table: LiveTable, { userId, author }: Voice, text: string): CupTableChatErrorCode | undefined {
    const posted = table.chat.post(userId, author, text);
    if (!posted.ok) {
      return posted.code;
    }
    const line = frameOf({ type: "CUP_TABLE_CHAT_MESSAGE", ...table.key, message: posted.message });
    this.sendToAll(table, () => line, () => line);
    return undefined;
  }

  /** The lines so far, for a connection that has just joined the table. Nothing, if there are none. */
  private sendHistory(table: LiveTable, link: ExtensionLink): void {
    const messages = table.chat.history();
    if (messages.length > 0) {
      link.send(frameOf({ type: "CUP_TABLE_CHAT_HISTORY", ...table.key, messages }));
    }
  }

  // ---- reactions ----

  /**
   * A reaction to the table's match from an account with a seat. If it is taken, everyone at
   * the table is sent it, as the same bytes. Returns why not, if not. The table's host is only
   * asked whether its match is on: nothing at the table changes or waits.
   */
  private react(table: LiveTable, { userId, author }: Voice, reactionId: ReactionId): Refused | Promise<Refused> {
    const seatNow = (): cup.SeatNo | undefined =>
      author.role === "seat" && this.tables.get(table.name) === table && table.host.state() === "running" ? author.seat : undefined;
    const verdict = table.reactions.send({ userId, seatNow }, reactionId, this.clock());
    if (!(verdict instanceof Promise)) {
      return this.showReaction(table, verdict);
    }
    return verdict.then(
      (late) => this.showReaction(table, late),
      (error: unknown) => {
        // Not through `log`: its lines are the cup's journal, and a reaction is no part of the cup.
        console.error(`[cup] table ${table.name}: a reaction failed (${failureKind(error)})`);
        // The sender's turn is taken, so all they can do is wait for the next.
        return "reaction_rate_limited";
      }
    );
  }

  private showReaction(table: LiveTable, verdict: ReactionVerdict): Refused {
    if (!verdict.ok) {
      return verdict.error === "not_playing" ? "CUP_TABLE_NOT_SEATED" : verdict.error;
    }
    const { seat, reactionId } = verdict;
    const shown = frameOf({ type: "CUP_TABLE_REACTION", ...table.key, seat: seat as cup.SeatNo, reactionId });
    this.sendToAll(table, () => shown, () => shown);
    return undefined;
  }

  // ---- gifts ----

  /**
   * A gift from an account with a seat to another seat of its table. Returns why not, if not. As
   * with a reaction, the table's host is only asked whether its match is on. The sender is always
   * answered with their reply; everyone at the table is sent the gift, once for each payment.
   */
  private give(table: LiveTable, { userId, author }: Voice, request: GiftRequest): Refused | Promise<Refused> {
    const matchOn = (): boolean => this.tables.get(table.name) === table && table.host.state() === "running";
    const seatNow = (): cup.SeatNo | undefined => (author.role === "seat" && matchOn() ? author.seat : undefined);
    const verdict = table.gifts.send({ userId, seatNow, matchOn }, request, this.clock());
    if (!(verdict instanceof Promise)) {
      return this.showGift(table, verdict);
    }
    return verdict.then(
      (late) => this.showGift(table, late),
      (error: unknown) => {
        // Not through `log`, as with a reaction. The same request, under a new id, finds out whether it was paid, and pays once.
        console.error(`[cup] table ${table.name}: a gift failed (${failureKind(error)})`);
        return "gift_rate_limited";
      }
    );
  }

  private showGift(table: LiveTable, verdict: GiftVerdict): Refused {
    if (!verdict.ok) {
      return giftRefusal(verdict.error);
    }
    if (verdict.audience === "table") {
      const shown = frameOf({ type: "CUP_TABLE_GIFT", ...table.key, ...verdict.gift });
      this.sendToAll(table, () => shown, () => shown);
    }
    return undefined;
  }

  // ---- requests ----

  /**
   * The answer to a request of someone at a table: the one given before, if it
   * was asked before (`known`); otherwise `act` is done, and what it returns is
   * why the request is refused, if it is.
   */
  private answer(known: Map<string, Answer>, requestId: string, act: () => Refused | Promise<Refused>): Answer {
    const before = known.get(requestId);
    if (before !== undefined) {
      return before;
    }
    const refused = act();
    const reply = refused instanceof Promise ? refused.then((late) => answerFrame(requestId, late)) : answerFrame(requestId, refused);
    known.set(requestId, reply);
    for (const oldest of known.keys()) {
      if (known.size <= REMEMBERED_REPLIES) {
        break;
      }
      known.delete(oldest);
    }
    return reply;
  }

  private apply(host: CupTableHost, userId: string, request: SeatRequest): CupTableOutcome {
    switch (request.type) {
      case "CUP_TABLE_BID":
        return host.command(userId, { type: "bid", requestId: request.requestId, turnId: request.turnId, bid: request.bid });
      case "CUP_TABLE_MOVE":
        return host.command(userId, {
          type: "move",
          requestId: request.requestId,
          turnId: request.turnId,
          tile: request.tile,
          ...(request.declaredNumber !== undefined ? { declaredNumber: request.declaredNumber } : {})
        });
      case "CUP_TABLE_OPEN_EYE":
        return host.command(userId, { type: "eye", requestId: request.requestId, turnId: request.turnId, seat: request.seat, back: request.back });
      case "CUP_TABLE_RESUME":
        return host.resumeControl(userId);
    }
  }
}
