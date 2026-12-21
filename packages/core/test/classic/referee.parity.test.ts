import { describe, expect, it } from "vitest";

import { createSeededRng, type MultiplayerRng } from "../../src/multiplayer/determinism";
import {
  CLASSIC_CONFIG,
  applyClassicCommand,
  handPips,
  legalPlays,
  lineEnds,
  startClassicMatch,
  type ClassicEvent,
  type ClassicState,
  type Hands,
  type RoundResult,
  type Tile
} from "../../src/classic";
import {
  refDeal,
  refLegalMoves,
  refNewMatch,
  refPass,
  refPlay,
  refView,
  type RefMove,
  type RefState,
  type RefTile
} from "./referee";

/**
 * 3. slānis: `referee parity` (04. daļa §3). Dzinējs un neatkarīgais tiesnesis spēlē tās pašas
 * spēles; pēc katra soļa salīdzina kārtu, vaļējos galus, roku izmērus, atļauto gājienu kopu,
 * raunda iznākumu, kopsummas un vietas. Pirmā atšķirība aptur testu ar sēklu un soli.
 *
 * Adapteris tikai tulko formu (kauliņš → [a, b], notikums → refPlay / refPass); noteikumus tas
 * nezina. Izdale tiesnesim ir ievade: to nolasa no dzinēja stāvokļa raunda sākumā.
 *
 * Spēļu skaits: `CLASSIC_PARITY_GAMES` (noklusējums 300 parastajā komplektā). Pieņemšanai
 * palaiž ar 100000.
 */

// The core is browser-safe and has no Node types; the test runs under Node, where `process` exists.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };
const GAMES = Number(process.env.CLASSIC_PARITY_GAMES ?? 300);
const TARGETS = [50, 100, 150, 200, 250, 300] as const;

const toRef = (tile: Tile): RefTile => [tile.side1, tile.side2];
const key = (tile: RefTile, end: string): string => `${Math.min(...tile)}-${Math.max(...tile)}@${end}`;
const moveSet = (moves: readonly RefMove[]): string[] => moves.map((m) => key(m.tile, m.end)).sort();

const REASON: Record<RoundResult["kind"], "out" | "blocked" | "tie"> = {
  out: "out",
  blocked: "blocked",
  blockedTie: "tie"
};

/** Raunda sākuma rokas: 1. raundā kodols jau nolika 6-6 sācēja vārdā (R3), to atdod atpakaļ. */
function dealtHands(state: ClassicState): RefTile[][] {
  if (state.phase.kind !== "playing") throw new Error("not at a round start");
  const { hands, lead, line } = state.phase;
  const dealt = hands.map((hand) => hand.map(toRef));
  if (line.tiles.length === 1) dealt[lead]?.push([6, 6]);
  return dealt;
}

/** Notikumus pārnes uz tiesnesi tajā pašā secībā. */
function replayEvents(ref: RefState, events: readonly ClassicEvent[]): RefState {
  let next = ref;
  for (const event of events) {
    if (event.type === "PLAYED") next = refPlay(next, { tile: toRef(event.tile), end: event.end });
    if (event.type === "PASSED") next = refPass(next);
  }
  return next;
}

function compare(state: ClassicState, ref: RefState, where: string): void {
  const view = refView(ref);
  expect(view.totals, `${where}: totals`).toEqual([...state.totals]);
  expect(view.round, `${where}: round`).toBe(state.round);
  const phase = state.phase;
  if (phase.kind === "playing") {
    expect(view.phase, `${where}: phase`).toBe("playing");
    expect(view.turn, `${where}: turn`).toBe(phase.turn);
    expect(view.passesInRow, `${where}: passesInRow`).toBe(phase.passesInRow);
    expect(view.handSizes, `${where}: hand sizes`).toEqual(phase.hands.map((h) => h.length));
    expect(view.lineLength, `${where}: line length`).toBe(phase.line.tiles.length);
    const ends = lineEnds(phase.line);
    expect(view.ends, `${where}: ends`).toEqual(ends === null ? null : [ends.left, ends.right]);
    const engineMoves = legalPlays(phase.hands[phase.turn], phase.line).map((p) => ({ tile: toRef(p.tile), end: p.end }));
    expect(moveSet(refLegalMoves(ref)), `${where}: legal moves`).toEqual(moveSet(engineMoves));
    return;
  }
  const result = phase.result;
  expect(view.lastRound, `${where}: round result`).toEqual({
    reason: REASON[result.kind],
    winner: result.kind === "blockedTie" ? null : result.winner,
    gain: result.kind === "blockedTie" ? 0 : result.gain,
    handPips: (result.hands as Hands).map(handPips)
  });
  if (phase.kind === "roundOver") {
    expect(view.phase, `${where}: phase`).toBe("roundOver");
    expect(view.nextLead, `${where}: next lead`).toBe(phase.nextLead);
  } else {
    expect(view.phase, `${where}: phase`).toBe("matchOver");
    expect(view.standings, `${where}: standings`).toEqual([...phase.standings]);
  }
}

/** Viena spēle līdz beigām; nejauši atļauti gājieni, dažreiz pulkstenis (R13). */
function playOne(game: number, rng: MultiplayerRng): void {
  const seed = `parity-${game}`;
  const target = TARGETS[game % TARGETS.length] ?? CLASSIC_CONFIG.target.default;
  const started = startClassicMatch({ seed, target });
  if (!started.ok) throw new Error(`${seed}: start refused`);
  let state = started.state;
  let ref = refDeal(refNewMatch(target), dealtHands(state));
  ref = replayEvents(ref, started.events.filter((e) => e.type !== "ROUND_STARTED"));
  let step = 0;
  for (;;) {
    const where = `seed ${seed} target ${target} step ${step}`;
    compare(state, ref, where);
    const phase = state.phase;
    if (phase.kind === "matchOver") return;
    if (phase.kind === "roundOver") {
      const next = applyClassicCommand(state, { type: "NEXT_ROUND" });
      expect(next.errors, where).toEqual([]);
      state = next.state;
      ref = replayEvents(refDeal(ref, dealtHands(state)), next.events);
    } else {
      const plays = legalPlays(phase.hands[phase.turn], phase.line);
      const pick = plays[Math.floor(rng() * plays.length)];
      if (pick === undefined) throw new Error(`${where}: engine left a seat with no legal play`);
      const command =
        rng() < 0.1
          ? { type: "TIMEOUT", seat: phase.turn, turnId: state.turnId }
          : { type: "PLAY", seat: phase.turn, turnId: state.turnId, tile: pick.tile, end: pick.end };
      const next = applyClassicCommand(state, command);
      expect(next.errors, where).toEqual([]);
      state = next.state;
      ref = replayEvents(ref, next.events);
    }
    step += 1;
    if (step > 2000) throw new Error(`${where}: the match does not end`);
  }
}

describe("referee parity", () => {
  it(`engine and independent referee agree on every step of ${GAMES} seeded games`, () => {
    const rng = createSeededRng("classic-referee-parity");
    for (let game = 0; game < GAMES; game += 1) playOne(game, rng);
  }, Math.max(60_000, GAMES * 60));
});
