import type { MultiplayerRng } from "../../multiplayer/determinism";
import { applyClassicCommand, startClassicMatch } from "../applyClassicCommand";
import { classicPlayerSnapshot } from "../snapshots";
import type { ClassicSetup, ClassicState, Play, Seat } from "../types";
import { chooseMove, type BotLevel } from "./chooseMove";
import { classicBotView, type ClassicBotView } from "./view";

/** Kā bots izvēlas gājienu; noklusējums `chooseMove`, mērījums var to ietīt (laika mērīšanai). */
export type BotChooser = (view: ClassicBotView, level: BotLevel, rng: MultiplayerRng) => Play;

/** Botu spēles iznākums: vietas pēc R12 un cik bota gājienu kodols atteica. */
export interface BotMatchResult {
  readonly standings: readonly Seat[];
  readonly illegal: number;
}

/**
 * Četri boti spēlē vienu spēli līdz beigām (03. daļa, `classic:bots`). Katru gājienu sūta caur
 * kodolu kā `PLAY`, tāpat kā serveris; ja kodols to atsaka, to saskaita un vietā spēlē pulkstenis
 * (R13), lai spēle beidzas. Starp raundiem sūta `NEXT_ROUND`. Nederīgiem iestatījumiem (vai
 * stāvoklim, kurā kārtas vietai nav gājiena, ko neviena spēle nesasniedz) vietu nav.
 */
export function playBotMatch(
  setup: ClassicSetup,
  levels: readonly [BotLevel, BotLevel, BotLevel, BotLevel],
  rng: MultiplayerRng,
  choose: BotChooser = chooseMove
): BotMatchResult {
  const started = startClassicMatch(setup);
  let state: ClassicState | undefined = started.ok ? started.state : undefined;
  let illegal = 0;
  while (state !== undefined && state.phase.kind !== "matchOver") {
    if (state.phase.kind === "roundOver") {
      state = applyClassicCommand(state, { type: "NEXT_ROUND" }).state;
      continue;
    }
    const view = classicBotView(classicPlayerSnapshot(state, state.phase.turn));
    const turn = view === undefined ? undefined : botTurn(state, view, levels[view.seat], rng, choose);
    illegal += turn?.illegal ?? 0;
    state = turn?.state;
  }
  return { standings: state?.phase.kind === "matchOver" ? state.phase.standings : [], illegal };
}

/** Viens bota gājiens caur kodolu; atteiktu gājienu aizstāj pulkstenis (R13). */
function botTurn(
  state: ClassicState,
  view: ClassicBotView,
  level: BotLevel,
  rng: MultiplayerRng,
  choose: BotChooser
): { readonly state: ClassicState; readonly illegal: number } {
  const seat = view.seat;
  const played = applyClassicCommand(state, { type: "PLAY", seat, turnId: state.turnId, ...choose(view, level, rng) });
  if (played.errors.length === 0) {
    return { state: played.state, illegal: 0 };
  }
  return { state: applyClassicCommand(state, { type: "TIMEOUT", seat, turnId: state.turnId }).state, illegal: 1 };
}
