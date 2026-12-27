import { describe, expect, it } from "vitest";

import { getFullSet } from "../../src/dominoTile";
import { createSeededRng, type MultiplayerRng } from "../../src/multiplayer/determinism";
import {
  CLASSIC_CONFIG,
  applyClassicCommand,
  legalPlays,
  replayClassic,
  startClassicMatch,
  type ClassicEvent,
  type ClassicState,
  type Hands,
  type Line,
  type Seat,
  type Tile
} from "../../src/classic";

/**
 * 2. slānis: invarianti uz nejaušām spēlēm (04. daļa §2). 10 000 spēles ar nejaušiem
 * atļautiem gājieniem, nejaušiem pulksteņa noilgumiem un nejaušām nederīgām komandām.
 * Pēc KATRA soļa pārbauda visus invariantus ar šī faila pašu, no dzinēja neatkarīgu
 * aritmētiku (der / acis / secība). Neizdevušās spēles sēklu izdrukā kļūdas tekstā,
 * lai gadījumu var atkārtot: `runGame(<index>)`.
 */

const GAMES = 10_000;
const MAX_COMMANDS = 5_000;
const MAX_ROUNDS = 100;
const TARGETS = [50, 100, 150, 200, 250, 300];
const FULL_SET = getFullSet().map(key).sort().join(" ");

function key(t: { readonly side1: number; readonly side2: number }): string {
  return t.side1 <= t.side2 ? `${t.side1}-${t.side2}` : `${t.side2}-${t.side1}`;
}

function pips(hand: readonly Tile[]): number {
  return hand.reduce((sum, t) => sum + t.side1 + t.side2, 0);
}

/** Vai kauliņš der kādā galā; tukšā virknē der katrs. Neatkarīgi no `legalPlays`. */
function fitsAnEnd(t: Tile, l: Line): boolean {
  const first = l.tiles[0];
  const last = l.tiles[l.tiles.length - 1];
  if (first === undefined || last === undefined) return true;
  return [first.left, last.right].some((n) => t.side1 === n || t.side2 === n);
}

