/**
 * INDEPENDENT REFEREE for Classic Domino (docs/backend/classic-domino/01-rules.md, R1-R12).
 *
 * A second, deliberately simple implementation of the rules, used only by tests
 * to cross-check the production engine. It imports nothing and is written
 * straight from the rule text and pagat.com (Partnership and Block dominoes),
 * without looking at the production code. Slow and literal on purpose.
 *
 * R13 (the turn clock) is not modelled: the referee has no notion of time.
 * R3 and R7 say "the computer does it" (auto-lead 6-6, auto-pass); here the
 * caller still has to call refPlay / refPass explicitly, so each step can be compared.
 */

export type RefTile = readonly [number, number]; // pips 0..6, order not significant
export type RefSeat = 0 | 1 | 2 | 3;
export type RefEnd = "left" | "right";
export type RefMove = { readonly tile: RefTile; readonly end: RefEnd };

type Phase = "awaitingDeal" | "playing" | "roundOver" | "matchOver";
type Tile = [number, number];
type LastRound = {
  reason: "out" | "blocked" | "tie";
  winner: RefSeat | null;
  gain: number;
  handPips: [number, number, number, number];
};

/** Plain JSON. Treat as opaque outside this file. */
export type RefState = {
  readonly target: number;
  readonly phase: Phase;
  readonly round: number;
  readonly hands: [Tile[], Tile[], Tile[], Tile[]]; // one per seat
  readonly line: Tile[]; // tiles on the table, left to right, each oriented so neighbours touch
  readonly turn: RefSeat | null;
  readonly starter: RefSeat | null; // who started the current / last round
  readonly passesInRow: number;
  readonly totals: [number, number, number, number];
  readonly reachedInRound: [number, number, number, number]; // round in which each total last grew (0 = never)
  readonly lastRound: LastRound | null;
  readonly nextLead: RefSeat | null;
  readonly standings: RefSeat[] | null;
};

export type RefView = {
  readonly phase: "awaitingDeal" | "playing" | "roundOver" | "matchOver";
  readonly round: number;
  readonly turn: RefSeat | null;
  readonly ends: readonly [number, number] | null;
  readonly lineLength: number;
  readonly handSizes: readonly [number, number, number, number];
  readonly passesInRow: number;
  readonly totals: readonly [number, number, number, number];
  readonly lastRound: null | {
    readonly reason: "out" | "blocked" | "tie";
    readonly winner: RefSeat | null;
    readonly gain: number;
    readonly handPips: readonly [number, number, number, number];
  };
  readonly nextLead: RefSeat | null;
  readonly standings: readonly RefSeat[] | null;
};

// ---------- small helpers ----------

const SEATS: RefSeat[] = [0, 1, 2, 3];

/** Read arr[i], failing loudly instead of yielding undefined. */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

/** A seat that must be known at this point; fails loudly if it is not. */
function known(seat: RefSeat | null | undefined): RefSeat {
  if (seat === null || seat === undefined) throw new Error("seat unknown");
  return seat;
}

function copy(state: RefState): RefState {
  return JSON.parse(JSON.stringify(state)) as RefState;
}

// INTERPRETATION (R5 "clockwise"): the next seat clockwise is seat + 1, wrapping 3 -> 0.
function nextSeat(seat: RefSeat): RefSeat {
  return ((seat + 1) % 4) as RefSeat;
}

function sameTile(a: RefTile, b: RefTile): boolean {
  return (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
}

function pips(hand: readonly RefTile[]): number {
  let sum = 0;
  for (const t of hand) sum += t[0] + t[1];
  return sum;
}

function isPip(n: unknown): boolean {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 6;
}

// R1: the double-six set, every pair 0-0..6-6 exactly once (28 tiles).
function fullSet(): Tile[] {
  const set: Tile[] = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) set.push([a, b]);
  return set;
}

function ends(state: RefState): [number, number] | null {
  if (state.line.length === 0) return null;
  return [at(state.line, 0)[0], at(state.line, state.line.length - 1)[1]];
}

function mustBePlaying(state: RefState): RefSeat {
  if (state.phase !== "playing" || state.turn === null) throw new Error(`no seat to act in phase ${state.phase}`);
  return state.turn;
}

// ---------- the contract ----------

export function refNewMatch(target: number): RefState {
  // R11: target 50-300 in steps of 50.
  if (!Number.isInteger(target) || target < 50 || target > 300 || target % 50 !== 0) {
    throw new Error(`invalid target ${target}`);
  }
  return {
    target,
    phase: "awaitingDeal",
    round: 0,
    hands: [[], [], [], []],
    line: [],
    turn: null,
    starter: null,
    passesInRow: 0,
    totals: [0, 0, 0, 0],
    reachedInRound: [0, 0, 0, 0],
    lastRound: null,
    nextLead: null,
    standings: null
  };
}

