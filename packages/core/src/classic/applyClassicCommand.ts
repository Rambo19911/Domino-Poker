import { tileEquals } from "../dominoTile";
import { shuffleMultiplayerDominoSet } from "../multiplayer/determinism";
import { chargeHands, clearLightning, createLightning, strike } from "../reveal";
import { normalMove } from "./bot/normal";
import { classicBotView } from "./bot/view";
import { CLASSIC_CONFIG } from "./config";
import { isTile, parseClassicCommand, parseClassicSetup } from "./parse";
import { NO_PASSES, handPips, legalPlays, placeTile, rememberPass, roundGain } from "./rules";
import { SEATS, nextSeat } from "./seats";
import { classicPlayerSnapshot } from "./snapshots";
import { classicStandings } from "./standings";
import type {
  ClassicCommand,
  ClassicError,
  ClassicErrorCode,
  ClassicEvent,
  ClassicResult,
  ClassicStartResult,
  ClassicState,
  Hand,
  Hands,
  Play,
  PlaySource,
  PlayingPhase,
  RoundResult,
  Seat,
  Totals
} from "./types";

/**
 * Classic Domino kodols: `(state, command) → { state, events, errors }`. Tīrs un
 * deterministisks no sēklas; to pašu darbina serveris (istabas) un pārlūks (SP).
 * Izlaišanu (R7) un pirmā raunda 6-6 (R3) izdara pats kodols, tāpēc `PASS` komandas nav.
 */

/** Nākamais `passesInRow`; `null` = ceturtā izlaišana pēc kārtas, raunds aizsprostots (R8b). */
const NEXT_PASSES = [1, 2, 3, null] as const;

/** Stāvoklis kopā ar notikumiem, kas līdz tam noveda. */
interface Step {
  readonly state: ClassicState;
  readonly events: readonly ClassicEvent[];
}

/** Spēles daļa, kas pāriet no raunda uz raundu. */
type Scores = Pick<ClassicState, "seed" | "target" | "totals" | "turnId" | "gains" | "lightning">;

export function startClassicMatch(setup: unknown): ClassicStartResult {
  const parsed = parseClassicSetup(setup);
  if (parsed === undefined) {
    return {
      ok: false,
      errors: [error("invalid_setup", "A match needs a non-empty seed and a target from 50 to 300 in steps of 50; Lightning, if given, a non-empty seed and different seats from 0 to 3.")]
    };
  }
  const { lightning: owners, ...rules } = parsed;
  // How many rounds there will be nobody knows, so every charge comes in the first.
  const lightning = createLightning(owners, 1);
  const scores: Scores = { ...rules, totals: [0, 0, 0, 0], turnId: 0, gains: [], ...(lightning ? { lightning } : {}) };
  const opening = beginRound(scores, 1, holderOfOpening);
  const { state, events } = playOpening(opening);
  // Charged only now, so the 6-6 the core lays itself is never the charged tile.
  return { ok: true, state: chargeRound(state), events };
}

export function applyClassicCommand(state: ClassicState, input: unknown): ClassicResult {
  const command = parseClassicCommand(input);
  if (command === undefined) {
    return reject(state, "invalid_command", "The command is not a valid PLAY, TIMEOUT or NEXT_ROUND.");
  }
  if (command.type === "NEXT_ROUND") {
    return applyNextRound(state);
  }
  if (state.phase.kind !== "playing") {
    return reject(state, "wrong_phase", "Nobody can play now: the round is over.");
  }
  const turnError = checkTurn(state, state.phase, command);
  if (turnError !== undefined) {
    return turnError;
  }
  return command.type === "PLAY" ? applyPlay(state, state.phase, command) : applyTimeout(state, state.phase);
}

/** `roundOver` → jauns raunds ar `nextLead` (R4). Spēles laikā un pēc spēles beigām atsaka. */
function applyNextRound(state: ClassicState): ClassicResult {
  if (state.phase.kind !== "roundOver") {
    return reject(state, "wrong_phase", "NEXT_ROUND is only allowed between rounds.");
  }
  const lead = state.phase.nextLead;
  const next = beginRound(state, state.round + 1, () => lead);
  return accept({ ...next, state: chargeRound(next.state) });
}

/** Lightning charges a tile of the hands as they are now. */
function chargeRound(state: ClassicState): ClassicState {
  const { lightning, phase, round } = state;
  return lightning === undefined || phase.kind !== "playing"
    ? state
    : { ...state, lightning: chargeHands(lightning, round, phase.hands) };
}

