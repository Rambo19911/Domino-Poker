import { applyCommand, autoBid, autoMove, replaySteps, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { reviewDecisions, reviewRounds, type MatchReview, type ReviewOptions } from "@domino-poker/shared";

export const ROUNDS = 2;
const PERSON = "1";

/** What the person of seat 0 does in their turn: plays, lets the clock run out, or leaves the game for good. */
export type Does = "plays" | "nothing" | "leaves";

/** A game of the rooms in which everybody plays as the bot does, and the person of seat 0 may do otherwise: how they may look back at it. */
export function playedInRoom(does: (state: MultiplayerGameState) => Does, rounds = ROUNDS): (options?: ReviewOptions) => MatchReview {
  const base = { gameId: "game", requestId: "r", now: 0 };
  const events: MultiplayerEvent[] = [];
  const send = (from: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState => {
    const { nextState, errors, events: told } = applyCommand(from, command);
    if (nextState === undefined || errors.length > 0) throw new Error(JSON.stringify(errors));
    events.push(...told);
    return nextState;
  };
  let state = send(undefined, { ...base, type: "CREATE_GAME", seed: "leaver", numberOfRounds: rounds, humanSeatIndices: [0, 1] });
  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    if (state.coreState.phase === "roundEnd") {
      state = send(state, { ...base, type: "START_NEXT_ROUND" });
      continue;
    }
    const turnId = `turn-${turn}`;
    state = send(state, { ...base, type: "START_TURN", turnId });
    const { playerId, deadlineAt, phase } = state.currentTurn!;
    const act = playerId === PERSON && state.players[0]!.status !== "bot" ? does(state) : "plays";
    if (act === "leaves") state = send(state, { ...base, type: "PLAYER_FORFEIT", playerId });
    if (act === "nothing") state = send(state, { ...base, type: "TURN_TIMEOUT", turnId, now: deadlineAt + 1 });
    else if (phase === "playing") state = send(state, { ...base, type: "SUBMIT_MOVE", turnId, ...autoMove(state, playerId)! });
    else state = send(state, { ...base, type: "SUBMIT_BID", playerId, turnId, bid: autoBid(state, playerId)!.bid });
  }
  const steps = replaySteps(events, "leaver", rounds);
  return (options) => ({
    matchId: "game",
    rounds,
    seat: 0,
    names: ["Marta", "Janis", null, null],
    decisions: reviewDecisions(steps, PERSON, undefined, options),
    playedRounds: reviewRounds(steps, PERSON, undefined, options)
  });
}