export function refDeal(state: RefState, hands: readonly (readonly RefTile[])[]): RefState {
  if (state.phase !== "awaitingDeal" && state.phase !== "roundOver") {
    throw new Error(`cannot deal in phase ${state.phase}`);
  }
  // R2: four players, seven tiles each, no boneyard.
  if (hands.length !== 4) throw new Error("a deal has 4 hands");
  for (const hand of hands) if (hand.length !== 7) throw new Error("every hand has 7 tiles");
  // R1: together the hands are exactly the 28 tiles of the double-six set. Each dealt tile is struck off
  // the set once; 4 x 7 = 28 valid, non-repeated tiles therefore use up the whole set.
  const remaining = fullSet();
  for (const hand of hands) {
    for (const t of hand) {
      if (t.length !== 2 || !isPip(t[0]) || !isPip(t[1])) throw new Error(`not a tile: ${JSON.stringify(t)}`);
      const index = remaining.findIndex((r) => sameTile(r, t));
      if (index < 0) throw new Error(`tile dealt twice: ${t[0]}-${t[1]}`);
      remaining.splice(index, 1);
    }
  }

  const s = copy(state) as { -readonly [K in keyof RefState]: RefState[K] };
  s.round = state.round + 1;
  const own = (seat: RefSeat): Tile[] => at(hands, seat).map((t) => [t[0], t[1]] as Tile);
  s.hands = [own(0), own(1), own(2), own(3)];
  s.line = [];
  s.passesInRow = 0;
  s.phase = "playing";
  s.nextLead = null;

  let first: RefSeat;
  if (s.round === 1) {
    // R3: in the first round the holder of 6-6 starts.
    // INTERPRETATION (R3 "Pirmajā raundā"): only round 1 of the match uses the 6-6 rule; a tie later never brings it back.
    first = known(SEATS.find((seat) => s.hands[seat].some((t) => sameTile(t, [6, 6]))));
  } else {
    // R4: later rounds start with the seat chosen when the previous round ended.
    first = known(state.nextLead);
  }
  s.starter = first;
  s.turn = first;
  return s;
}

export function refLegalMoves(state: RefState): RefMove[] {
  const seat = mustBePlaying(state);
  const hand = state.hands[seat];
  const moves: RefMove[] = [];
  const e = ends(state);
  if (e === null) {
    if (state.round === 1) {
      // R3: the first move of round 1 is exactly 6-6.
      for (const t of hand) if (sameTile(t, [6, 6])) moves.push({ tile: [t[0], t[1]], end: "left" });
    } else {
      // R4: the starter of a later round may lead any tile (supervisor convention: end "left" only).
      for (const t of hand) moves.push({ tile: [t[0], t[1]], end: "left" });
    }
    return moves;
  }
  // R6: a tile may go on an end whose number matches one of its halves.
  for (const t of hand) {
    if (t[0] === e[0] || t[1] === e[0]) moves.push({ tile: [t[0], t[1]], end: "left" });
    if (t[0] === e[1] || t[1] === e[1]) moves.push({ tile: [t[0], t[1]], end: "right" });
  }
  return moves;
}

export function refPlay(state: RefState, move: RefMove): RefState {
  const seat = mustBePlaying(state);
  const legal = refLegalMoves(state).some((m) => m.end === move.end && sameTile(m.tile, move.tile));
  if (!legal) throw new Error(`illegal move ${move.tile[0]}-${move.tile[1]} on ${move.end} by seat ${seat}`);

  const s = copy(state) as { -readonly [K in keyof RefState]: RefState[K] };
  const hand = s.hands[seat];
  hand.splice(
    hand.findIndex((t) => sameTile(t, move.tile)),
    1
  );

  const [a, b] = move.tile;
  if (s.line.length === 0) {
    // INTERPRETATION (representation only): the first tile is laid as given, so ends become [tile[0], tile[1]].
    s.line.push([a, b]);
  } else if (move.end === "left") {
    const open = at(s.line, 0)[0];
    // R6: the matching half touches the line; the other half becomes the new end.
    // A double has both halves equal, so the end stays the same (it lies crosswise, no new ends).
    s.line.unshift(a === open ? [b, a] : [a, b]);
  } else {
    const open = at(s.line, s.line.length - 1)[1];
    s.line.push(b === open ? [b, a] : [a, b]);
  }
  // R7: a play breaks any run of passes.
  s.passesInRow = 0;

  // R8 (a): the round ends when a player has played their last tile.
  if (hand.length === 0) return endRound(s, "out");
  s.turn = nextSeat(seat);
  return s;
}

export function refPass(state: RefState): RefState {
  const seat = mustBePlaying(state);
  // R7: passing is allowed only when no tile can be placed.
  if (refLegalMoves(state).length > 0) throw new Error(`seat ${seat} can play and may not pass`);
  const s = copy(state) as { -readonly [K in keyof RefState]: RefState[K] };
  s.passesInRow = state.passesInRow + 1;
  // R8 (b): the round is blocked when all four have passed in a row.
  // INTERPRETATION (R8b): a block is recognised only after the fourth pass is actually made, not when
  // the referee could foresee that nobody can play.
  if (s.passesInRow === 4) return endRound(s, "blocked");
  s.turn = nextSeat(seat);
  return s;
}

