import { tileEquals } from "../../dominoTile";
import { createDealRng } from "../../multiplayer/determinism";
import { chargeHands, clearLightning, createLightning, strike } from "../../reveal";
import { dealHands } from "../deal";
import { parseClassicSetup } from "../parse";
import { NO_PASSES } from "../rules";
import { SEATS, nextSeat } from "../seats";
import type { ClassicErrorCode, Seat, Totals } from "../types";
import { fivesBotView, normalMove } from "./bot";
import { parseFivesCommand } from "./parse";
import { handPoints, lay, legalPlays, lowestHands, playPoints, rememberPass, sumOf, withSeat } from "./rules";
import { fivesPlayerSnapshot } from "./snapshot";
import { fivesStandings } from "./standings";
import type {
  FivesCommand,
  FivesEvent,
  FivesGain,
  FivesPlay,
  FivesPlaySource,
  FivesPlayingPhase,
  FivesResult,
  FivesRoundResult,
  FivesStartResult,
  FivesState,
  FivesStep
} from "./types";

/**
 * All Fives as `(state, command) -> { state, events, errors }`: pure, and the same match from the
 * same seed. Passing is done by the core, so there is no command for it.
 */

export function startFivesMatch(input: unknown): FivesStartResult {
  // The target has Classic's range, so the setup is Classic's too.
  const setup = parseClassicSetup(input);
  if (setup === undefined) {
    const message =
      "A match needs a non-empty seed and a target from 50 to 300 in steps of 50; Lightning, if given, a non-empty seed and different seats from 0 to 3.";
    return { ok: false, errors: [{ code: "invalid_setup", message }] };
  }
  // How many rounds there will be nobody knows, so every charge comes in the first.
  const lightning = createLightning(setup.lightning, 1);
  const nothing: Totals = [0, 0, 0, 0];
  const match: Match = {
    rules: "fives",
    seed: setup.seed,
    target: setup.target,
    totals: nothing,
    scoredAt: nothing,
    turnId: 0,
    gains: [],
    ...(lightning ? { lightning } : {})
  };
  return { ok: true, ...beginRound(match, 1, firstLead(setup.seed)) };
}

export function applyFivesCommand(state: FivesState, input: unknown): FivesResult {
  const command = parseFivesCommand(input);
  if (command === undefined) {
    return reject(state, "invalid_command", "The command is not a valid PLAY, TIMEOUT or NEXT_ROUND.");
  }
  if (command.type === "NEXT_ROUND") {
    return applyNextRound(state);
  }
  const { phase, turnId } = state;
  if (phase.kind !== "playing") {
    return reject(state, "wrong_phase", "Nobody can play now: the round is over.");
  }
  if (command.seat !== phase.turn) {
    return reject(state, "not_your_turn", `It is seat ${phase.turn}'s turn.`);
  }
  if (command.turnId !== turnId) {
    return reject(state, "stale_turn", `This command is for turn ${command.turnId}; the current turn is ${turnId}.`);
  }
  return command.type === "PLAY" ? applyPlay(state, phase, command) : applyTimeout(state, phase);
}

function applyNextRound(state: FivesState): FivesResult {
  return state.phase.kind === "roundOver"
    ? accept(beginRound(state, state.round + 1, state.phase.nextLead))
    : reject(state, "wrong_phase", "NEXT_ROUND is only allowed between rounds.");
}

function applyPlay(state: FivesState, phase: FivesPlayingPhase, command: Extract<FivesCommand, { type: "PLAY" }>): FivesResult {
  const held = phase.hands[phase.turn].find((tile) => tileEquals(tile, command.tile));
  if (held === undefined) {
    return reject(state, "tile_not_in_hand", "That tile is not in your hand.");
  }
  // The first tile has one way to lie, whatever end the command names.
  const end = phase.laid.length === 0 ? "left" : command.end;
  const play = legalPlays([held], phase.laid).find((one) => one.end === end);
  return play === undefined
    ? reject(state, "illegal_play", `That tile does not match the ${end} end.`)
    : accept(commitPlay(state, phase, play, "player"));
}

/** The seat's time is up: `normal` plays for it, and sees no more than the seat does. */
function applyTimeout(state: FivesState, phase: FivesPlayingPhase): FivesResult {
  const view = fivesBotView(fivesPlayerSnapshot(state, phase.turn));
  return view === undefined
    ? reject(state, "no_legal_play", "The seat to move has no legal play.")
    : accept(commitPlay(state, phase, normalMove(view), "timeout"));
}

/** What a match carries from round to round. */
type Match = Omit<FivesState, "round" | "phase">;

/** Drawn from the seed, by a stream of its own: the deals use the round's number. */
function firstLead(seed: string): Seat {
  const drawn = createDealRng(`${seed}:lead`)() * SEATS.length;
  return SEATS.reduce((lead, seat) => (drawn >= seat ? seat : lead));
}

function beginRound(match: Match, round: number, lead: Seat): FivesStep {
  const hands = dealHands(match.seed, round);
  return {
    state: {
      ...match,
      ...(match.lightning ? { lightning: chargeHands(match.lightning, round, hands) } : {}),
      round,
      turnId: match.turnId + 1,
      phase: { kind: "playing", hands, laid: [], turn: lead, passesInRow: 0, lead, passedOn: NO_PASSES }
    },
    events: [{ type: "ROUND_STARTED", round, lead }]
  };
}

