import { completeTrick, makeBid, playTile, startNextRound, type GameState } from "@domino-poker/core";
import { applyCommand, createMultiplayerGameSetup, createSeededRng, legalMoves, replaySteps, shuffleMultiplayerDominoSet, type MultiplayerCommand, type MultiplayerEvent, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { reviewDecisions, reviewRounds, type KeptOpening } from "@domino-poker/shared";
import { expect } from "vitest";

import { openEye, startSpTable, stepSpTable, type EyePress, type SpTable } from "../../lib/sp/spTable";

/** The player's one press in each round: in every other pair of games before the bid, else in one of their first four turns. */
function pressAt(index: number, { phase, currentRound, completedTricks }: GameState): EyePress | null {
  const isTime = index % 4 < 2 ? phase === "bidding" : phase === "playing" && completedTricks.length >= (index + currentRound) % 4;
  return isTime ? { seat: ([1, 2, 3] as const)[index % 3]!, back: currentRound } : null;
}

/**
 * One and the same game, tile by tile, at the table against the computer and on the server's side.
 * `before`: the game each time the player at seat 0 was to play a tile. `hasEye`: that player has Crystal Eye, and uses it.
 */
export function playBoth(index: number, rounds = 1 + (index % 3), hasEye = false) {
  const seed = `same-${index}`;
  const { state: dealt, metadata } = createMultiplayerGameSetup({ gameId: "g", seed, numberOfRounds: rounds });
  let single: SpTable = startSpTable({ numberOfRounds: rounds, dealerIndex: metadata.dealerIndex, deck: metadata.initialDeck, rng: createSeededRng(seed) }, { lightning: index % 2 === 0, eye: hasEye });
  expect(single.game.players.map(({ hand }) => hand)).toEqual(dealt.players.map(({ hand }) => hand));
  const lightning = single.lightning && { seed: single.lightning.seed, seats: [0] as const };
  const eye = single.eye && { seed: single.eye.seed, teams: single.eye.teams };
  const opened: KeptOpening[] = [];

  const events: MultiplayerEvent[] = [];
  let server: MultiplayerGameState | undefined;
  const send = (command: MultiplayerCommand): MultiplayerGameState => {
    const result = applyCommand(server, command);
    if (result.nextState === undefined || result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
    events.push(...result.events);
    return (server = result.nextState);
  };
  const step = (next: (game: GameState) => GameState) => (single = stepSpTable(single, next(single.game)));
  const rng = createSeededRng(`moves-${index}`);
  const base = { gameId: "g", requestId: "r" };
  const before: GameState[] = [];

  let state = send({ ...base, type: "CREATE_GAME", seed, numberOfRounds: rounds, ...(lightning ? { lightning } : {}), ...(eye ? { eye } : {}) });
  for (let turn = 1; state.coreState.phase !== "gameEnd"; turn += 1) {
    if (state.coreState.phase === "roundEnd") {
      const { currentRound } = state.coreState;
      state = send({ ...base, type: "START_NEXT_ROUND" });
      step((game) => startNextRound(game, currentRound === rounds ? [] : shuffleMultiplayerDominoSet(`${seed}:round:${currentRound + 1}`)));
      continue;
    }
    const turnId = `turn-${turn}`;
    state = send({ ...base, type: "START_TURN", turnId, now: 0 });
    const { playerId, phase } = state.currentTurn!;
    const press = hasEye && playerId === "1" && opened.at(-1)?.round !== single.game.currentRound ? pressAt(index, single.game) : null;
    if (press !== null) {
      state = send({ ...base, type: "OPEN_EYE", playerId, turnId, now: 0, target: press.seat, back: press.back });
      opened.push({ ...state.eye!.opened.at(-1)!, afterEvent: state.eventSeq });
      single = openEye(single, press);
    }
    if (phase === "bidding") {
      const bid = Math.floor(rng() * 4);
      state = send({ ...base, type: "SUBMIT_BID", playerId, turnId, now: 0, bid });
      step((game) => makeBid(game, bid));
      continue;
    }
    const allowed = legalMoves(state, playerId);
    const { tile, declaredNumber } = allowed[Math.floor(rng() * allowed.length)]!;
    if (playerId === "1") before.push(single.game);
    state = send({ ...base, type: "SUBMIT_MOVE", playerId, turnId, now: 0, tile, declaredNumber });
    step((game) => playTile(game, tile, declaredNumber).state);
    if (single.game.currentTrick.length === 4) step(completeTrick);
  }
  const steps = replaySteps(events, seed, rounds, lightning);
  const kept = eye && { teams: eye.teams, opened };
  return { single, server: reviewDecisions(steps, "1", kept), serverRounds: reviewRounds(steps, "1", kept), rounds, before };
}
