import { classic } from "@domino-poker/shared";
import type { fives, Rules, Seat, Tile } from "@domino-poker/core/classic";

import type { LinkState, SharedConnection } from "../../live/sharedConnection";
import { giftRefusal, isReactionRefusal, type ReactionLine, type ReactionNews } from "../../reactions/news";

import { EMPTY_ROOMS, reduceRooms, type RoomsAction, type RoomsState } from "./roomsState";

/**
 * The side of Classic Domino and All Fives of the app's one connection (design 05, "Saskarne"):
 * it checks every Classic frame where it comes in, holds the open rooms'
 * state (`reduceRooms`), sends what the player does, and after a socket comes
 * back says again that a room was left, if the server has not answered that, and
 * asks again for what it followed: the list, the room it shows. A seated
 * player's room the server sends by itself, but only while there is one: asked
 * for, a room that did not live through a crash is said to be gone.
 */
export interface ClassicLiveSnapshot {
  readonly link: LinkState;
  readonly state: RoomsState;
}

export interface ClassicLiveOptions {
  readonly now?: () => number;
}

interface RoomReaction {
  readonly roomId: string | undefined;
  readonly news: ReactionNews;
}

export class ClassicLive {
  private readonly connection: SharedConnection;
  private readonly now: () => number;
  private snapshot: ClassicLiveSnapshot;
  private listing = false;
  private identity: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly reactionListeners = new Set<(reaction: RoomReaction) => void>();
  /** A reaction of the player's is on its way, and not answered yet. */
  private reacting = false;
  /** The same of a gift. */
  private giving = false;

  constructor(connection: SharedConnection, options: ClassicLiveOptions = {}) {
    this.connection = connection;
    this.now = options.now ?? Date.now;
    this.snapshot = { link: connection.link(), state: EMPTY_ROOMS };
    connection.onLink((link) => this.onLink(link));
    connection.onClassicFrame((json) => this.onFrame(json));
  }

  getSnapshot = (): ClassicLiveSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Follows the lobby's list, or stops. The same again sends nothing. */
  followList(on: boolean): void {
    if (on === this.listing) return;
    this.listing = on;
    this.send({ type: on ? "CLASSIC_LIST_SUBSCRIBE" : "CLASSIC_LIST_UNSUBSCRIBE" });
  }

  view(roomId: string): void {
    this.dispatch({ type: "view", roomId });
    this.send({ type: "CLASSIC_VIEW", roomId });
  }

  /** Stops watching the room shown: the lobby shows again. */
  unview(): void {
    this.dispatch({ type: "leave" });
    this.send({ type: "CLASSIC_UNVIEW" });
  }

  create(rules: Rules, target: number, entryFee: number): void {
    this.dispatch({ type: "create" });
    this.send({ type: "CLASSIC_CREATE", rules, target, entryFee });
  }

  sit(roomId: string, seat: Seat): void {
    this.dispatch({ type: "sit", roomId, seat });
    this.send({ type: "CLASSIC_SIT", roomId, seat });
  }

  leave(roomId: string): void {
    this.dispatch({ type: "leave" });
    this.send({ type: "CLASSIC_LEAVE", roomId });
  }

  addBot(roomId: string, seat: Seat): void {
    this.send({ type: "CLASSIC_ADD_BOT", roomId, seat });
  }

  removeBot(roomId: string, seat: Seat): void {
    this.send({ type: "CLASSIC_REMOVE_BOT", roomId, seat });
  }

  /** Plays a tile on the turn the table shows; a turn already sent is not sent again. */
  play(roomId: string, tile: Tile, end: fives.Arm): void {
    const room = this.snapshot.state.room;
    const turnId = room?.table?.view.turnId;
    if (room === null || room.moving !== null || turnId === undefined) return;
    if (this.send({ type: "CLASSIC_PLAY", roomId, turnId, tile, end })) {
      this.dispatch({ type: "moved", turnId });
    }
  }

  playAgain(roomId: string): void {
    this.send({ type: "CLASSIC_PLAY_AGAIN", roomId });
  }

  chat(roomId: string, text: string): void {
    this.send({ type: "CLASSIC_CHAT", roomId, text });
  }