/** A legal play and all that follows from it without a decision. */
function commitPlay(state: FivesState, phase: FivesPlayingPhase, play: FivesPlay, source: FivesPlaySource): FivesStep {
  const seat = phase.turn;
  const laid = lay(phase.laid, play, seat);
  const hand = phase.hands[seat].filter((tile) => !tileEquals(tile, play.tile));
  const hands = withSeat(phase.hands, seat, hand);
  const sum = sumOf(laid);
  const points = playPoints(sum);
  const struck = state.lightning && strike(state.lightning, { round: state.round, seat, tile: play.tile }, hands);
  const played = score(struck ? { ...state, lightning: struck.lightning } : state, seat, points);
  const events: readonly FivesEvent[] = [
    { type: "PLAYED", seat, ...play, source, sum, points },
    ...(struck?.hit ? [struck.hit] : [])
  ];
  // The target comes before going out: a match won by a play stops there, and the hands do not count.
  if (played.totals[seat] >= state.target) {
    return finishRound(played, phase.lead, { kind: "target", winner: seat, hands, laid }, events);
  }
  if (hand.length === 0) {
    return finishRound(played, phase.lead, { kind: "out", winner: seat, gain: handPoints(hands, seat), hands, laid }, events);
  }
  return passOn(played, { ...phase, hands, laid }, events);
}

/** The turn goes to the next seat that can play, the player's own at last. If nobody can, the round is blocked. */
function passOn(state: FivesState, phase: FivesPlayingPhase, events: readonly FivesEvent[]): FivesStep {
  const { turn: player, hands, laid } = phase;
  const second = nextSeat(player);
  const third = nextSeat(second);
  const order = [
    [second, 0],
    [third, 1],
    [nextSeat(third), 2],
    [player, 3]
  ] as const;
  const next = order.find(([seat]) => legalPlays(hands[seat], laid).length > 0);
  const passed = order.slice(0, next?.[1]).map(([seat]) => seat);
  const told: readonly FivesEvent[] = [...events, ...passed.map((seat) => ({ type: "PASSED", seat }) as const)];
  // A turn that was passed counts too.
  const turnId = state.turnId + passed.length;
  if (next === undefined) {
    return finishRound({ ...state, turnId }, phase.lead, blockedResult(phase), told);
  }
  const [turn, passesInRow] = next;
  const passedOn = passed.reduce((known, seat) => rememberPass(known, seat, laid), phase.passedOn);
  return { state: { ...state, turnId: turnId + 1, phase: { ...phase, turn, passesInRow, passedOn } }, events: told };
}

/** The one lowest hand wins a blocked round; if it is shared, nobody does. */
function blockedResult({ hands, laid }: FivesPlayingPhase): FivesRoundResult {
  const [winner, ...others] = lowestHands(hands);
  return winner === undefined || others.length > 0
    ? { kind: "blockedTie", hands, laid }
    : { kind: "blocked", winner, gain: handPoints(hands, winner), hands, laid };
}

/** Pays the winner for the hands, writes the round into the account, and ends the match if the target is reached. */
function finishRound(state: FivesState, lead: Seat, result: FivesRoundResult, earlier: readonly FivesEvent[]): FivesStep {
  const paid = "gain" in result ? score(state, result.winner, result.gain) : state;
  const { totals, scoredAt, round } = paid;
  const over = {
    ...paid,
    gains: [...paid.gains, gainOf(paid, result)],
    ...(paid.lightning ? { lightning: clearLightning(paid.lightning) } : {})
  };
  const events: readonly FivesEvent[] = [...earlier, { type: "ROUND_ENDED", round, result, totals }];
  if (totals.some((total) => total >= paid.target)) {
    const standings = fivesStandings(totals, scoredAt, lead);
    return {
      state: { ...over, phase: { kind: "matchOver", result, standings } },
      events: [...events, { type: "MATCH_ENDED", standings, totals }]
    };
  }
  // After a round nobody won the next seat leads.
  const nextLead = "winner" in result ? result.winner : nextSeat(lead);
  return { state: { ...over, phase: { kind: "roundOver", result, nextLead } }, events };
}

/** The round in the account. What each seat got in it is what the rounds before do not explain. */
function gainOf({ round, totals, gains }: FivesState, result: FivesRoundResult): FivesGain {
  const got = (seat: Seat): number => gains.reduce((left, one) => left - one.points[seat], totals[seat]);
  const points: Totals = [got(0), got(1), got(2), got(3)];
  switch (result.kind) {
    case "blockedTie":
      return { round, points, kind: result.kind, seat: null, gain: 0 };
    case "target":
      return { round, points, kind: result.kind, seat: result.winner, gain: 0 };
    default:
      return { round, points, kind: result.kind, seat: result.winner, gain: result.gain };
  }
}

function score(state: FivesState, seat: Seat, points: number): FivesState {
  return points === 0
    ? state
    : {
        ...state,
        totals: withSeat(state.totals, seat, state.totals[seat] + points),
        scoredAt: withSeat(state.scoredAt, seat, state.turnId)
      };
}

function accept(step: FivesStep): FivesResult {
  return { ...step, errors: [] };
}

function reject(state: FivesState, code: ClassicErrorCode, message: string): FivesResult {
  return { state, events: [], errors: [{ code, message }] };
}
