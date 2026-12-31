/**
 * The cup's live topics from what the database and the live tables say. Pure:
 * facts in, topics out. The server reads, calls here, and sends what changed.
 *
 * A table that is done is told as its rows say. A table that plays is told
 * with its live points and marks and no place: until the match is over nobody
 * knows the order. The race orders runners-up as the cup does, as far as the
 * rows tell: points, exact bids, the last round; a live table counts by its
 * points so far, and an exact tie stays in table order, since the cup's own
 * tie key is drawn from a seed nobody may see before the cup is over.
 */
import { CUP_CONFIG } from "./config.js";
import type { StageRow } from "./conduct.js";
import type { Control, Presence } from "./control.js";
import type { DonationAmount, TopPatrons } from "./donation.js";
import type { KeyedPlayer, SeatNo } from "./draw.js";
import type { Entry, EntryState } from "./entry.js";
import { GONE_PLAYER } from "./gone.js";
import type { Cup, CupState } from "./lifecycle.js";
import {
  RACE_BELOW_CUT,
  type BestPlayer,
  type Fate,
  type GoneRaceRow,
  type LivePlayer,
  type LiveSeat,
  type LiveTable,
  type MeTopic,
  type MySeat,
  type PlayedCup,
  type RaceRow,
  type RaceTopic,
  type StageTopic,
  type SummaryStage,
  type SummaryTopic,
  type TableState
} from "./live.js";
import { knockoutName, type Stage } from "./plan.js";
import { cupStatus } from "./status.js";
import type { Four, PublicTableView, TableMoment } from "./table.js";
import { cupView, type AccountInCup, type CupStanding, type FieldCounts, type OverCup } from "./view.js";

export interface StageFact extends StageRow {
  readonly state: SummaryStage["state"];
  readonly startsAt: number | null;
}

/** One seat as its row holds it, with the public key of the person in it. `userId` is `null` for a bot. `advanced` is written when the stage ends. */
export type SeatFact = (KeyedPlayer | { readonly userId: null }) & {
  readonly points: number;
  readonly exactBids: number;
  readonly lastRoundPoints: number;
  readonly place: number | null;
  readonly advanced: boolean | null;
};

/** A seat of a paid cup whose person has deleted the account: its row went with the account. `gone` tells it from a bot's, which has no account either. */
export interface GoneSeat {
  readonly gone: true;
  readonly userId: null;
}

export interface TableFact {
  readonly stage: number;
  readonly tableNo: number;
  readonly state: "seated" | "running" | "complete";
  /** Rounds written: all of them once the table is complete. */
  readonly round: number;
  readonly seats: Four<SeatFact | GoneSeat>;
}

/** A person of the drawn field: the name frozen at the start, the avatar as others are told it now. */
export interface PlayerFact {
  readonly userId: string;
  readonly name: string;
  readonly avatar: string;
  readonly state: EntryState;
  /** Wears the badge of a patron of this cup. */
  readonly patron?: true;
}

export interface PlayedFacts {
  readonly cupId: string;
  readonly state: CupState;
  readonly stages: readonly StageFact[];
  /** By stage, then table number. */
  readonly tables: readonly TableFact[];
  readonly players: readonly PlayerFact[];
}

/** What a seat of a live table shows now. A bot has no control and no presence. */
export interface SeatNow {
  readonly points: number;
  readonly control: Control | null;
  readonly presence: Presence | null;
}

/** A table of the played cup that is live on this server. */
export interface TableNow {
  readonly stage: number;
  readonly tableNo: number;
  readonly moment: TableMoment["kind"];
  readonly round: number;
  readonly watchers: number;
  readonly seats: Four<SeatNow>;
  /** The server cannot save the table: it deals nothing until it can. */
  readonly paused?: true;
}

export interface LiveFacts {
  readonly now: number;
  readonly current: Cup;
  readonly field: FieldCounts;
  /** Of the current cup; nobody if left out. */
  readonly patrons?: TopPatrons | undefined;
  readonly last: OverCup | undefined;
  /** The current cup once drawn, else the last cup that was; none before the first. */
  readonly played: PlayedFacts | undefined;
  readonly live: readonly TableNow[];
  /** Of the played cup (`bestPlay`); nobody if left out. */
  readonly best?: readonly BestPlayer[] | undefined;
}

