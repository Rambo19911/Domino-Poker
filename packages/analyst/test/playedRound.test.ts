import { applyCommand, createSeededRng, legalBids, legalMoves, replaySteps, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { matchReviewSchema, reviewDecisions, reviewRounds, type KeptOpening, type ReviewDecision } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { ownChoice, playedRound, playedRoundSchema, reviewOfPerson, type OwnChoice, type PlayedRound } from "../src/playedRound.ts";

const SEATS = [0, 1, 2, 3] as const;
const TEAMS = [0, 1, 0, null] as const;

/** One round with moves picked at random, by three people and a bot in seat 3. Now and then the clock plays, and somebody presses with Crystal Eye. */
function play(seed: string) {
  const base = { gameId: "game", requestId: "r", now: 0 };
  const setup = { seed, numberOfRounds: 1, humanSeatIndices: [0, 1, 2], lightning: { seed: `${seed}:lightning`, seats: [0, 1, 2] as const }, eye: { seed: `${seed}:eye`, teams: TEAMS } };
  const events: MultiplayerEvent[] = [];
  const opened: KeptOpening[] = [];
  const own: OwnChoice[] = [];
  const rng = createSeededRng(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  const send = (from: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState => {
    const { nextState, errors, events: told } = applyCommand(from, command);
    if (nextState === undefined || errors.length > 0) throw new Error(JSON.stringify(errors));
    events.push(...told);
    return nextState;
  };
  let state = send(undefined, { ...base, ...setup, type: "CREATE_GAME" });
  for (let turn = 1; state.coreState.phase === "bidding" || state.coreState.phase === "playing"; turn += 1) {
    const turnId = `turn-${turn}`;
    state = send(state, { ...base, type: "START_TURN", turnId });
    const { playerId, deadlineAt } = state.currentTurn!;
    const seat = SEATS[Number(playerId) - 1]!;
    if (seat !== 3 && rng() < 0.4) {
      const { nextState, errors } = applyCommand(state, { ...base, type: "OPEN_EYE", playerId, turnId, target: pick(SEATS), back: 0 });
      if (errors.length === 0 && nextState !== undefined) {
        state = nextState;
        opened.push({ ...state.eye!.opened.at(-1)!, afterEvent: state.eventSeq });
      }
    }
    if (seat !== 3 && rng() < 0.2) {
      state = send(state, { ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
      continue;
    }
    if (seat !== 3) own.push(ownChoice(state, seat));
    state = send(state, state.coreState.phase === "bidding" ? { ...base, type: "SUBMIT_BID", playerId, turnId, bid: pick(legalBids(state, playerId)) } : { ...base, type: "SUBMIT_MOVE", playerId, turnId, ...pick(legalMoves(state, playerId)) });
  }
  const eye = { teams: TEAMS, opened };
  return { state, own, steps: replaySteps(events, seed, 1, setup.lightning), eye };
}

/** Which tiles were held, allowed and seen matters, and not in which order. */
const sorted = (decisions: readonly ReviewDecision[]) => {
  const inOrder = (list: readonly unknown[]): string[] => list.map((one) => JSON.stringify(one)).sort();
  return decisions.map((one) => ({ ...one, hand: inOrder(one.hand), legal: inOrder(one.legal), revealed: inOrder(one.revealed) }));
};

describe("a round that is over, as it is kept", () => {
  it("tells of each person what a replay of the whole game tells: their choices and what they knew", () => {
    let known = 0;
    for (let game = 0; game < 25; game += 1) {
      const { state, own, steps, eye } = play(`round-${game}`);
      // As it comes back from the database.
      const kept = playedRoundSchema.parse(JSON.parse(JSON.stringify(playedRound(state.coreState, own))));
      for (const { seat } of kept.people) {
        const playerId = String(seat + 1);
        const review = reviewOfPerson(kept, seat, "id");
        expect(sorted(review.decisions)).toEqual(sorted(reviewDecisions(steps, playerId, eye)));
        const [before] = reviewRounds(steps, playerId, eye);
        expect(review.playedRounds![0]).toMatchObject({ ownBid: before!.ownBid, plays: before!.plays });
        expect(matchReviewSchema.parse(review)).toEqual(review);
        // What was opened before the bid is known to the bid.
        const beforeBid = (tiles: PlayedRoundTiles): number => (tiles ?? []).filter(({ after }) => after === null).length;
        for (const { after } of review.playedRounds![0]!.eyeTiles ?? []) if (after !== null) expect(before!.plays[after]!.seat).toBe(seat);
        if (before!.ownBid) expect(beforeBid(review.playedRounds![0]!.eyeTiles)).toBe(beforeBid(before!.eyeTiles));
        known += review.decisions.filter(({ revealed }) => revealed.length > 0).length;
      }
    }
    expect(known).toBeGreaterThan(50);
  });

  it("holds nobody who chose nothing, and is nothing where nobody did", () => {
    const { state, own } = play("round-1");
    expect(playedRound(state.coreState, own.filter(({ seat }) => seat === 1))!.people.map(({ seat }) => seat)).toEqual([1]);
    expect(playedRound(state.coreState, [])).toBeUndefined();
  });

  it("a tile that the Eye and Lightning both showed by the same choice is the Eye's, once", () => {
    const { state, own } = play("round-1");
    const { playerIndex, tile } = state.coreState.completedTricks[6]!.find(({ playerIndex: at }) => at !== own[0]!.seat)!;
    const both = [{ seat: SEATS[playerIndex as 0], tile }];
    const [person] = playedRound(state.coreState, [{ ...own[0]!, revealed: both, eyed: both }])!.people;
    expect(person).not.toHaveProperty("revealed");
    expect(person!.eyeTiles!.split(" ")).toHaveLength(1);
  });

  it("is refused where it is not a whole round", () => {
    const { state, own } = play("round-1");
    const kept: PlayedRound = playedRound(state.coreState, own)!;
    expect(playedRoundSchema.safeParse({ ...kept, plays: kept.plays.split(" ").slice(0, 27).join(" ") }).success).toBe(false);
  });
});

type PlayedRoundTiles = NonNullable<ReturnType<typeof reviewRounds>[number]>["eyeTiles"];
