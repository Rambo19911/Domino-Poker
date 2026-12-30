import type { GameState } from "@domino-poker/core";
import { fives } from "@domino-poker/core/classic";

import type { TableScene } from "../classic/scene";
import { isFives, type FivesScene } from "../fives/scene";
import { isBeforeStart, type MpGameTableView } from "../mp/gameTableView";

/** What the sounds of a table follow: one moment of it, as the screen shows it. */
export interface TableMoment {
  /** 0 before any tiles are dealt. */
  readonly round: number;
  /** The tiles the players have put down this round. */
  readonly tiles: number;
  /** The tricks taken this round; Classic Domino has none. */
  readonly tricks: number;
  /** A round's points are on the screen, or the match's winner is. The last round's points are not told apart: its winner is the match's. */
  readonly over: "round" | "match" | null;
  /** The seconds before a start; `null` while none are counted. */
  readonly countdown: number | null;
  /** Nothing has happened in the match yet: one who sees this moment first sees the match from its start. */
  readonly fromStart: boolean;
  /** A window that counts to the start lies over the middle of the table. Only a room of Domino Poker has it. */
  readonly isCovered?: boolean;
  /** The table tells that nobody could go on, and the round is over with it. Only Classic Domino and All Fives have it. */
  readonly blocked?: boolean;
  /** What the newest tile has scored by the open ends, 0 for nothing. Only All Fives has it. */
  readonly points?: number;
}

/** The end that sounds: the match's in place of its last round's, never both. */
function overOf({ round, match, last }: { readonly round: boolean; readonly match: boolean; readonly last: boolean }): TableMoment["over"] {
  if (match) return "match";
  return round && !last ? "round" : null;
}

/** Domino Poker against the computer. `shown`: the windows with a round's points and with the winner. It is always seen from its start: a page loaded again deals anew. */
export function spMoment(game: GameState, shown: { readonly summary: boolean; readonly winner: boolean }): TableMoment {
  return {
    round: game.currentRound,
    tiles: tilesDown(game.completedTricks.length, game.currentTrick.length),
    tricks: game.completedTricks.length,
    over: overOf({ round: shown.summary && game.phase === "roundEnd", match: shown.winner && game.phase === "gameEnd", last: game.currentRound >= game.totalRounds }),
    countdown: null,
    fromStart: true
  };
}

/** A multiplayer room's table, or a Weekly Cup's. */
export function roomMoment(table: MpGameTableView): TableMoment {
  const tiles = tilesDown(table.completedTrickCount, table.trick.length);
  // A cup's table is on the screen before its tiles are dealt.
  const round = tiles > 0 || table.seats.some((seat) => seat.handCount > 0) ? table.currentRound : 0;
  const fromStart = round === 1 && isBeforeStart(table);
  return {
    round,
    tiles,
    tricks: table.completedTrickCount,
    over: overOf({ round: table.phase === "roundEnd", match: table.phase === "gameEnd", last: table.currentRound >= table.totalRounds }),
    countdown: null,
    fromStart,
    isCovered: fromStart
  };
}

/** A table of Classic Domino or All Fives; no scene: its match has not started. `result`: the match's places are on the screen. */
export function classicMoment(scene: TableScene | FivesScene | null, { result, countdown, fromStart }: { readonly result: boolean } & Pick<TableMoment, "countdown" | "fromStart">): TableMoment {
  if (scene === null) return { round: 0, tiles: 0, tricks: 0, over: null, countdown, fromStart };
  return {
    round: scene.round,
    tiles: tilesPlayed(scene),
    tricks: 0,
    over: overOf({ round: scene.verdict !== null, match: result, last: scene.lastRound }),
    countdown,
    fromStart,
    blocked: scene.verdict?.kind === "blocked" || scene.verdict?.kind === "blockedTie",
    ...(isFives(scene) ? { points: fives.playPoints(fives.sumOf(scene.view.laid)) } : {})
  };
}

function tilesPlayed(scene: TableScene | FivesScene): number {
  if (isFives(scene)) return scene.view.laid.length;
  // The 6-6 that opens Classic's round 1 comes down with the deal, by nobody's move.
  const opening = scene.round === 1 ? 1 : 0;
  return Math.max(0, scene.view.line.length - opening);
}

function tilesDown(tricks: number, inTrick: number): number {
  return tricks * 4 + inTrick;
}