/** What the rows say of one account, as `GET /cup/current` reads them. */
export interface AccountFacts {
  readonly entry: Entry | undefined;
  readonly balance: number;
  readonly standing: CupStanding | undefined;
  /** What it gave to the current cup. */
  readonly donated?: DonationAmount | undefined;
  /** In the cup that was settled last. */
  readonly last: AccountInCup | undefined;
}

export interface LiveTopics {
  readonly summary: SummaryTopic;
  /** By stage index; `null` for a stage that is not drawn. */
  readonly stages: readonly (StageTopic | null)[];
  readonly race: RaceTopic | null;
  /** Every account's latest seat in the current cup, if it is the one played. */
  readonly seats: ReadonlyMap<string, MySeat>;
}

const SEATS = CUP_CONFIG.tableSize;

const mapFour = <T, U>(four: Four<T>, map: (item: T, seat: SeatNo) => U): Four<U> => [map(four[0], 0), map(four[1], 1), map(four[2], 2), map(four[3], 3)];

const keyOf = (table: { readonly stage: number; readonly tableNo: number }): string => `${table.stage}/${table.tableNo}`;

export function liveTopics(facts: LiveFacts): LiveTopics {
  const view = cupView({ cup: facts.current, field: facts.field, patrons: facts.patrons, now: facts.now, last: facts.last });
  const played = facts.played === undefined ? undefined : new Played(facts.played, facts.live, facts.best);
  const race = played?.race();
  const racePlaces = new Map(race?.order.map((row, index) => [row.userId, index + 1]));
  return {
    summary: { cup: view.cup, last: view.last ?? null, played: played?.summary() ?? null },
    stages: played?.stageTopics() ?? [],
    race: race?.topic ?? null,
    seats: played !== undefined && facts.played?.cupId === facts.current.id ? played.seats(racePlaces) : new Map()
  };
}

export function meTopic(facts: LiveFacts, topics: LiveTopics, userId: string, account: AccountFacts): MeTopic {
  const view = cupView({ cup: facts.current, field: facts.field, now: facts.now, last: facts.last, account });
  // `me` is there whenever an account is given.
  return { status: cupStatus(view), account: view.me!, seat: topics.seats.get(userId) ?? null };
}

/** A live table as the topics read it: points and marks of its seats, never a tile. */
export function tableNow(view: PublicTableView, watchers: number): TableNow {
  const seats = mapFour(view.seats, (seat): SeatNow =>
    seat.kind === "user" ? { points: seat.points, control: seat.control, presence: seat.presence } : { points: seat.points, control: null, presence: null }
  );
  // No round is in play before the start: the game counts from its first all the same.
  const round = view.moment.kind === "countdown" ? 0 : view.game.currentRound;
  // A table rebuilt after a restart says so for the rest of its match: a moment the stage does not show.
  return { stage: view.stage, tableNo: view.tableNo, moment: view.moment.kind, round, watchers, seats, ...(view.paused === true ? { paused: true } : {}) };
}

/** The stage a row names, as the plan would have named it. */
function stageOf(row: StageRow): Stage {
  const { index, players, tables, rounds } = row;
  const shape = { index, players, tables, rounds };
  const bots = tables * SEATS - players;
  switch (row.rule) {
    case "heats":
      return { ...shape, rule: "heats", name: "heats", lucky: row.lucky, bots };
    case "final":
      return { ...shape, rule: "final", name: "final", bots };
    case "top2":
    case "win":
      return { ...shape, rule: row.rule, name: knockoutName(players) };
  }
}

const isGone = (seat: SeatFact | GoneSeat): seat is GoneSeat => "gone" in seat;

/** The places of a table nobody left holds, best first: those of the people who are gone. The people of a table hold 1 to their number. */
function gonePlaces(table: TableFact): number[] {
  const people = table.seats.filter((seat) => isGone(seat) || seat.userId !== null);
  const held = table.seats.map((seat) => (isGone(seat) ? null : seat.place));
  return people.map((_seat, index) => index + 1).filter((place) => !held.includes(place));
}

