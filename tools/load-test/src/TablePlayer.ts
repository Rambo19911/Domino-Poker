import { performance } from "node:perf_hooks";

import type { ServerEvent, StateSnapshotEvent } from "@domino-poker/shared";

import { playsOf, type Play } from "./plays.js";
import { Wire, type Frame, type Who } from "./Wire.js";

/** So often a page at the tables asks whether its line still lives. */
const PING_MS = 15_000;

/** What was said last at the table, and what is said if the server refuses it. */
interface Said {
  readonly requestId: string;
  readonly roomId: string;
  readonly turnId: string;
  readonly at: number;
  readonly otherwise: readonly Play[];
}

/** Somebody who sits down at tables of Domino Poker, and says what they play whenever it is their turn: at once, or after `thinksMs`. */
export class TablePlayer {
  readonly wire: Wire;
  /** Resolves when the server has let them in. */
  readonly isIn: Promise<unknown>;
  /** What the server has not answered yet. */
  said: Said | undefined;
  private lastTurnId: string | undefined;
  private plays = 0;
  /** While they pause: the table as they saw it last. */
  private seen: StateSnapshotEvent | "nothing" | undefined;

  private tellOver: (() => void) | undefined;

  /** `answered` hears how long the server took to answer each play, one it refused too. */
  constructor(
    who: Who,
    private readonly answered: (ms: number) => void = () => undefined,
    private readonly thinksMs = 0
  ) {
    this.wire = new Wire(who, "/ws", PING_MS, (frame) => this.hear(frame));
    this.isIn = this.wire.next("WELCOME");
  }

  /** Opens a table, and gives its id. */
  async openTable(numberOfRounds?: number): Promise<string> {
    const opened = this.wire.next("ROOM_CREATED");
    this.wire.say({ type: "CREATE_ROOM", ...(numberOfRounds === undefined ? {} : { numberOfRounds }) });
    return (await opened).room.id;
  }

  async join(roomId: string): Promise<void> {
    const joined = this.wire.next("ROOM_JOINED");
    this.wire.say({ type: "JOIN_ROOM", roomId });
    await joined;
  }

  async leave(): Promise<void> {
    const left = this.wire.next("ROOM_LEFT");
    this.wire.say({ type: "LEAVE_ROOM" });
    await left;
  }

  /** Resolves when the game at the table has ended. */
  untilOver(): Promise<void> {
    return new Promise((resolve) => (this.tellOver = resolve));
  }

  /** Says nothing until they go on: then whatever is their turn by that time. */
  pause(): void {
    this.seen ??= "nothing";
  }

  goOn(): void {
    const { seen } = this;
    this.seen = undefined;
    if (seen !== undefined && seen !== "nothing") this.look(seen);
  }

  private hear(frame: Frame): void {
    if (frame.type === "STATE_SNAPSHOT") {
      if (frame.snapshot.phase === "gameEnd") this.tellOver?.();
      this.look(frame);
    } else if (this.said !== undefined && isAnswerTo(this.said, frame)) this.take(this.said, frame.type === "ERROR");
  }

  private look(frame: StateSnapshotEvent): void {
    if (this.seen !== undefined) {
      this.seen = frame;
      return;
    }
    const { roomId, snapshot } = frame;
    const { turnId } = snapshot;
    if (turnId === undefined || turnId === this.lastTurnId) return;
    const plays = playsOf(snapshot);
    if (this.thinksMs === 0 || plays.length === 0) return this.say(roomId, turnId, plays);
    this.lastTurnId = turnId;
    setTimeout(() => this.say(roomId, turnId, plays), this.thinksMs);
  }

  private say(roomId: string, turnId: string, [play, ...otherwise]: readonly Play[]): void {
    if (play === undefined) return;
    this.lastTurnId = turnId;
    const about = { requestId: `play-${(this.plays += 1)}`, roomId, turnId };
    this.said = { ...about, at: performance.now(), otherwise };
    this.wire.say("bid" in play ? { type: "SUBMIT_BID", ...about, ...play } : { type: "SUBMIT_MOVE", ...about, ...play });
  }

  private take({ at, roomId, turnId, otherwise }: Said, isRefused: boolean): void {
    this.said = undefined;
    this.answered(performance.now() - at);
    if (isRefused) this.say(roomId, turnId, otherwise);
  }
}

const isAnswerTo = ({ requestId, turnId }: Said, frame: Frame): frame is Extract<ServerEvent, { type: "ERROR" | "GAME_EVENT" }> =>
  frame.type === "ERROR"
    ? frame.requestId === requestId
    : frame.type === "GAME_EVENT" && (frame.event.type === "BID_ACCEPTED" || frame.event.type === "MOVE_ACCEPTED") && frame.event.turnId === turnId;
