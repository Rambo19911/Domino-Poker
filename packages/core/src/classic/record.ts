import { ARMS } from "./fives/rules";
import type { FivesPlay } from "./fives/types";
import { applyCommand, startMatch, type MatchState } from "./game";
import type { Seat } from "./types";

/** Why a record does not prove a finished match. */
export type RecordRefusal = "malformed" | "setup" | "illegal_play" | "not_finished" | "plays_after_end";

export type RecordReading =
  | {
      readonly ok: true;
      /** Of the human, 1 to 4. */
      readonly place: number;
      /** Of the human. */
      readonly points: number;
      /** How many tiles the bots laid, for the least time a match can take. */
      readonly botPlays: number;
    }
  | { readonly ok: false; readonly why: RecordRefusal };

/** In a match against bots the human always sits here. */
const HUMAN: Seat = 0;

/** The longest of 400 matches to 300 points had 716 plays; the limit only keeps an endless text out. */
const RECORD_TEXT = /^(?:[0-6]{2}[LRUD]){1,1000}$/;

/** An end as the record writes it. Up and down are arms of All Fives alone. */
const SIGNS = { left: "L", right: "R", up: "U", down: "D" } as const;

/** A play as three signs: the tile's two numbers and the end it was laid at, `15R`. */
export function playText({ tile, end }: FivesPlay): string {
  return `${tile.side1}${tile.side2}${SIGNS[end]}`;
}

/** The play that begins at this sign of a well formed record. */
function playAt(text: string, at: number) {
  const tile = { side1: Number(text[at]), side2: Number(text[at + 1]) };
  return { tile, end: ARMS.find((arm) => SIGNS[arm] === text[at + 2]) };
}

/** The record names no rounds: the next one begins when a play follows the end of one. */
function betweenRounds(state: MatchState): MatchState {
  return state.phase.kind === "roundOver" ? applyCommand(state, { type: "NEXT_ROUND" }).state : state;
}

/**
 * Reads a whole match against bots back from its setup and the plays of all four seats, one after
 * another as `playText` writes them, without the 6-6 the core lays itself in Classic. The setup says
 * which of the two games it is. Whose turn it is comes from the engine, never from the text, so a
 * wrong place can not be claimed.
 */
export function readRecord(setup: unknown, text: string): RecordReading {
  if (!RECORD_TEXT.test(text)) {
    return { ok: false, why: "malformed" };
  }
  const started = startMatch(setup);
  if (!started.ok) {
    return { ok: false, why: "setup" };
  }
  let state = started.state;
  let botPlays = 0;
  for (let at = 0; at < text.length; at += 3) {
    state = betweenRounds(state);
    if (state.phase.kind !== "playing") {
      return { ok: false, why: "plays_after_end" };
    }
    const seat = state.phase.turn;
    const result = applyCommand(state, { type: "PLAY", seat, turnId: state.turnId, ...playAt(text, at) });
    if (result.errors.length > 0) {
      return { ok: false, why: "illegal_play" };
    }
    botPlays += seat === HUMAN ? 0 : 1;
    state = result.state;
  }
  return state.phase.kind === "matchOver"
    ? { ok: true, place: state.phase.standings.indexOf(HUMAN) + 1, points: state.totals[HUMAN], botPlays }
    : { ok: false, why: "not_finished" };
}