const GONE_RACE_ROW: GoneRaceRow = { ...GONE_PLAYER, t: 0, pts: 0, live: false };

/** A row of the race with what orders it and whose it is: the account stays here, no topic tells it. */
interface RaceEntry extends RaceRow {
  readonly userId: string;
  readonly exactBids: number;
  readonly lastRoundPoints: number;
  readonly advanced: boolean | null;
}

/** One played cup, read once for every topic made of it. */
class Played {
  private readonly people: ReadonlyMap<string, PlayerFact>;
  private readonly live: ReadonlyMap<string, TableNow>;

  constructor(
    private readonly facts: PlayedFacts,
    live: readonly TableNow[],
    private readonly best: readonly BestPlayer[] = []
  ) {
    this.people = new Map(facts.players.map((player) => [player.userId, player]));
    this.live = new Map(live.map((table) => [keyOf(table), table]));
  }

  summary(): PlayedCup {
    const { cupId, state, stages, tables, players } = this.facts;
    return {
      cupId,
      state,
      stages: stages.map((row) => ({
        ...stageOf(row),
        state: row.state,
        startsAt: row.startsAt,
        tablesDone: tables.filter((table) => table.stage === row.index && table.state === "complete").length
      })),
      current: stages.find((row) => row.state === "running")?.index ?? null,
      stillIn: players.filter((player) => player.state === "playing").length,
      ...(this.best.length > 0 ? { best: this.best } : {})
    };
  }

  /** By stage index: the stages are 0 to n - 1, in order. */
  stageTopics(): (StageTopic | null)[] {
    return this.facts.stages.map((row) => this.stageTopic(row));
  }

  /** `order`: the runners-up whose accounts are there. In the topic those who are gone come after them, on their side of the cut. */
  race(): { readonly topic: RaceTopic; readonly order: readonly RaceEntry[] } | undefined {
    const heats = this.facts.stages.find((row) => row.rule === "heats");
    if (heats === undefined || heats.lucky === 0) {
      return undefined;
    }
    const final = heats.state === "complete";
    const tables = this.tablesOf(heats.index);
    const order = tables
      .flatMap((table) => this.runnerUp(table))
      .sort((a, b) => (final ? Number(b.advanced) - Number(a.advanced) : 0) || b.pts - a.pts || b.exactBids - a.exactBids || b.lastRoundPoints - a.lastRoundPoints || a.t - b.t);
    const rows = order.map(({ u, n, a, patron, t, pts, live }): RaceRow => ({ u, n, a, ...(patron !== undefined ? { patron } : {}), t, pts, live }));
    // Nobody is gone before the cup is paid, and then exactly `lucky` of them went through.
    const gone = tables.filter((table) => table.seats.some(isGone) && gonePlaces(table).includes(2)).map(() => GONE_RACE_ROW);
    const through = order.filter((row) => row.advanced === true).length;
    const all = gone.length === 0 ? rows : [...rows.slice(0, through), ...gone.slice(0, heats.lucky - through), ...rows.slice(through), ...gone.slice(heats.lucky - through)];
    return {
      order,
      topic: {
        cupId: this.facts.cupId,
        lucky: heats.lucky,
        tables: tables.length,
        tablesDone: tables.filter((table) => table.state === "complete").length,
        final,
        rows: all.slice(0, heats.lucky + RACE_BELOW_CUT)
      }
    };
  }

  /** Every person's seat in the latest stage they sat in: the tables come by stage, so a later seat replaces an earlier one. */
  seats(racePlaces: ReadonlyMap<string, number>): Map<string, MySeat> {
    const seats = new Map<string, MySeat>();
    for (const table of this.facts.tables) {
      const now = this.nowOf(table);
      mapFour(table.seats, (row, seat) => {
        if (!isGone(row) && row.userId !== null) {
          const control = now?.seats[seat].control ?? null;
          seats.set(row.userId, { stage: table.stage, tableNo: table.tableNo, seat, control, race: racePlaces.get(row.userId) ?? null });
        }
      });
    }
    return seats;
  }