/** Gājienu drīkst tikai tas, kura kārta (R5), un tikai šim gājienam (`turnId`). */
function checkTurn(
  state: ClassicState,
  phase: PlayingPhase,
  command: { readonly seat: Seat; readonly turnId: number }
): ClassicResult | undefined {
  if (command.seat !== phase.turn) {
    return reject(state, "not_your_turn", `It is seat ${phase.turn}'s turn.`);
  }
  if (command.turnId !== state.turnId) {
    return reject(state, "stale_turn", `This command is for turn ${command.turnId}; the current turn is ${state.turnId}.`);
  }
  return undefined;
}

function applyPlay(state: ClassicState, phase: PlayingPhase, command: Extract<ClassicCommand, { type: "PLAY" }>): ClassicResult {
  const hand = phase.hands[phase.turn];
  if (!hand.some((t) => tileEquals(t, command.tile))) {
    return reject(state, "tile_not_in_hand", "That tile is not in your hand.");
  }
  // Uz tukšas virknes gals netiek ņemts vērā (02. daļa): `legalPlays` tur dod tikai `left`.
  const end = phase.line.tiles.length === 0 ? "left" : command.end;
  const legal = legalPlays(hand, phase.line).find((p) => p.end === end && tileEquals(p.tile, command.tile));
  if (legal === undefined) {
    return reject(state, "illegal_play", `That tile does not match the ${command.end} end.`);
  }
  return accept(commitPlay(state, phase, legal, "player", []));
}

/**
 * R13: pulkstenis beidzās, kodols liek spēlētāja vietā ar `normal` botu (03. daļa). Bots redz
 * tikai to, ko šī vieta, un nemet kauliņu, tāpēc kodols paliek deterministisks.
 */
function applyTimeout(state: ClassicState, phase: PlayingPhase): ClassicResult {
  const view = classicBotView(classicPlayerSnapshot(state, phase.turn));
  if (view === undefined) {
    return reject(state, "no_legal_play", "The seat to move has no legal play.");
  }
  return accept(commitPlay(state, phase, normalMove(view), "timeout", []));
}

/** Jauna izdale no `seed:round` (R1, R2): katram 7 kauliņi pēc kārtas. */
function dealHands(seed: string, round: number): Hands {
  const deck = shuffleMultiplayerDominoSet(`${seed}:${round}`).filter(isTile);
  const size = CLASSIC_CONFIG.handSize;
  const hand = (seat: Seat): Hand => deck.slice(seat * size, (seat + 1) * size);
  return [hand(0), hand(1), hand(2), hand(3)];
}

/** R3: kam rokā 6-6. Visi 28 kauliņi ir izdalīti, tāpēc tieši vienam. */
function holderOfOpening(hands: Hands): Seat {
  return SEATS.reduce((found, seat) => (hands[seat].some((t) => tileEquals(t, CLASSIC_CONFIG.openingTile)) ? seat : found));
}

/** Raunda sākums: stāvoklis, tā `playing` fāze un notikums `ROUND_STARTED`. */
interface RoundStart extends Step {
  readonly phase: PlayingPhase;
}

function beginRound(scores: Scores, round: number, chooseLead: (hands: Hands) => Seat): RoundStart {
  const hands = dealHands(scores.seed, round);
  const lead = chooseLead(hands);
  const phase: PlayingPhase = {
    kind: "playing",
    hands,
    line: { tiles: [], first: 0 },
    turn: lead,
    passesInRow: 0,
    lead,
    passedOn: NO_PASSES
  };
  return {
    state: { ...scores, round, turnId: scores.turnId + 1, phase },
    phase,
    events: [{ type: "ROUND_STARTED", round, lead }]
  };
}

/** R3: pirmajā raundā kodols pats noliek 6-6 sācēja vārdā. */
function playOpening(start: RoundStart): Step {
  const play: Play = { tile: { ...CLASSIC_CONFIG.openingTile }, end: "left" };
  return commitPlay(start.state, start.phase, play, "opening", start.events);
}

function commitPlay(
  state: ClassicState,
  phase: PlayingPhase,
  play: Play,
  source: PlaySource,
  earlier: readonly ClassicEvent[]
): Step {
  const seat = phase.turn;
  const hand = phase.hands[seat].filter((t) => !tileEquals(t, play.tile));
  const hands: [Hand, Hand, Hand, Hand] = [...phase.hands];
  hands[seat] = hand;
  const struck = state.lightning && strike(state.lightning, { round: state.round, seat, tile: play.tile }, hands);
  const played = struck ? { ...state, lightning: struck.lightning } : state;
  const events: readonly ClassicEvent[] = [
    ...earlier,
    { type: "PLAYED", seat, tile: play.tile, end: play.end, source },
    ...(struck?.hit ? [struck.hit] : [])
  ];
  const next: PlayingPhase = { ...phase, hands, line: placeTile(phase.line, play, seat), passesInRow: 0 };
  if (hand.length === 0) {
    return finishRound(played, next, { kind: "out", winner: seat, gain: roundGain(hands, seat), hands, line: next.line }, events);
  }
  return advance(played, next, events);
}

