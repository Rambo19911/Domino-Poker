import { league } from "@domino-poker/shared";

import type { LinkState, SharedConnection } from "../live/sharedConnection";
import { jitteredDelay, type MoveIntent } from "../mp/MultiplayerClient";
import { newUuid } from "../newUuid";
import { Kept } from "../social/Kept";
import type { EyePress } from "../sp/spTable";
import { NO_GAME, ownTurn, reduceLeague, type LeagueAction, type LeagueState, type OtherTable } from "./gameState";
import { tableInClassicFrame, tableInCupFrame, tableInView } from "./otherTable";

/** After these answers the same is asked again, and nobody tells the page when: the week is still counted, or the server is busy. */
const ASK_LATER: ReadonlySet<league.LeagueErrorCode> = new Set(["counting", "unavailable", "rate_limited"]);
/** The longest each wait is; the last one goes on. All pages meet such a server at once on a Monday, so chance cuts them. */
const WAITS_MS = [3_000, 6_000, 12_000, 30_000];
/**
 * Before the day ends by so much it counts as past: a request takes a moment to get there, and one that comes after
 * midnight begins the game of the new day, which nobody has asked for.
 */
const ON_THE_WAY_MS = 2_000;

interface TurnRequest {
  readonly requestId: string;
  readonly turnId: string;
}

/**
 * The player at the league's table, from its making to `leave`. It holds the games' line, asks for the day's game whenever
 * that opens, which begins the game or goes on with it, and keeps what is told (`reduceLeague`).
 */
export class LeagueGame extends Kept<LeagueState> {
  private readonly stops: readonly (() => void)[];
  private waits = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly connection: SharedConnection) {
    super(NO_GAME);
    this.stops = [
      connection.onLeagueFrame((frame) => this.receive(frame)),
      connection.onGameView((view) => this.noteSeat(tableInView(view))),
      connection.onClassicFrame((frame) => this.noteSeat(tableInClassicFrame(frame))),
      connection.onCupFrame((frame) => this.noteSeat(tableInCupFrame(frame))),
      connection.onLink((link) => this.follow(link)),
      connection.hold("league")
    ];
    // Somebody else may have held the line before, and what it has told is not told again.
    this.follow(connection.link());
    this.noteSeat(tableInView(connection.gameView()));
  }

  /** The player goes away from the table, and its game waits. */
  leave(): void {
    clearTimeout(this.timer);
    this.connection.sendLeague({ type: "LEAGUE_LEAVE" });
    this.stops.forEach((stop) => stop());
  }

  bid(bid: number): void {
    this.take((turn) => ({ type: "LEAGUE_BID", ...turn, bid }));
  }

  move(move: MoveIntent): void {
    this.take((turn) => ({ type: "LEAGUE_MOVE", ...turn, move }));
  }

  /** Asks the Sage about the tile to play. The next table says that this turn has its hint. */
  hint(): void {
    const turn = this.nextTurn();
    if (turn === null || this.get().hinting !== null) return;
    this.connection.sendLeague({ type: "LEAGUE_HINT", ...turn });
    this.dispatch({ type: "hintAsked", requestId: turn.requestId });
  }

  /** Opens a back with Crystal Eye. False: it could not go. */
  openEye({ seat, back }: EyePress): boolean {
    const turn = this.nextTurn();
    if (turn === null) return false;
    this.connection.sendLeague({ type: "LEAGUE_OPEN_EYE", ...turn, seat, back });
    this.dispatch({ type: "backPressed", requestId: turn.requestId });
    return true;
  }

  /** Takes the line back from another tab. */
  playHere(): void {
    this.connection.retry();
  }

  /** A request for the turn the player may take now; null: there is none. */
  private nextTurn(): TurnRequest | null {
    const turnId = ownTurn(this.get());
    return turnId === null ? null : { requestId: newUuid(), turnId };
  }

  private take(make: (turn: TurnRequest) => league.ClientMessage): void {
    const turn = this.nextTurn();
    if (turn === null) return;
    this.connection.sendLeague(make(turn));
    this.dispatch({ type: "moved", ...turn });
  }

  private follow(link: LinkState): void {
    clearTimeout(this.timer);
    this.waits = 0;
    this.dispatch({ type: "link", link });
    if (link !== "open" || this.get().over !== null) return;
    if (this.isDayPast()) this.dispatch({ type: "dayPassed" });
    else this.ask();
  }

  private ask(): void {
    const requestId = newUuid();
    this.connection.sendLeague({ type: "LEAGUE_OPEN", requestId });
    this.dispatch({ type: "asked", requestId });
  }

  /** While the line holds, the server tells of the end of the day by itself. */
  private askAgain(): void {
    if (!this.isDayPast()) this.ask();
  }

  private askLater(): void {
    const longest = WAITS_MS[Math.min(this.waits, WAITS_MS.length - 1)]!;
    this.waits += 1;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.askAgain(), jitteredDelay(longest, Math.random()));
  }

  private isDayPast(): boolean {
    const { table } = this.get();
    return table !== null && Date.now() >= table.endsAt - ON_THE_WAY_MS;
  }

  private receive(frame: unknown): void {
    const message = league.serverMessageSchema.safeParse(frame).data;
    if (message === undefined) return;
    const before = this.get();
    this.dispatch({ type: "told", message, now: Date.now() });
    if (message.type !== "LEAGUE_ERROR") this.waits = 0;
    // A refusal that changes nothing is of nothing the page still waits for.
    else if (this.get() !== before) this.afterRefusal(message.code);
  }

  private afterRefusal(code: league.LeagueErrorCode): void {
    if (code === "closed") this.askAgain();
    else if (ASK_LATER.has(code)) this.askLater();
  }

  private noteSeat(at: OtherTable | null): void {
    if (at !== null) this.dispatch({ type: "seated", at });
  }

  private dispatch(action: LeagueAction): void {
    const state = reduceLeague(this.get(), action);
    if (state !== this.get()) this.become(state);
  }
}
