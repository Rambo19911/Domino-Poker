import { applyCommand, autoBid, autoMove, replaySteps, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { reviewDecisions, reviewRounds, type MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analyseGame, choicesOf } from "../src/gameAnalysis.ts";
import { tricksOf, verdictOf } from "../src/gameView.ts";
import { judgeBid } from "../src/reviewEngine.ts";

const ROUNDS = 2;
const LEAVER = "1";

/** What a player reads of a game that they left after three tricks of round `leaves`. `isLate`: in that round the clock bid for them. */
function leftIn(leaves: number, isLate = false): MatchReview {
  const base = { gameId: "game", requestId: "r", now: 0 };
  const events: MultiplayerEvent[] = [];
  const send = (from: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState => {
    const { nextState, errors, events: told } = applyCommand(from, command);
    if (nextState === undefined || errors.length > 0) throw new Error(JSON.stringify(errors));
    events.push(...told);
    return nextState;
  };
  let state = send(undefined, { ...base, type: "CREATE_GAME", seed: "leaver", numberOfRounds: ROUNDS, humanSeatIndices: [0, 1] });
  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    const { phase, currentRound, completedTricks } = state.coreState;
    if (phase === "roundEnd") {
      state = send(state, { ...base, type: "START_NEXT_ROUND" });
      continue;
    }
    if (currentRound === leaves && completedTricks.length === 3 && state.players[0]!.status !== "bot") state = send(state, { ...base, type: "PLAYER_FORFEIT", playerId: LEAVER });
    const turnId = `turn-${turn}`;
    state = send(state, { ...base, type: "START_TURN", turnId });
    const { playerId, deadlineAt } = state.currentTurn!;
    if (phase === "playing") state = send(state, { ...base, type: "SUBMIT_MOVE", turnId, ...autoMove(state, playerId)! });
    else if (isLate && currentRound === leaves && playerId === LEAVER) state = send(state, { ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
    else state = send(state, { ...base, type: "SUBMIT_BID", playerId, turnId, bid: autoBid(state, playerId)!.bid });
  }
  const steps = replaySteps(events, "leaver", ROUNDS);
  return { matchId: "game", rounds: ROUNDS, seat: 0, names: ["Marta", "Janis", null, null], decisions: reviewDecisions(steps, LEAVER), playedRounds: reviewRounds(steps, LEAVER) };
}

/** The whole game with its bids judged, and the round that was left. */
const judged = (review: MatchReview, round: number) => {
  const bids = choicesOf(review).flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "quick")] : []));
  const analysis = analyseGame(review, { bids, moves: [] });
  return { verdict: verdictOf(review, analysis), left: analysis.rounds.find((one) => one.round === round)! };
};

describe("a game that the player left", () => {
  it.each([1, 2])("has their own bid of round %i, the one they left, judged like every other", (round) => {
    const { verdict, left } = judged(leftIn(round), round);
    expect(left).toMatchObject({ bidBy: "player", end: null });
    expect(left.bidding!.grade).not.toBeNull();
    expect(verdict).toMatchObject({ areBidsKnown: true, choices: round });
    expect(verdict.summary).not.toBe("tilesOnly");
  });

  it("does not judge the bid that the clock made in it", () => {
    const { verdict, left } = judged(leftIn(1, true), 1);
    expect(left).toMatchObject({ bidBy: "clockOrBot", bidding: { grade: null, loss: 0 } });
    expect(verdict.areBidsKnown).toBe(true);
  });

  it("shows its tricks as far as the player played", () => {
    const review = leftIn(2);
    const tricks = tricksOf(review, judged(review, 2).left);
    expect(tricks.map(({ own }) => own === null)).toEqual([false, false, false]);
  });
});