  private stageTopic(row: StageFact): StageTopic | null {
    const index = row.index;
    const tables = this.tablesOf(index);
    if (tables.length === 0) {
      return null;
    }
    const players: LivePlayer[] = [];
    const playerIndex = (person: KeyedPlayer): number => players.push(this.player(person)) - 1;
    return { cupId: this.facts.cupId, stage: index, players, tables: tables.map((table) => this.table(row, table, playerIndex)) };
  }

  private table(stage: StageFact, table: TableFact, playerIndex: (person: KeyedPlayer) => number): LiveTable {
    const now = this.nowOf(table);
    const st: TableState = table.state === "complete" ? "done" : now !== undefined ? (now.moment === "countdown" ? "wait" : "play") : table.state === "seated" ? "wait" : "play";
    const places = table.seats.some(isGone) ? gonePlaces(table) : [];
    const s = mapFour(table.seats, (row, seat): LiveSeat => {
      if (isGone(row)) {
        return { p: null, pts: 0, gone: true, pl: places.shift()! };
      }
      const shown = now?.seats[seat];
      const pts = shown?.points ?? row.points;
      if (row.userId === null) {
        return { p: null, pts };
      }
      // The rows hold a place only once the table is done.
      const place = row.place;
      const goes = place === null ? null : fate(stage, row.advanced, place);
      return {
        p: playerIndex(row),
        pts,
        ...(place !== null ? { pl: place, exactBids: row.exactBids, lastRoundPoints: row.lastRoundPoints } : {}),
        ...(goes !== null ? { f: goes } : {}),
        ...(shown?.control === "autopilot" ? { ap: true } : {}),
        ...(shown?.presence === "offline" ? { off: true } : {})
      };
    });
    return { no: table.tableNo, st, r: now?.round ?? table.round, w: now?.watchers ?? 0, s, ...(now?.paused === true ? { paused: true } : {}) };
  }

  /** The second person of a heats table: by its place once done, by its points so far while it plays. */
  private runnerUp(table: TableFact): RaceEntry[] {
    const now = this.nowOf(table);
    const people = table.seats.flatMap((row, seat) =>
      isGone(row) || row.userId === null ? [] : [{ row, seat, pts: now?.seats[seat as SeatNo].points ?? row.points }]
    );
    const live = table.state !== "complete";
    const second = live ? [...people].sort((a, b) => b.pts - a.pts || a.seat - b.seat)[1] : people.find((person) => person.row.place === 2);
    if (second === undefined) {
      return [];
    }
    const { row, pts } = second;
    return [
      {
        ...this.player(row),
        userId: row.userId,
        t: table.tableNo,
        pts,
        live,
        // Both are written at the end of a match: 0 while the table plays.
        exactBids: row.exactBids,
        lastRoundPoints: row.lastRoundPoints,
        advanced: row.advanced
      }
    ];
  }

  /** What the table shows live, while it is not complete. */
  private nowOf(table: TableFact): TableNow | undefined {
    return table.state === "complete" ? undefined : this.live.get(keyOf(table));
  }

  private tablesOf(stage: number): TableFact[] {
    return this.facts.tables.filter((table) => table.stage === stage);
  }

  private player(person: KeyedPlayer): LivePlayer {
    return livePlayer(person, this.people.get(person.userId));
  }
}

/** A person as every list of the cup tells them. */
export function livePlayer({ publicKey }: Pick<KeyedPlayer, "publicKey">, fact: PlayerFact | undefined): LivePlayer {
  return { u: publicKey, n: fact?.name ?? "", a: fact?.avatar ?? "", ...(fact?.patron !== undefined ? { patron: fact.patron } : {}) };
}

/** Where a person goes from a table that is done: as the rows say once the stage is over, else as its rule and the place say. */
function fate(stage: StageFact, advanced: boolean | null, place: number): Fate | null {
  if (advanced !== null) {
    return advanced ? "through" : "out";
  }
  switch (stage.rule) {
    case "final":
      return null;
    case "heats":
      return place === 1 ? "through" : place === 2 && stage.lucky > 0 ? "race" : "out";
    case "top2":
      return place <= 2 ? "through" : "out";
    case "win":
      return place === 1 ? "through" : "out";
  }
}