export function refView(state: RefState): RefView {
  return {
    phase: state.phase,
    round: state.round,
    turn: state.phase === "playing" ? state.turn : null,
    ends: ends(state),
    lineLength: state.line.length,
    handSizes: [state.hands[0].length, state.hands[1].length, state.hands[2].length, state.hands[3].length],
    passesInRow: state.passesInRow,
    totals: [...state.totals],
    lastRound:
      state.lastRound === null
        ? null
        : {
            reason: state.lastRound.reason,
            winner: state.lastRound.winner,
            gain: state.lastRound.gain,
            handPips: [...state.lastRound.handPips]
          },
    nextLead: state.nextLead,
    standings: state.standings === null ? null : [...state.standings]
  };
}

// ---------- round end, scoring, match end ----------

function endRound(s: { -readonly [K in keyof RefState]: RefState[K] }, how: "out" | "blocked"): RefState {
  const handPips: [number, number, number, number] = [
    pips(s.hands[0]),
    pips(s.hands[1]),
    pips(s.hands[2]),
    pips(s.hands[3])
  ];

  let winner: RefSeat | null;
  let reason: "out" | "blocked" | "tie";
  if (how === "out") {
    // R8 (a): whoever played their last tile wins the round.
    winner = known(s.turn);
    reason = "out";
  } else {
    // R9: in a blocked round the lowest hand wins; if two or more share the lowest sum, nobody wins.
    const lowest = Math.min(...handPips);
    const lowSeats = SEATS.filter((seat) => handPips[seat] === lowest);
    if (lowSeats.length === 1) {
      winner = at(lowSeats, 0);
      reason = "blocked";
    } else {
      winner = null;
      reason = "tie";
    }
  }

  // R10: the winner scores the pips left in the other three hands; their own pips are not subtracted.
  // R9: after a tie nobody scores.
  let gain = 0;
  if (winner !== null) {
    for (const seat of SEATS) if (seat !== winner) gain += handPips[seat];
    s.totals[winner] += gain; // always > 0: three other hands hold tiles and only 0-0 is worth 0
    s.reachedInRound[winner] = s.round;
  }

  s.lastRound = { reason, winner, gain, handPips };
  s.turn = null;

  // R11: the match ends when some total reaches the target or more.
  if (SEATS.some((seat) => s.totals[seat] >= s.target)) {
    s.phase = "matchOver";
    s.nextLead = null;
    s.standings = standings(s);
    return s;
  }

  s.phase = "roundOver";
  // R4: the winner of this round starts the next one.
  // R4 (tie): "the next player after the previous starter" starts.
  // INTERPRETATION (R4 tie): "iepriekšējā sācēja" is the starter of the round that just tied, so the next
  // round starts with that starter + 1 clockwise (in round 1 that starter was the 6-6 holder).
  s.nextLead = winner !== null ? winner : nextSeat(known(s.starter));
  return s;
}

/**
 * R12: 1st is the player who reached the target; the rest by total, higher first.
 * Equal totals: the one who reached that total earlier ranks higher.
 * Equal totals of 0: the one sitting earlier after the last round's starter ranks higher.
 *
 * INTERPRETATION (R12 "kurš to sasniedza agrāk (agrāk uzvarēts raunds)"): compare the round in which each
 * player's total last grew, i.e. the round in which they arrived at the tied total. Rejected: comparing the
 * round of their first win.
 * DECIDED (R12 equal totals of 0, supervisor 2026-12-21, 01-rules clarified): the last round's turn order,
 * its starter first: starter, starter + 1, starter + 2, starter + 3. The referee first read "after the
 * starter" as starter + 1 first and the starter last; the parity check found the engine read it the other
 * way, and the rule was settled on turn order because it is the one a player can see on screen.
 * INTERPRETATION (R12 says "diviem" / "abiem", two players): the same comparisons are applied to three tied players.
 */
function standings(s: RefState): RefSeat[] {
  const starter = known(s.starter);
  const turnOrderFromStarter = (seat: RefSeat): number => (seat - starter + 4) % 4; // starter -> 0, starter+3 -> 3
  const reachedTarget = SEATS.filter((seat) => s.totals[seat] >= s.target);
  const others = SEATS.filter((seat) => s.totals[seat] < s.target);
  others.sort((x, y) => {
    if (s.totals[x] !== s.totals[y]) return s.totals[y] - s.totals[x];
    if (s.totals[x] > 0) return s.reachedInRound[x] - s.reachedInRound[y];
    return turnOrderFromStarter(x) - turnOrderFromStarter(y);
  });
  // R11 says only one player can reach the target in a round, so reachedTarget has exactly one seat.
  return [...reachedTarget, ...others];
}
