import { type Seat, SEATS } from "@domino-poker/core/classic";
import { autoBid, autoMove, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { cup } from "@domino-poker/shared";

import type { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { eyeTeams } from "../../src/teams/eyeTeams.js";
import type { FakeClock } from "../cup/fakeClock.js";
import { NetWorld, type Client } from "../cup/netWorld.js";
import { FOUR, type TableOptions } from "../cup/tableWorld.js";
import { gameAtTable, overhear, owning, RoomWorld, type Player } from "../lightning/wholeGames.js";

/** The tables Crystal Eye is played at, a room's and the cup's, in one form: who comes, what they do, and what each is sent. */

export type Kind = "room" | "cup";

export const GUEST = "a guest";
const [EVE, FAY] = ["eve", "fay"];
/** Names that would be found in any frame, and are in no game without the Eye. */
const OWLS = "team-of-the-night-owls";
const LARKS = "team-of-the-day-larks";

/** Two teams at a table: mates across it, side by side, everybody with the Eye, and two against one. */
const TEAMS = [
  [OWLS, LARKS, OWLS, null],
  [OWLS, OWLS, LARKS, LARKS],
  [LARKS, OWLS, OWLS, null],
  [OWLS, LARKS, OWLS, LARKS],
  [null, OWLS, null, LARKS]
] as const;

/** All that makes one game another one. A number is always the same game. */
export interface Plan {
  readonly n: number;
  /** With which team each seat has the Eye. */
  readonly teams: (typeof TEAMS)[number];
  readonly lightning: readonly Seat[];
  /** Who never bids or plays, so the clock does it for them. They press all the same. */
  readonly idle: Seat | undefined;
  /** Whose line is cut while a tile is open. */
  readonly cut: Seat;
  /** A room only: the last seat is a bot's. */
  readonly hasBot: boolean;
  /** The cup only: the server dies in the middle of a round. */
  readonly crashes: boolean;
  /** A room only: who leaves it for good. */
  readonly leaves: Seat | undefined;
}

export function planOf(kind: Kind, n: number): Plan {
  const teams = TEAMS[n % TEAMS.length]!;
  const idle = n % 3 === 0 ? undefined : (((n % 3) + Math.floor(n / 3)) % 4) as Seat;
  return {
    n,
    teams,
    lightning: n % 2 === 0 ? [] : SEATS,
    idle,
    cut: ((n + 1) % 4) as Seat,
    hasBot: kind === "room" && teams[3] === null && n % 4 === 0,
    crashes: kind === "cup" && n % 5 === 2,
    leaves: kind === "room" && n % 10 === 3 ? 1 : undefined
  };
}

/** With which team each account has the Eye; who has none is missing. */
const teamsOf = ({ teams }: Plan): ReadonlyMap<string, string> =>
  new Map(
    FOUR.flatMap((name, seat) => {
      const team = teams[seat] ?? null;
      return team === null ? [] : [[name, team] as const];
    })
  );

type Fields = Readonly<Record<string, unknown>>;

export interface Frame {
  readonly at: number;
  readonly payload: string;
  /** The game as it was when this was sent. */
  readonly game: MultiplayerGameState | undefined;
}

/** A table, everybody who sits at it, looks at it or passes by, and what each has been sent. */
export abstract class Side {
  abstract readonly clock: FakeClock;
  /** What this side has logged since that was last read. */
  lines: string[] = [];
  private frames = new Map<string, Frame[]>();

  abstract game(): MultiplayerGameState | undefined;
  abstract isOver(): boolean;
  /** `name`, whose turn it is, bids or plays. */
  abstract move(name: string): void;
  abstract press(name: string, target: Seat, back: number, requestId: string): void;
  abstract cut(name: string): void;
  /** Everything a page does that comes back, one thing after the other. */
  abstract comeBack(name: string): readonly (() => Promise<void> | void)[];
  /** Everybody whose page is open and is shown the table. */
  abstract atTable(): readonly string[];
  /** Whether the clock or the autopilot plays for the seat. */
  abstract isPlayedFor(seat: Seat): boolean;
  /** What pages that are at no table show of it. */
  abstract shownOutside(): string;
  /** All that is written down of the game, but the one place that says who has the Eye. */
  abstract stored(): string;

  protected listen(gateway: WebSocketGateway): void {
    overhear(gateway, (userId = GUEST, payload) => {
      if (!this.frames.has(userId)) this.frames.set(userId, []);
      this.frames.get(userId)!.push({ at: this.clock.now(), payload, game: this.game() });
    });
  }

  /** What each was sent since this was last asked. */
  heard(): ReadonlyMap<string, readonly Frame[]> {
    const { frames } = this;
    this.frames = new Map();
    return frames;
  }
}

export class Room extends Side {
  readonly world: RoomWorld;
  readonly clock: FakeClock;
  readonly pages = new Map<string, Player>();
  private readonly people: readonly string[];
  /** The last event a page had seen as its line was cut. */
  private lastSeq = 0;

  constructor(plan: Plan, hasEye: boolean) {
    super();
    const { n, lightning, hasBot } = plan;
    this.people = hasBot ? FOUR.slice(0, 3) : FOUR;
    this.world = new RoomWorld({
      seed: `a room's game ${n}`,
      owners: owning(...lightning.map((seat) => FOUR[seat]!)),
      ...(hasEye ? { eye: async () => teamsOf(plan) } : {})
    });
    this.clock = this.world.clock;
    this.listen(this.world.gateway);
  }

  async open(): Promise<void> {
    const { world } = this;
    for (const name of [...this.people, EVE]) this.pages.set(name, await world.connect(name));
    this.pages.set(GUEST, await world.connect(undefined));
    await world.seat(this.people.map((name) => this.pages.get(name)!));
    this.lookFromTheLobby();
    await world.start(this.pages.get(FOUR[0])!);
    this.lookFromTheLobby();
  }

  private lookFromTheLobby(): void {
    for (const name of [EVE, GUEST]) this.world.say(this.pages.get(name)!, { type: "VIEW_ROOM", roomId: this.world.roomId });
  }

  game = (): MultiplayerGameState | undefined => this.world?.state();
  isOver = (): boolean => this.game() === undefined;

  move(name: string): void {
    this.world.step([this.pages.get(name)!]);
  }

  press(name: string, target: Seat, back: number, requestId: string): void {
    const turnId = this.game()?.currentTurn?.turnId ?? "none";
    this.world.say(this.pages.get(name)!, { type: "OPEN_EYE", requestId, roomId: this.world.roomId, turnId, seat: target, back });
  }

  cut(name: string): void {
    this.lastSeq = this.world.rooms.getSeq(this.world.roomId);
    this.world.gateway.close(this.pages.get(name)!);
    this.pages.delete(name);
  }

  comeBack(name: string): readonly (() => Promise<void> | void)[] {
    const say = (message: Fields) => () => this.world.say(this.pages.get(name)!, { roomId: this.world.roomId, ...message });
    return [
      async () => void this.pages.set(name, await this.world.connect(name, true)),
      say({ type: "PLAYER_RESUME" }),
      say({ type: "REQUEST_SNAPSHOT", lastSeq: this.lastSeq }),
      say({ type: "REQUEST_SNAPSHOT" }),
      () => this.lookFromTheLobby()
    ];
  }

  /** A page asks what came after the last event it knows, although there was none. */
  askAnew(name: string): void {
    this.world.say(this.pages.get(name)!, { type: "REQUEST_SNAPSHOT", roomId: this.world.roomId, lastSeq: this.world.rooms.getSeq(this.world.roomId) });
  }

  leave(name: string): void {
    this.world.say(this.pages.get(name)!, { type: "LEAVE_ROOM" });
    this.left = name;
  }
  private left: string | undefined;

  atTable = (): readonly string[] => this.people.filter((name) => this.pages.has(name) && name !== this.left);
  isPlayedFor = (seat: Seat): boolean => this.game()?.players[seat]?.autoPlayEnabled === true;
  shownOutside = (): string => "";

  stored(): string {
    // Who has the Eye may stand in the record of the match under its own name, for the review after the game.
    const started = this.world.started.map((record) => Object.fromEntries(Object.entries(record).filter(([field]) => !field.startsWith("eye"))));
    return JSON.stringify([this.world.events, started]);
  }
}

export class CupTable extends Side {
  readonly world = new NetWorld();
  readonly clock = this.world.clock;
  readonly pages = new Map<string, Client>();
  private readonly options: TableOptions;
  private key!: cup.TableKey;

  constructor(plan: Plan, hasEye: boolean) {
    super();
    const { n, lightning } = plan;
    this.options = {
      seed: Uint8Array.from({ length: 32 }, (_, at) => (at * 37 + n * 11 + 5) & 0xff),
      stage: n % 3,
      tableNo: n + 1,
      startsIn: 5_000,
      lightningSeats: lightning,
      ...(hasEye ? { eyeTeams: eyeTeams(FOUR, teamsOf(plan)) } : {})
    };
    this.listen(this.world.gateway);
  }

  async open(): Promise<void> {
    await this.comeIn(() => (this.key = this.world.open(this.options)));
  }

  private async comeIn(then: () => void = () => undefined): Promise<void> {
    for (const name of [...FOUR, EVE]) this.pages.set(name, await this.world.connect(name));
    this.pages.set(GUEST, await this.world.connect(undefined));
    then();
    for (const name of [EVE, GUEST]) this.say(name, "WATCH");
  }

  /** Not by the client's own ways, which read each frame against its schema: a hundred matches are too many for that. */
  private say(name: string, type: string, rest: Fields = {}, requestId = "asked"): void {
    this.pages.get(name)!.say({ type: `CUP_TABLE_${type}`, requestId, table: this.key, ...rest });
  }

  game = (): MultiplayerGameState | undefined => gameAtTable(this.world);
  isOver = (): boolean => this.world.sink.results.length > 0;

  move(name: string): void {
    const game = this.game()!;
    const { turnId, playerId, phase } = game.currentTurn!;
    if (phase === "bidding") this.say(name, "BID", { turnId, bid: autoBid(game, playerId)!.bid }, turnId);
    else this.say(name, "MOVE", { turnId, ...autoMove(game, playerId) }, turnId);
  }

  press(name: string, target: Seat, back: number, requestId: string): void {
    this.say(name, "OPEN_EYE", { turnId: this.game()?.currentTurn?.turnId ?? "none", seat: target, back }, requestId);
  }

  cut(name: string): void {
    this.pages.get(name)!.drop();
    this.gone.set(name, this.pages.get(name)!);
    this.pages.delete(name);
  }
  private readonly gone = new Map<string, Client>();

  comeBack(name: string): readonly (() => Promise<void> | void)[] {
    return [
      async () => void this.pages.set(name, await this.world.connect(name, { inPlaceOf: this.gone.get(name)! })),
      () => this.say(name, "RESUME"),
      // Somebody who has not seen the tile being opened.
      async () => void this.pages.set(FAY, await this.world.connect(FAY)),
      () => this.say(FAY, "WATCH")
    ];
  }

  /** The process dies with every connection. */
  crash(): void {
    this.world.tables.dispose(this.key);
    for (const page of this.pages.values()) page.drop();
    this.pages.clear();
  }

  /** Another process opens the table again, from what was saved last. */
  async openAgain(): Promise<void> {
    const { sink, inputs } = this.world;
    this.world.restore(sink.checkpoints.at(-1)!, { ...this.options, startsIn: 0, dealAttempt: inputs.at(-1)!.dealAttempt + 1 });
    await this.comeIn();
  }

  atTable = (): readonly string[] => [...this.pages.keys()].filter((name) => name !== GUEST);
  isPlayedFor(seat: Seat): boolean {
    const shown = this.world.tables.publicViews(this.key.cupId)[0]?.view.seats[seat];
    return shown?.kind === "user" && shown.control === "autopilot";
  }
  shownOutside = (): string => JSON.stringify(this.world.tables.publicViews(this.key.cupId).map(({ view, watchers }) => cup.tableNow(view, watchers)));
  stored = (): string => JSON.stringify([this.world.sink.checkpoints, this.world.sink.results, this.world.logged]);
}
