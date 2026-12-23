import { tileKey, type DominoTile } from "@domino-poker/core";
import { applyCommand, autoMove, createSeededRng, legalBids, legalMoves, replaySteps, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { matchReviewSchema, reviewDecisions, reviewRounds, reviewSummarySchema, type MatchReview, type ReviewDecision } from "../src/index.js";

const SEATS = [0, 1, 2, 3] as const;
const LEAVER = 2;
const SEED = "a-secret-no-player-may-learn";

interface Moment {
  readonly before: MultiplayerGameState;
  readonly move: { readonly tile: DominoTile; readonly declaredNumber?: number | undefined };
}

/** A whole game with moves picked at random, some left to the clock; seat 2 may leave it half way. `own`: what each player chose to play. */
function play(index: number, rounds: number) {
  const base = { gameId: "game-1", requestId: "r" };
  const seed = `${SEED}-${index}`;
  const lightning = index % 2 === 0 ? { seed: `${seed}:lightning`, seats: SEATS } : undefined;
  const events: MultiplayerEvent[] = [];
  const own: Moment[][] = [[], [], [], []];
  /** By seat and round: whether the player made the bid. */
  const ownBids: boolean[][] = [[], [], [], []];
  const send = (from: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState => {
    const result = applyCommand(from, command);
    if (result.nextState === undefined || result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
    events.push(...result.events);
    return result.nextState;
  };
  const rng = createSeededRng(`moves-${index}`);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  let state = send(undefined, { ...base, type: "CREATE_GAME", seed, numberOfRounds: rounds, humanSeatIndices: SEATS, ...(lightning ? { lightning } : {}) });
  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    if (state.coreState.phase === "roundEnd") {
      state = send(state, { ...base, type: "START_NEXT_ROUND" });
      continue;
    }
    const turnId = `turn-${turn}`;
    state = send(state, { ...base, type: "START_TURN", turnId, now: 0 });
    const { playerId, deadlineAt, phase } = state.currentTurn!;
    // They leave in their own turn: the bot makes that very move.
    if (index % 3 === 0 && turn > 20 && playerId === String(LEAVER + 1) && state.players[LEAVER]!.status !== "bot") {
      state = send(state, { ...base, type: "PLAYER_FORFEIT", playerId });
    }
    const left = state.players.find((player) => player.playerId === playerId)!.status === "bot";
    const isLate = !left && rng() < 0.2;
    if (phase === "bidding") ownBids[Number(playerId) - 1]!.push(!left && !isLate);
    if (isLate) state = send(state, { ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
    else if (phase === "bidding") state = send(state, { ...base, type: "SUBMIT_BID", playerId, turnId, now: 0, bid: pick(legalBids(state, playerId)) });
    else {
      const move = left ? autoMove(state, playerId)! : pick(legalMoves(state, playerId));
      if (!left) own[Number(playerId) - 1]!.push({ before: state, move });
      state = send(state, { ...base, type: "SUBMIT_MOVE", playerId, turnId, now: 0, tile: move.tile, declaredNumber: move.declaredNumber });
    }
  }
  return { steps: replaySteps(events, seed, rounds, lightning), own, ownBids, seed };
}

/** Every tile face in the JSON of a value, whichever way round it is written. */
const tilesIn = (value: unknown): string[] =>
  [...JSON.stringify(value).matchAll(/"side1":(\d),"side2":(\d)/g)].map(([, side1, side2]) => tileKey({ side1: Number(side1), side2: Number(side2) }));

const DECISION: ReviewDecision = {
  round: 1,
  trick: 1,
  hand: [{ side1: 5, side2: 4 }],
  table: [{ seat: 3, tile: { side1: 5, side2: 2 }, declaredNumber: 5 }],
  bids: [1, 2, 0, 3],
  tricksWon: [0, 0, 0, 0],
  revealed: [{ seat: 1, tile: { side1: 6, side2: 3 } }],
  legal: [{ tile: { side1: 5, side2: 4 } }],
  played: { tile: { side1: 5, side2: 4 } }
};
const REVIEW: MatchReview = { matchId: "m", rounds: 1, seat: 0, names: ["Marta", "#04217", null, null], decisions: [DECISION] };

describe("a player's own decisions in a finished game", () => {
  it("are what they knew and chose, move by move, in a hundred random games", () => {
    let revealed = 0;
    let chosen = 0;
    for (let index = 0; index < 100; index += 1) {
      const { steps, own } = play(index, 1 + (index % 3));
      for (const seat of SEATS) {
        const decisions = reviewDecisions(steps, String(seat + 1));
        const expected = own[seat]!.map(({ before, move }) => {
          const { coreState, lightning } = before;
          return {
            round: coreState.currentRound,
            trick: coreState.completedTricks.length + 1,
            hand: coreState.players[seat]!.hand,
            table: [...coreState.completedTricks.flat(), ...coreState.currentTrick].map(({ playerIndex, ...play }) => ({ seat: playerIndex, ...play })),
            bids: coreState.players.map(({ bid }) => bid),
            tricksWon: coreState.players.map(({ tricksWon }) => tricksWon),
            revealed: lightning?.revealed ?? [],
            legal: legalMoves(before, String(seat + 1)),
            played: move
          };
        });
        expect(decisions).toEqual(expected);
        matchReviewSchema.parse({ ...REVIEW, decisions });
        chosen += decisions.length;
        revealed += decisions.filter((decision) => decision.revealed.length > 0).length;
      }
    }
    expect(chosen).toBeGreaterThan(3_000);
    expect(revealed).toBeGreaterThan(100);
  }, 20_000);

  it("hold no tile the player could not know at that moment, and nothing of the seed", () => {
    for (let index = 0; index < 40; index += 1) {
      const { steps, own, seed } = play(index, 2);
      for (const seat of SEATS) {
        const decisions = reviewDecisions(steps, String(seat + 1));
        expect(JSON.stringify(decisions)).not.toContain(SEED);
        expect(JSON.stringify(decisions)).not.toContain(seed);
        decisions.forEach((decision, nth) => {
          const { coreState, lightning } = own[seat]![nth]!.before;
          const shown = new Set((lightning?.revealed ?? []).map(({ tile }) => tileKey(tile)));
          const hidden = coreState.players.flatMap(({ hand }, other) => (other === seat ? [] : hand.map(tileKey).filter((tile) => !shown.has(tile))));
          expect(tilesIn(decision).filter((tile) => hidden.includes(tile))).toEqual([]);
        });
      }
    }
  });

  it("stop where the player left, though a bot played on in their seat", () => {
    const { steps, own } = play(0, 3);
    const left = steps.findIndex(({ event }) => event?.type === "PLAYER_LEFT");
    const after = steps.slice(left).filter(({ event }) => event?.type === "MOVE_ACCEPTED" && event.playerId === String(LEAVER + 1));
    expect(after.length).toBeGreaterThan(5);
    expect(reviewDecisions(steps, String(LEAVER + 1))).toHaveLength(own[LEAVER]!.length);
  });
});

describe("the rounds of a finished game", () => {
  it("are told whole, with who made the bid, for as long as the player was there", () => {
    let late = 0;
    for (let index = 0; index < 30; index += 1) {
      const count = 1 + (index % 3);
      const { steps, ownBids } = play(index, count);
      const left = steps.find(({ event }) => event?.type === "PLAYER_LEFT")?.state.currentRound;
      for (const seat of SEATS) {
        const rounds = reviewRounds(steps, String(seat + 1));
        expect(rounds.map(({ round }) => round)).toEqual(Array.from({ length: seat === LEAVER && left !== undefined ? left - 1 : count }, (_none, nth) => nth + 1));
        expect(rounds.map(({ ownBid }) => ownBid)).toEqual(ownBids[seat]!.slice(0, rounds.length));
        late += rounds.filter(({ ownBid }) => !ownBid).length;
        for (const { plays } of rounds) expect(new Set(plays.map(({ tile }) => tileKey(tile))).size).toBe(28);
        // Each decision lies in its round where it was made.
        for (const { round, table, played } of reviewDecisions(steps, String(seat + 1))) {
          const whole = rounds.find((one) => one.round === round);
          if (whole !== undefined) expect(whole.plays.slice(0, table.length + 1)).toEqual([...table, { seat, ...played }]);
        }
        matchReviewSchema.parse({ ...REVIEW, playedRounds: rounds });
      }
    }
    expect(late).toBeGreaterThan(10);
  }, 20_000);
});

describe("the review of a game", () => {
  it("refuses whatever it does not name, however deep", () => {
    expect(matchReviewSchema.parse(REVIEW)).toEqual(REVIEW);
    const wrong: unknown[] = [
      { ...REVIEW, seed: "s" },
      { ...REVIEW, decisions: [{ ...DECISION, hands: [] }] },
      { ...REVIEW, decisions: [{ ...DECISION, table: [{ ...DECISION.table[0], playerId: "u1" }] }] },
      { ...REVIEW, decisions: [{ ...DECISION, revealed: [{ ...DECISION.revealed[0], from: 2 }] }] },
      { ...REVIEW, decisions: [{ ...DECISION, played: { ...DECISION.played, charged: true } }] },
      { ...REVIEW, decisions: [{ ...DECISION, hand: [{ side1: 7, side2: 0 }] }] },
      { ...REVIEW, names: ["Marta"] }
    ];
    expect(wrong.map((review) => matchReviewSchema.safeParse(review).success)).toEqual(wrong.map(() => false));
  });

  it("is listed by its place, its length and when it ended, and by nothing else", () => {
    const summary = { matchId: "m", finishedAt: 5, rounds: 7, placement: 2 };
    expect(reviewSummarySchema.parse(summary)).toEqual(summary);
    expect([{ ...summary, userId: "u1" }, { ...summary, placement: 5 }, { ...summary, placement: 0 }].map((one) => reviewSummarySchema.safeParse(one).success)).toEqual([false, false, false]);
  });
});