  /** The reactions and gifts at a room's table. The rooms' state never sees them, so none of them draws the table anew. */
  reactions(roomId: string): ReactionLine {
    return {
      send: (reactionId) => {
        const gone = this.send({ type: "CLASSIC_REACTION_SEND", roomId, reactionId });
        if (gone) this.reacting = true;
        return gone;
      },
      give: ({ toSeat, giftId, uuid }) => {
        const gone = this.send({ type: "CLASSIC_GIFT_SEND", roomId, toSeat, giftId, uuid });
        if (gone) this.giving = true;
        return gone;
      },
      subscribe: (listener) => {
        const ofRoom = (reaction: RoomReaction): void => {
          if (reaction.roomId === roomId) listener(reaction.news);
        };
        this.reactionListeners.add(ofRoom);
        return () => void this.reactionListeners.delete(ofRoom);
      }
    };
  }

  /** What the player does on the screen only: a tile picked, the result asked for, a notice put away. */
  local(action: Extract<RoomsAction, { type: "pick" | "seeResult" | "dismiss" }>): void {
    this.dispatch(action);
  }

  /** Who the connection speaks for; `null` while it is not known. Another account than before: nothing held is theirs. */
  identify(identity: string | null): void {
    if (identity === this.identity) return;
    this.identity = identity;
    this.dispatch({ type: "reset" });
  }

  private send(frame: classic.ClassicClientMessage): boolean {
    return this.connection.sendClassic(frame);
  }

  private onLink(link: LinkState): void {
    this.update({ link, state: reduceRooms(this.snapshot.state, { type: "link", open: link === "open" }) });
    if (link !== "open") {
      // An answer on a socket that is gone never comes.
      this.reacting = false;
      this.giving = false;
      return;
    }
    const { room, opening, left } = this.snapshot.state;
    if (left !== null) this.send({ type: "CLASSIC_LEAVE", roomId: left.roomId, pressedIn: left.matchId });
    if (this.listing) this.send({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const viewed = room?.view.id ?? opening;
    if (viewed !== null) this.send({ type: "CLASSIC_VIEW", roomId: viewed });
  }

  private onFrame(json: unknown): void {
    const parsed = classic.classicServerMessageSchema.safeParse(json);
    if (!parsed.success) return;
    const reaction = this.reactionOf(parsed.data);
    if (reaction === null) return this.dispatch({ type: "frame", message: parsed.data, now: this.now() });
    this.reactionListeners.forEach((listener) => listener(reaction));
  }

  /** What a frame says of the reactions and gifts at a table; null: it is of something else. */
  private reactionOf(message: classic.ClassicServerMessage): RoomReaction | null {
    const room = this.snapshot.state.room;
    if (message.type === "CLASSIC_REACTION") {
      const { roomId, seat, reactionId } = message;
      if (seat === room?.you) this.reacting = false;
      return { roomId, news: { kind: "shown", seat, reactionId } };
    }
    if (message.type === "CLASSIC_GIFT") {
      const { roomId, fromSeat, toSeat, giftId } = message;
      if (fromSeat === room?.you) this.giving = false;
      return { roomId, news: { kind: "given", gift: { fromSeat, toSeat, giftId } } };
    }
    if (message.type !== "CLASSIC_ERROR") return null;
    const news = this.refusalOf(message.code);
    return news === null ? null : { roomId: message.roomId, news };
  }

  private refusalOf(code: Extract<classic.ClassicServerMessage, { type: "CLASSIC_ERROR" }>["code"]): ReactionNews | null {
    const room = this.snapshot.state.room;
    // A move is refused with this code as well: while one is on its way too, the refusal is the move's.
    if (code === "not_playing" && room !== null && room.moving !== null) return null;
    if (isReactionRefusal(code) || (code === "not_playing" && this.reacting)) {
      this.reacting = false;
      return { kind: "refused", reason: code };
    }
    const reason = this.giving ? giftRefusal(code) : null;
    if (reason === null) return null;
    this.giving = false;
    return { kind: "giftRefused", reason };
  }

  private dispatch(action: RoomsAction): void {
    const state = reduceRooms(this.snapshot.state, action);
    if (state !== this.snapshot.state) this.update({ state });
  }

  private update(change: Partial<ClassicLiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