function next(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

function fail(message: string): never {
  throw new Error(message);
}

/** Galds pēc soļa: rokas un virkne, vienalga, vai raunds iet vai beidzās. */
function table(state: ClassicState): { hands: Hands; line: Line } {
  return state.phase.kind === "playing" ? state.phase : state.phase.result;
}

interface Tracker {
  /** Kam jābūt nākamajam gājienam vai izlaišanai (R5); `null` starp raundiem. */
  expected: Seat | null;
  rounds: number;
  /** Izlaišanas pēc kārtas kopš pēdējā gājiena (R8b). */
  passes: number;
  /** Raunda pirmais noliktais kauliņš; `null`, kamēr virkne tukša. */
  opened: string | null;
  /** Who played which tile in this round, as the events tell it. */
  readonly players: Map<string, Seat>;
}

interface Stats {
  out: number;
  blocked: number;
  ties: number;
  passes: number;
  timeouts: number;
  refused: number;
  rounds: number;
  maxRounds: number;
}

function checkStep(before: ClassicState | null, after: ClassicState, events: readonly ClassicEvent[], tracker: Tracker, stats: Stats): void {
  const { hands, line } = table(after);

  // Visi 28 kauliņi ir tieši vienā vietā: kādā rokā vai virknē.
  const everywhere = [...hands.flat().map(key), ...line.tiles.map((p) => key({ side1: p.left, side2: p.right }))];
  if (everywhere.sort().join(" ") !== FULL_SET) fail(`tiles are not the full set exactly once: ${everywhere.join(" ")}`);
  if (hands.some((h) => h.length > CLASSIC_CONFIG.handSize)) fail("a hand holds more than 7 tiles");

  // Katri divi blakus kauliņi virknē saskaras ar vienādiem skaitļiem.
  line.tiles.forEach((p, i) => {
    const following = line.tiles[i + 1];
    if (following !== undefined && p.right !== following.left) fail(`line breaks at ${i}`);
  });

  if (before !== null && after.turnId < before.turnId) fail("turnId went backwards");

  for (const event of events) {
    switch (event.type) {
      case "ROUND_STARTED":
        tracker.expected = event.lead;
        tracker.passes = 0;
        tracker.opened = null;
        tracker.players.clear();
        tracker.rounds += 1;
        if (event.round !== after.round) fail("ROUND_STARTED round differs from state round");
        break;
      case "PLAYED":
      case "PASSED":
        // Kārta pāriet pulksteņrādītāja virzienā.
        if (event.seat !== tracker.expected) fail(`${event.type} by seat ${event.seat}, expected ${tracker.expected}`);
        tracker.expected = next(event.seat);
        tracker.passes = event.type === "PASSED" ? tracker.passes + 1 : 0;
        if (event.type === "PLAYED" && event.source === "timeout") stats.timeouts += 1;
        if (event.type === "PLAYED") {
          tracker.opened ??= key(event.tile);
          tracker.players.set(key(event.tile), event.seat);
        }
        if (event.type === "PASSED") {
          stats.passes += 1;
          // Pass notiek tikai tad, ja rokā nav neviena kauliņa, kas der kādā galā.
          // (Pēc izlaišanas tajā pašā solī vairs neviens neliek, tāpēc beigu galds ir tas pats.)
          if (hands[event.seat].some((t) => fitsAnEnd(t, line))) fail(`seat ${event.seat} passed holding a fitting tile`);
        }
        break;
      case "ROUND_ENDED":
        // Raunds beidzas tikai tad, kad kāds izgāja vai visi četri pēc kārtas izlaida (R8).
        if (event.result.kind === "out" && tracker.passes !== 0) fail("went out right after a pass");
        if (event.result.kind !== "out") {
          if (tracker.passes !== 4) fail(`round blocked after ${tracker.passes} passes in a row`);
          if (hands.some((h) => h.some((t) => fitsAnEnd(t, line)))) fail("round blocked while a tile still fits");
        }
        checkRoundEnd(before, after, event, stats);
        // Raunda ieguvums pasaka, kā raunds beidzās.
        if (after.gains.at(-1)?.round !== event.round || after.gains.at(-1)?.kind !== event.result.kind) fail("the round's gain does not say how the round ended");
        tracker.expected = null;
        break;
      case "MATCH_ENDED":
        checkStandings(after, event);
        break;
    }
  }

  // Virkne zina, kur ir raunda pirmais kauliņš (tukšā virknē 0).
  const opening = line.tiles[line.first];
  const marked = opening === undefined ? null : key({ side1: opening.left, side2: opening.right });
  if (marked !== tracker.opened || (line.tiles.length === 0 && line.first !== 0)) fail(`line.first ${line.first} is not the round's first tile ${tracker.opened}`);

  // Every tile of the line says who played it.
  for (const p of line.tiles) {
    const player = tracker.players.get(key({ side1: p.left, side2: p.right }));
    if (p.seat === undefined || p.seat !== player) fail(`tile ${p.left}-${p.right} says seat ${p.seat}, played by ${player}`);
  }

  // Spēle beidzas tieši tad, kad kāda kopsumma ≥ mērķis.
  if ((after.phase.kind === "matchOver") !== after.totals.some((t) => t >= after.target)) {
    fail(`phase ${after.phase.kind} with totals ${after.totals.join(",")} and target ${after.target}`);
  }

  if (after.phase.kind === "playing") {
    const { passedOn, hands: held, line: now } = after.phase;
    // Izlaišanas atmiņa (R7): kas izlaida uz skaitļa, to netur; un tikko izlaidušajam ir atzīmēti
    // abi vaļējie gali (pēc izlaišanas tajā pašā solī neviens neliek, tāpēc gali ir tie paši).
    held.forEach((hand, seat) => {
      if (hand.some((t) => passedOn[seat]![t.side1] || passedOn[seat]![t.side2])) fail(`seat ${seat} holds a number it passed on`);
    });
    for (const event of events) {
      if (event.type !== "PASSED") continue;
      const first = now.tiles[0]!;
      const last = now.tiles[now.tiles.length - 1]!;
      if (!passedOn[event.seat][first.left] || !passedOn[event.seat][last.right]) fail(`seat ${event.seat} passed but the ends are not remembered`);
    }
    if (after.phase.turn !== tracker.expected) fail(`turn is ${after.phase.turn}, expected ${tracker.expected}`);
    // Tam, kura kārta, vienmēr ir ko likt (citādi kodols būtu izlaidis).
    if (!after.phase.hands[after.phase.turn].some((t) => fitsAnEnd(t, after.phase.kind === "playing" ? after.phase.line : line))) {
      fail(`seat ${after.phase.turn} is to move with nothing that fits`);
    }
  }
}

function checkRoundEnd(
  before: ClassicState | null,
  after: ClassicState,
  event: Extract<ClassicEvent, { type: "ROUND_ENDED" }>,
  stats: Stats
): void {
  const previous = before?.totals ?? [0, 0, 0, 0];
  const { hands } = event.result;
  const handPips = hands.map(pips);
  const changed = [0, 1, 2, 3].filter((s) => after.totals[s] !== previous[s]);
  const lowest = Math.min(...handPips);
  const lowestSeats = [0, 1, 2, 3].filter((s) => handPips[s] === lowest);
  if (JSON.stringify(event.totals) !== JSON.stringify(after.totals)) fail("ROUND_ENDED totals differ from state");

  // Raundā punktus saņem ne vairāk kā viens spēlētājs, un tie ir tieši pārējo roku acu summa.
  if (changed.length > 1) fail(`more than one total changed: ${changed.join(",")}`);
  const [winner] = changed;
  if (winner === undefined) {
    if (event.result.kind !== "blockedTie") fail(`no total changed but the round is ${event.result.kind}`);
    if (lowestSeats.length < 2) fail("blockedTie with a single lowest hand");
    stats.ties += 1;
    return;
  }
  const others = handPips.reduce((sum, p, s) => (s === winner ? sum : sum + p), 0);
  if (after.totals[winner]! - previous[winner]! !== others) fail(`seat ${winner} gained ${after.totals[winner]! - previous[winner]!}, others hold ${others}`);
  if (event.result.kind === "out") {
    if (hands[winner]!.length !== 0) fail("the out winner still holds tiles");
    stats.out += 1;
  } else if (event.result.kind === "blocked") {
    if (lowestSeats.length !== 1 || lowestSeats[0] !== winner) fail("the blocked winner is not the single lowest hand");
    stats.blocked += 1;
  } else {
    fail("a tie changed a total");
  }
}

function checkStandings(after: ClassicState, event: Extract<ClassicEvent, { type: "MATCH_ENDED" }>): void {
  const { standings } = event;
  if ([...standings].sort().join() !== "0,1,2,3") fail(`standings are not the four seats: ${standings.join()}`);
  if (after.totals[standings[0]!]! < after.target) fail("first place did not reach the target");
  standings.forEach((seat, i) => {
    const below = standings[i + 1];
    if (below !== undefined && after.totals[below] > after.totals[seat]) fail("standings are not ordered by total");
  });
}

/** Viena nejauša, bet atļauta komanda (vai apzināti nederīga, lai pārbaudītu atteikumu). */
function chooseCommand(state: ClassicState, rng: MultiplayerRng): { command: unknown; valid: boolean } {
  if (state.phase.kind === "roundOver") return { command: { type: "NEXT_ROUND" }, valid: true };
  if (state.phase.kind !== "playing") fail("asked for a command after the match");
  const { turn, hands, line } = state.phase;
  const roll = rng();
  if (roll < 0.04) {
    const wrong = [
      { type: "PLAY", seat: next(turn), turnId: state.turnId, tile: hands[next(turn)][0], end: "left" },
      { type: "PLAY", seat: turn, turnId: state.turnId - 1, tile: hands[turn][0], end: "left" },
      { type: "NEXT_ROUND" },
      { type: "TIMEOUT", seat: turn, turnId: state.turnId + 1 },
      { type: "PASS", seat: turn, turnId: state.turnId }
    ];
    return { command: wrong[Math.floor(rng() * wrong.length)], valid: false };
  }
  if (roll < 0.1) return { command: { type: "TIMEOUT", seat: turn, turnId: state.turnId }, valid: true };
  const plays = legalPlays(hands[turn], line);
  const chosen = plays[Math.floor(rng() * plays.length)] ?? fail("no legal play for the seat to move");
  return { command: { type: "PLAY", seat: turn, turnId: state.turnId, tile: chosen.tile, end: chosen.end }, valid: true };
}

function runGame(index: number, stats: Stats): void {
  const seed = `classic-invariants-${index}`;
  const rng = createSeededRng(`choices:${seed}`);
  const target = TARGETS[Math.floor(rng() * TARGETS.length)]!;
  let step = 0;
  try {
    const start = startClassicMatch({ seed, target });
    if (!start.ok) fail("the match did not start");
    const tracker: Tracker = { expected: null, rounds: 0, passes: 0, opened: null, players: new Map() };
    checkStep(null, start.state, start.events, tracker, stats);
    let state = start.state;
    const accepted: unknown[] = [];
    const liveEvents: ClassicEvent[] = [...start.events];

    while (state.phase.kind !== "matchOver") {
      step += 1;
      if (step > MAX_COMMANDS) fail("the match did not end");
      const { command, valid } = chooseCommand(state, rng);
      const result = applyClassicCommand(state, command);
      if (!valid) {
        if (result.errors.length === 0 || result.state !== state || result.events.length > 0) fail(`invalid command was not refused cleanly: ${JSON.stringify(command)}`);
        stats.refused += 1;
        continue;
      }
      if (result.errors.length > 0) fail(`legal command refused: ${JSON.stringify(result.errors)}`);
      checkStep(state, result.state, result.events, tracker, stats);
      state = result.state;
      accepted.push(command);
      liveEvents.push(...result.events);
    }

    // Katra spēle beidzas, un raundu skaits ir saprātīgs.
    if (tracker.rounds > MAX_ROUNDS) fail(`${tracker.rounds} rounds`);
    stats.rounds += tracker.rounds;
    stats.maxRounds = Math.max(stats.maxRounds, tracker.rounds);

    // `replay(seed, commands)` dod tieši to pašu stāvokli un tos pašus notikumus kā spēle.
    const replayed = replayClassic({ seed, target }, accepted);
    if (!replayed.ok) fail(`replay refused: ${JSON.stringify(replayed.errors)}`);
    if (JSON.stringify(replayed.state) !== JSON.stringify(state)) fail("replayed state differs from live state");
    if (JSON.stringify(replayed.events) !== JSON.stringify(liveEvents)) fail("replayed events differ from live events");
  } catch (error) {
    throw new Error(`Classic invariant broken: game ${index}, seed "${seed}", target ${target}, step ${step}: ${(error as Error).message}`, { cause: error });
  }
}

describe("Classic invariants on random legal games", () => {
  it(`${GAMES} seeded games keep every invariant after every step, and replay equals live play`, () => {
    const stats: Stats = { out: 0, blocked: 0, ties: 0, passes: 0, timeouts: 0, refused: 0, rounds: 0, maxRounds: 0 };
    for (let index = 0; index < GAMES; index += 1) {
      runGame(index, stats);
    }
    // Nejaušās spēles tiešām sasniedz katru raunda beigu veidu un katru komandas ceļu.
    expect(stats.out).toBeGreaterThan(0);
    expect(stats.blocked).toBeGreaterThan(0);
    expect(stats.ties).toBeGreaterThan(0);
    expect(stats.passes).toBeGreaterThan(0);
    expect(stats.timeouts).toBeGreaterThan(0);
    expect(stats.refused).toBeGreaterThan(0);
    expect(stats.maxRounds).toBeLessThanOrEqual(MAX_ROUNDS);
    console.info(`classic invariants: ${GAMES} games, ${JSON.stringify(stats)}`);
  }, 120_000);
});
