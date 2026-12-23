import { cup } from "@domino-poker/shared";

import type { LiveState } from "./live/liveState";
import { playedOf } from "./live/topics";

/**
 * What the Tables tab draws of a stage: its tables, which of them the viewer
 * sits at, and which a search and a filter leave. Pure: the tab draws it.
 */
export type TableFilter = "all" | "live" | "done" | "mine";

/** Who sits in a seat, or won: null for a bot; `gone` when the account is deleted, and nothing of the person is known. */
export type Sitter = cup.LivePlayer | "gone" | null;

export interface SeatView {
  readonly player: Sitter;
  /** Null for one who is gone. */
  readonly points: number | null;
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

/** Who looks at the tables. */
export interface TableViewer {
  readonly signedIn: boolean;
  /** The viewer's seat in this week's cup, while it is the one played. */
  readonly mine: MyPlace | null;
  /** The viewer's own table still plays: watching waits until it is over (decision 22). */
  readonly playing: boolean;
}

export function viewerAt(state: LiveState, cupId: string, viewerId: string | null): TableViewer {
  const seat = state.me?.data.seat ?? null;
  const mine = seat === null || playedOf(state)?.cupId !== cupId ? null : seat;
  // Its state is not known yet: it plays.
  const playing = mine !== null && state.stages[mine.stage]?.data?.tables.find((table) => table.no === mine.tableNo)?.st !== "done";
  return { signedIn: viewerId !== null, mine, playing };
}

export function seatsOf(table: cup.LiveTable, players: readonly cup.LivePlayer[]): readonly SeatView[] {
  return table.s.map((seat) =>
    "gone" in seat
      ? { player: "gone", points: null, fate: null, place: seat.pl, autopilot: false, away: false }
      : seat.p === null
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

/** The name written for a seat; `bot`: the word for a bot. */
export function sitterName(player: Sitter, bot: string): string {
  return player === null ? bot : player === "gone" ? cup.GONE_NAME : player.n;
}

export function isMine(stage: number, table: cup.LiveTable, mine: MyPlace | null): boolean {
  return mine !== null && mine.stage === stage && mine.tableNo === table.no;
}

/** "12", "T12", "#12": a table's number. Anything else: part of a name. */
const TABLE_QUERY = /^\s*(?:t|#)?\s*(\d{1,4})\s*$/iu;

/** The table a search names by its number; null when it is part of a name. */
export function tableNumber(query: string): number | null {
  const number = TABLE_QUERY.exec(query)?.[1];
  return number === undefined ? null : Number(number);
}

export function visibleTables(
  stage: cup.StageTopic,
  filter: TableFilter,
  query: string,
  mine: MyPlace | null
): readonly cup.LiveTable[] {
  const wanted = query.trim().toLocaleLowerCase();
  const number = tableNumber(wanted);
  return stage.tables.filter((table) => {
    if (filter === "live" && table.st === "done") return false;
    if (filter === "done" && table.st !== "done") return false;
    if (filter === "mine" && !isMine(stage.stage, table, mine)) return false;
    if (wanted === "") return true;
    if (number !== null) return table.no === number;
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
  readonly row: cup.RaceTopic["rows"][number];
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
  readonly player: cup.LivePlayer & Pick<cup.ChampionRow, "loadout">;
  readonly cups: number;
}

export type ChampionRows = cup.LiveChampionsList["rows"];

/** Who won most, most first; a tie keeps the one who won latest first. Cups of champions who are gone count for nobody: whether two are of one person is not known. */
export function mostCups(rows: ChampionRows, limit: number): readonly ChampionCount[] {
  const counts = new Map<string, ChampionCount>();
  for (const row of rows) {
    if ("gone" in row) continue;
    const known = counts.get(row.u);
    counts.set(row.u, { player: known?.player ?? { u: row.u, n: row.n, a: row.a, loadout: row.loadout }, cups: (known?.cups ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => b.cups - a.cups).slice(0, limit);
}

export function biggestPrizes(rows: ChampionRows, limit: number): ChampionRows {
  return [...rows].sort((a, b) => b.prize - a.prize).slice(0, limit);
}

/**
 * The seats as the tab lists them: in seat order while the table plays, and
 * once it is done best first, as it ended. Points first; a tie between people
 * is broken by their place, which the server ranked with every tiebreak. A bot
 * holds no place and sits where its points put it. One who is gone has a place
 * but no points: right before whoever came next, or last.
 */
export function seatsShown(table: cup.LiveTable, players: readonly cup.LivePlayer[]): readonly SeatView[] {
  const seats = seatsOf(table, players);
  if (table.st !== "done") return seats;
  const shown = seats.filter((seat) => seat.points !== null).sort((a, b) => b.points! - a.points! || (a.place ?? Infinity) - (b.place ?? Infinity));
  for (const gone of seats.filter((seat) => seat.points === null).sort((a, b) => a.place! - b.place!)) {
    const next = shown.findIndex((seat) => seat.place !== null && seat.place > gone.place!);
    shown.splice(next < 0 ? shown.length : next, 0, gone);
  }
  return shown;
}

/**
 * What a table card does for the viewer: open the account's own table, watch
 * another, or nothing, and why, so the card can say so before anyone asks.
 * A finished table opens nothing, the account's own included: its result
 * reaches the account by itself, and nobody watches a table that is over.
 * Watching needs an account, waits until the account's own table is over
 * (decision 22), and is full at the cup's limit of watchers, except in the
 * final.
 */
export type WatchOffer =
  | { readonly kind: "own" }
  | { readonly kind: "watch" }
  | { readonly kind: "no"; readonly why: "finished" | "account" | "playing" | "full" };

export function watchOffer(
  stage: cup.StageTopic,
  table: cup.LiveTable,
  viewer: TableViewer,
  final: boolean
): WatchOffer {
  if (table.st === "done") return { kind: "no", why: "finished" };
  if (isMine(stage.stage, table, viewer.mine)) return { kind: "own" };
  if (!viewer.signedIn) return { kind: "no", why: "account" };
  if (viewer.playing) return { kind: "no", why: "playing" };
  if (!final && table.w >= cup.CUP_TABLE_AUDIENCE.maxWatchers) return { kind: "no", why: "full" };
  return { kind: "watch" };
}
