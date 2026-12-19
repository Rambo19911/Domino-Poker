import type { cup } from "@domino-poker/shared";

import type { LiveState } from "./live/liveState";
import type { CupModel } from "./model";

/**
 * The table the viewer plays at, as the live topics tell it: what the bar
 * says while the account's entry still reads "playing" (it does until the
 * whole stage is over, also after its own table is done).
 */
export interface OwnTable {
  readonly tableNo: number;
  readonly state: cup.TableState;
  readonly round: number;
  readonly rounds: number;
  /** When play starts at the stage's tables; null until it is drawn. */
  readonly startsAt: number | null;
  readonly points: number;
  /** Where the viewer goes from the table, once it is done; null in the final. */
  readonly fate: cup.Fate | null;
  readonly autopilot: boolean;
  /** The viewer's place in the runners-up race, while in it. */
  readonly race: { readonly place: number; readonly lucky: number; readonly live: number } | null;
  /** The stage after this one. */
  readonly next: cup.Stage | null;
}

export function ownTable(model: CupModel, state: LiveState): OwnTable | null {
  const seat = state.me?.data.seat;
  if (model.player.code !== "playing" || seat === undefined || seat === null) return null;
  const stage = state.stages[seat.stage]?.data;
  const table = stage?.cupId === model.id ? stage.tables.find((each) => each.no === seat.tableNo) : undefined;
  const mine = table?.s[seat.seat];
  if (table === undefined || mine === undefined || mine.p === null) return null;
  const row = model.stages[seat.stage];
  const race = state.race?.data;
  return {
    tableNo: table.no,
    state: table.st,
    round: table.r,
    rounds: row?.stage.rounds ?? table.r,
    startsAt: row?.progress?.startsAt ?? null,
    points: mine.pts,
    fate: mine.f ?? null,
    autopilot: mine.ap === true || seat.control === "autopilot",
    race:
      seat.race !== null && race !== null && race !== undefined && race.cupId === model.id
        ? { place: seat.race, lucky: race.lucky, live: race.tables - race.tablesDone }
        : null,
    next: model.stages[seat.stage + 1]?.stage ?? null
  };
}
