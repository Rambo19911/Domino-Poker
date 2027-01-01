import { performance } from "node:perf_hooks";

import { league } from "@domino-poker/shared";

import { playsOf, type Play } from "./plays.js";
import { Wire, type Frame, type Who } from "./Wire.js";

const PING_MS = 15_000;
/** So long the page waits while the week before is being counted. */
const ASKS_AGAIN_MS = 1_000;

export interface LeagueAnswers {
  /** From the opening to the table: for that the database is asked. */
  opened(ms: number): void;
  /** To each bid and tile. */
  played(ms: number): void;
  /** What a page is told instead of an answer, beside a tile that the rules do not take. */
  refused(code: string): void;
  over(): void;
}

/** Somebody who plays today's game of the league and thinks for `thinksMs` before each play. */
export class LeaguePlayer {
  private readonly wire: Wire;
  private asked = 0;
  private at = 0;
  private waitsFor: "table" | "play" | undefined;
  private turnId: string | undefined;
  private plays: readonly Play[] = [];

  constructor(
    who: Who,
    private readonly thinksMs: number,
    private readonly answers: LeagueAnswers
  ) {
    this.wire = new Wire({ ...who, capabilities: [league.LEAGUE_CAPABILITY] }, "/ws", PING_MS, (frame) => this.hear(frame));
  }

  private hear(frame: Frame): void {
    if (frame.type === "WELCOME") this.open();
    else if (frame.type === "LEAGUE_TABLE") this.look(frame.view);
    else if (frame.type === "LEAGUE_OVER") this.end();
    else if (frame.type === "LEAGUE_ERROR") this.takeRefusal(frame.code);
  }

  private open(): void {
    this.say("table", { type: "LEAGUE_OPEN", requestId: this.nextId() });
  }

  private look(view: Extract<league.ServerMessage, { type: "LEAGUE_TABLE" }>["view"]): void {
    this.take();
    const { turnId } = view;
    const plays = playsOf(view);
    if (turnId === undefined || turnId === this.turnId || plays.length === 0) return;
    this.turnId = turnId;
    this.plays = plays;
    setTimeout(() => this.play(turnId), this.thinksMs);
  }

  private play(turnId: string): void {
    const [play, ...others] = this.plays;
    if (play === undefined) return;
    this.plays = others;
    const about = { requestId: this.nextId(), turnId };
    this.say("play", "bid" in play ? { type: "LEAGUE_BID", ...about, ...play } : { type: "LEAGUE_MOVE", ...about, ...play });
  }

  private takeRefusal(code: league.LeagueErrorCode): void {
    this.take();
    if (code === "refused" && this.turnId !== undefined) this.play(this.turnId);
    else if (code === "counting") setTimeout(() => this.open(), ASKS_AGAIN_MS);
    else this.answers.refused(code);
  }

  private end(): void {
    this.take();
    this.answers.over();
    this.wire.cut();
  }

  private say(waitsFor: "table" | "play", message: league.ClientMessage): void {
    this.waitsFor = waitsFor;
    this.at = performance.now();
    this.wire.say(message);
  }

  private take(): void {
    if (this.waitsFor === undefined) return;
    const ms = performance.now() - this.at;
    if (this.waitsFor === "table") this.answers.opened(ms);
    else this.answers.played(ms);
    this.waitsFor = undefined;
  }

  private nextId(): string {
    return `league-${(this.asked += 1)}`;
  }
}
