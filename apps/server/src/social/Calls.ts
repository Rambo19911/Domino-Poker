import { FRIENDS_CONFIG, type CallRefusal, type PublicKey } from "@domino-poker/shared";

import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { WebSocketGateway } from "../net/WebSocketGateway.js";
import type { RoomManager } from "../rooms/RoomManager.js";
import type { FriendPerson } from "../storage/FriendStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { SocialHub } from "./SocialHub.js";

export interface CallsOptions {
  readonly poker: Pick<RoomManager, "hasRoom" | "findRoom">;
  /** Whose the seats of those rooms are. */
  readonly sessions: Pick<WebSocketGateway, "getSeatProfile">;
  readonly hub: Pick<SocialHub, "hears" | "toUser">;
  /** Not while an update comes: then no table leads to a game. */
  readonly mayStartGame: () => boolean;
  readonly clock: Clock;
}

interface Call {
  readonly who: FriendPerson;
  readonly to: FriendPerson;
  readonly room: { readonly id: string; readonly code: string };
  readonly at: number;
  /** It leads to a seat, as far as who is called knows. */
  isOpen: boolean;
}

const AGAIN_MS = FRIENDS_CONFIG.callSeconds * 1_000;
/** So often it is looked which calls lead nowhere any more. */
const LOOK_EVERY_MS = 2_000;

/**
 * Friends called to a table of Domino Poker. A call is news and nothing more: it is in this memory alone, for as long
 * as its room waits, so that who was called hears when it does no longer. One that is lost is called again.
 */
export class Calls {
  /** The latest of each to each. */
  private readonly calls = new Map<string, Call>();
  private readonly looking: WakeLoop;

  constructor(private readonly options: CallsOptions) {
    this.looking = startWakeLoop(async () => this.look(), LOOK_EVERY_MS, "social");
  }

  /** `who` calls the friend `to` to the room they sit in. That the two are friends is asked before. */
  call(who: FriendPerson, to: FriendPerson, roomId: string): "called" | CallRefusal | "too_soon" {
    const { hub, mayStartGame, clock } = this.options;
    if (!mayStartGame()) return "later";
    const code = this.codeFor(who.publicKey, to.publicKey, roomId);
    if (code === undefined) return "table_gone";
    const pair = `${who.userId} ${to.userId}`;
    const before = this.calls.get(pair);
    const at = clock();
    if (before !== undefined && at - before.at < AGAIN_MS) return before.isOpen && before.room.id === roomId ? "called" : "too_soon";
    if (!hub.hears(to.userId)) return "offline";
    const call: Call = { who, to, room: { id: roomId, code }, at, isOpen: true };
    this.calls.set(pair, call);
    this.tell(call);
    return "called";
  }

  stop(): Promise<void> {
    this.calls.clear();
    return this.looking.stop();
  }

  private look(): void {
    const { mayStartGame, clock } = this.options;
    for (const [pair, call] of this.calls) {
      if (call.isOpen && !(mayStartGame() && this.codeFor(call.who.publicKey, call.to.publicKey, call.room.id) !== undefined)) {
        call.isOpen = false;
        this.tell(call);
      }
      // Until then it still counts as the latest.
      if (!call.isOpen && clock() - call.at >= AGAIN_MS) this.calls.delete(pair);
    }
  }

  /** The code of the room, if `who` sits in it and it has a seat for `to`: an empty one, or a bot's. */
  private codeFor(who: PublicKey, to: PublicKey, roomId: string): string | undefined {
    const { poker, sessions } = this.options;
    if (!poker.hasRoom(roomId)) return undefined;
    const { status, seats, code } = poker.findRoom(roomId);
    const people = seats.flatMap(({ kind, playerId }) => (kind === "human" && playerId !== undefined ? [sessions.getSeatProfile(playerId)?.publicKey] : []));
    return status === "WAITING" && people.length < seats.length && people.includes(who) && !people.includes(to) ? code : undefined;
  }

  private tell({ who: { publicKey: u, name, avatar }, to, room: { code }, isOpen }: Call): void {
    this.options.hub.toUser(to.userId, { type: "SOCIAL_CALL", player: { u, name, avatar }, code, over: !isOpen });
  }
}