/** Kārta pāriet nākamajam (R5); ja viņam nav ko likt, kodols izlaiž viņa vietā (R7). */
function advance(state: ClassicState, phase: PlayingPhase, events: readonly ClassicEvent[]): Step {
  const turn = nextSeat(phase.turn);
  const next: PlayingPhase = { ...phase, turn };
  const moved: ClassicState = { ...state, turnId: state.turnId + 1, phase: next };
  return legalPlays(next.hands[turn], next.line).length > 0 ? { state: moved, events } : pass(moved, next, events);
}

function pass(state: ClassicState, phase: PlayingPhase, earlier: readonly ClassicEvent[]): Step {
  const passes = NEXT_PASSES[phase.passesInRow];
  const events: readonly ClassicEvent[] = [...earlier, { type: "PASSED", seat: phase.turn }];
  if (passes === null) {
    return finishRound(state, phase, blockedResult(phase), events);
  }
  const passedOn = rememberPass(phase.passedOn, phase.turn, phase.line);
  return advance(state, { ...phase, passesInRow: passes, passedOn }, events);
}

/**
 * Raunda beigas: punkti uzvarētājam (R10), ieguvums žurnālā (R12). Ja kāda kopsumma sasniedz
 * mērķi, spēle beidzas uzreiz (R11); citādi nākamo raundu sāks `nextLead` (R4).
 */
function finishRound(
  state: ClassicState,
  phase: PlayingPhase,
  result: RoundResult,
  earlier: readonly ClassicEvent[]
): Step {
  const totals = addGain(state.totals, result);
  const gains = [...state.gains, gainOf(state.round, result)];
  const over = state.lightning ? { ...state, lightning: clearLightning(state.lightning) } : state;
  const events: readonly ClassicEvent[] = [...earlier, { type: "ROUND_ENDED", round: state.round, result, totals }];
  if (totals.some((total) => total >= state.target)) {
    const standings = classicStandings(totals, gains, phase.lead);
    return {
      state: { ...over, totals, gains, phase: { kind: "matchOver", result, standings } },
      events: [...events, { type: "MATCH_ENDED", standings, totals }]
    };
  }
  return {
    state: { ...over, totals, gains, phase: { kind: "roundOver", result, nextLead: nextLeadAfter(phase.lead, result) } },
    events
  };
}

/** R9: aizsprostotā raundā uzvar vienīgā mazākā roka; ja mazākā ir vairākiem, neizšķirts. */
function blockedResult(phase: PlayingPhase): RoundResult {
  const { hands, line } = phase;
  const winner = SEATS.find((seat) =>
    SEATS.every((other) => other === seat || handPips(hands[other]) > handPips(hands[seat]))
  );
  return winner === undefined
    ? { kind: "blockedTie", hands, line }
    : { kind: "blocked", winner, gain: roundGain(hands, winner), hands, line };
}

function addGain(totals: Totals, result: RoundResult): Totals {
  if (result.kind === "blockedTie") {
    return totals;
  }
  const next: [number, number, number, number] = [...totals];
  next[result.winner] += result.gain;
  return next;
}

function gainOf(round: number, result: RoundResult): ClassicState["gains"][number] {
  return result.kind === "blockedTie"
    ? { round, kind: result.kind, seat: null, gain: 0 }
    : { round, kind: result.kind, seat: result.winner, gain: result.gain };
}

/** R4: sāk uzvarētājs; pēc neizšķirta nākamais pēc iepriekšējā sācēja. */
function nextLeadAfter(lead: Seat, result: RoundResult): Seat {
  return result.kind === "blockedTie" ? nextSeat(lead) : result.winner;
}

function accept(step: Step): ClassicResult {
  return { state: step.state, events: step.events, errors: [] };
}

function error(code: ClassicErrorCode, message: string): ClassicError {
  return { code, message };
}

function reject(state: ClassicState, code: ClassicErrorCode, message: string): ClassicResult {
  return { state, events: [], errors: [error(code, message)] };
}
