import type { cup } from "@domino-poker/shared";

/**
 * What the Tables tab draws of a stage: its tables, which of them the viewer
 * sits at, and which a search and a filter leave. Pure: the tab draws it.
 */
export type TableFilter = "all" | "live" | "done" | "mine";

export interface SeatView {
  /** Null for a bot. */
  readonly player: cup.LivePlayer | null;
  readonly points: number;
  /** Where the person goes from the table, once it is done; null in the final and while it plays. */
  readonly fate: cup.Fate | null;
  /** Place at the table, once it is done: in the final, the prize place. */
  readonly place: number | null;
  readonly autopilot: boolean;
  readonly away: boolean;
}

/** The viewer's seat in the cup, as `me` tells it. */
export interface MyPlace {
  readonly stage: number;
  readonly tableNo: number;
}

export function seatsOf(table: cup.LiveTable, players: readonly cup.LivePlayer[]): readonly SeatView[] {
  return table.s.map((seat) =>
    seat.p === null
      ? { player: null, points: seat.pts, fate: null, place: null, autopilot: false, away: false }
      : {
          player: players[seat.p] ?? null,
          points: seat.pts,
          fate: seat.f ?? null,
          place: seat.pl ?? null,
          autopilot: seat.ap === true,
          away: seat.off === true
        }
  );
}

export function isMine(stage: number, table: cup.LiveTable, mine: MyPlace | null): boolean {
  return mine !== null && mine.stage === stage && mine.tableNo === table.no;
}

/** "12", "T12", "#12": a table's number. Anything else: part of a name. */
const TABLE_QUERY = /^\s*(?:t|#)?\s*(\d{1,4})\s*$/iu;

export function visibleTables(
  stage: cup.StageTopic,
  filter: TableFilter,
  query: string,
  mine: MyPlace | null
): readonly cup.LiveTable[] {
  const wanted = query.trim().toLocaleLowerCase();
  const number = TABLE_QUERY.exec(wanted)?.[1];
  return stage.tables.filter((table) => {
    if (filter === "live" && table.st === "done") return false;
    if (filter === "done" && table.st !== "done") return false;
    if (filter === "mine" && !isMine(stage.stage, table, mine)) return false;
    if (wanted === "") return true;
    if (number !== undefined) return table.no === Number(number);
    return table.s.some((seat) => seat.p !== null && (stage.players[seat.p]?.n.toLocaleLowerCase().includes(wanted) ?? false));
  });
}

/** How many tables play now: the count beside the filters. */
export function playingCount(stage: cup.StageTopic): number {
  return stage.tables.filter((table) => table.st !== "done").length;
}

// ---- the runners-up race ----

export interface RaceLine {
  readonly place: number;
  readonly row: cup.RaceRow;
  /** The line is the viewer's. */
  readonly mine: boolean;
  /** The cut falls under this line: the first `lucky` go through. */
  readonly cutBelow: boolean;
}

export interface RaceView {
  readonly lines: readonly RaceLine[];
  /** The viewer's place when it is not among the lines shown; null when it is, or when the viewer is not in the race. */
  readonly myPlaceBelow: number | null;
  readonly lucky: number;
  /** Tables of the heats still playing. */
  readonly live: number;
  readonly final: boolean;
}

export function raceView(race: cup.RaceTopic, viewerId: string | null, myPlace: number | null): RaceView {
  const lines = race.rows.map((row, index) => ({
    place: index + 1,
    row,
    mine: viewerId !== null && row.u === viewerId,
    cutBelow: index + 1 === race.lucky && index + 1 < race.rows.length
  }));
  const shown = lines.some((line) => line.mine);
  return {
    lines,
    myPlaceBelow: !shown && myPlace !== null ? myPlace : null,
    lucky: race.lucky,
    live: race.tables - race.tablesDone,
    final: race.final
  };
}

// ---- the champions ----

export interface ChampionCount {
  readonly player: cup.LivePlayer;
  readonly cups: number;
}

/** Who won most, most first; a tie keeps the one who won latest first. */
export function mostCups(rows: readonly cup.ChampionRow[], limit: number): readonly ChampionCount[] {
  const counts = new Map<string, ChampionCount>();
  for (const row of rows) {
    const known = counts.get(row.u);
    counts.set(row.u, { player: known?.player ?? { u: row.u, n: row.n, a: row.a }, cups: (known?.cups ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => b.cups - a.cups).slice(0, limit);
}

export function biggestPrizes(rows: readonly cup.ChampionRow[], limit: number): readonly cup.ChampionRow[] {
  return [...rows].sort((a, b) => b.prize - a.prize).slice(0, limit);
}
