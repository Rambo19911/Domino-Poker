import { botChooser } from "@domino-poker/analyst/bots";
import { choicesOf, type BidAnalysis, type MoveAnalysis } from "@domino-poker/analyst/gameAnalysis";
import { reviewOfPerson } from "@domino-poker/analyst/playedRound";
import { judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import { roundsOf } from "@domino-poker/analyst/rounds";
import { judgeRound } from "@domino-poker/analyst/roundVerdict";
import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";

import type { cup } from "@domino-poker/shared";

import type { Job, JobKind, Jobs } from "./jobs.js";

/** Heavy: only the child process and the tests take this in. Between two pieces of its work it waits for `pause`. */
export function workOut<Kind extends JobKind>({ kind, given }: Job<Kind>, pause: () => Promise<unknown>): Promise<Jobs[Kind]["result"]> {
  return WORK[kind](given, pause);
}

const WORK: { readonly [Kind in JobKind]: (given: Jobs[Kind]["given"], pause: () => Promise<unknown>) => Promise<Jobs[Kind]["result"]> } = {
  async strongBot({ level, game }, pause) {
    const { coreState } = await playToEnd(game, [botChooser(level, pause), autoChooser, autoChooser, autoChooser]);
    return coreState.players[0]!.totalScore;
  },
  async playedRound({ id, round, seats, most, from }, pause) {
    const found: cup.JudgedSeat[] = [];
    for (const seat of seats.filter((one) => round.people.some((person) => person.seat === one))) {
      const review = reviewOfPerson(round, seat, `${id}/${seat}`);
      const verdict = await judgeRound(review, 1, { most, from, pause });
      // Who chose nothing but their bid has no facts of the round, and nothing that was looked at.
      found.push({ seat, ...verdict, points: roundsOf(review)[0]?.end?.points ?? 0 });
    }
    return found;
  },
  async review({ review, round }, pause) {
    const bids: BidAnalysis[] = [];
    const moves: MoveAnalysis[] = [];
    for (const choice of choicesOf(review)) {
      if ((choice.kind === "bid" ? choice : review.decisions[choice.index]!).round !== round) continue;
      if (choice.kind === "bid") bids.push(judgeBid(review, round, "deep"));
      else moves.push(judgeMove(review, choice.index, "deep"));
      await pause();
    }
    return { bids, moves };
  }
};
