import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { openTile, type GameState, type LightningSetup } from "../../src";
import { SEATS, type Seat } from "../../src/classic";
import {
  applyCommand,
  createPlayerSnapshot,
  createPublicSnapshot,
  replayEvents,
  replaySteps,
  type MultiplayerGameState
} from "../../src/multiplayer";
import { playDominoPoker } from "../lightning/games";
import { create, EYE, playAgain } from "./eyeGames";

/** A game whose dealer of every round is named as it is created, and the games kept without that. */

const DEALERS = [2, 3, 0, 1, 2, 3, 0];
const ROUNDS = DEALERS.length;
const LIGHTNING: LightningSetup = { seed: "secret", seats: SEATS };
const TEN_GAMES = Array.from({ length: 10 }, (_unused, index) => `dealers-${index}`);

/** The first state of every round. */
const deals = (states: readonly MultiplayerGameState[]): readonly GameState[] =>
  states.map(({ coreState }) => coreState).filter((state, index, all) => state.phase === "bidding" && state.currentRound !== all[index - 1]?.currentRound);

const dealersOf = (states: readonly MultiplayerGameState[]): readonly number[] => deals(states).map(({ dealerIndex }) => dealerIndex);

/** What everybody at the table and who only watches is shown. */
const viewsOf = (state: MultiplayerGameState): readonly unknown[] => [
  createPublicSnapshot(state),
  ...state.players.map(({ playerId }) => createPlayerSnapshot(state, playerId))
];

describe("a game with named dealers", () => {
  it("each round is dealt by the seat named for it, whoever won the round before, and the next seat bids first", () => {
    let otherWinners = 0;
    for (const seed of TEN_GAMES) {
      const rounds = deals(playDominoPoker({ seed, numberOfRounds: ROUNDS, dealers: DEALERS }).states);
      expect(rounds.map(({ dealerIndex }) => dealerIndex)).toEqual(DEALERS);
      expect(rounds.map(({ currentPlayerIndex }) => currentPlayerIndex)).toEqual([3, 0, 1, 2, 3, 0, 1]);
      otherWinners += rounds.filter(({ dealerIndex, lastRoundWinnerIndex }) => lastRoundWinnerIndex !== undefined && lastRoundWinnerIndex !== dealerIndex).length;
    }
    // Without them the winner would have dealt, so the names decided these rounds.
    expect(otherWinners).toBeGreaterThan(30);
  });

  it("naming the seats that would have dealt anyway gives the same game, and nobody is told that they were named", () => {
    for (const seed of TEN_GAMES) {
      const usual = playDominoPoker({ seed, numberOfRounds: 4, lightning: LIGHTNING, humanSeatIndices: SEATS });
      const named = playDominoPoker({ seed, numberOfRounds: 4, lightning: LIGHTNING, humanSeatIndices: SEATS, dealers: dealersOf(usual.states) });
      expect(named.events).toStrictEqual(usual.events);
      expect(named.states.map(viewsOf)).toStrictEqual(usual.states.map(viewsOf));
    }
  });

  it("a game kept as text in the middle is dealt on by the seats named for it", () => {
    const { states } = playDominoPoker({ seed: "kept", numberOfRounds: ROUNDS, dealers: DEALERS });
    for (const state of states.filter(({ coreState }) => coreState.phase === "roundEnd" && coreState.currentRound < ROUNDS)) {
      const kept = JSON.parse(JSON.stringify(state)) as MultiplayerGameState;
      const { nextState } = applyCommand(kept, { type: "START_NEXT_ROUND", gameId: kept.gameId, requestId: "next" });
      expect(nextState?.coreState.dealerIndex).toBe(DEALERS[state.coreState.currentRound]);
    }
  });

  it.each(SEATS)("seat %i deals the first round when it is named first, in the seven rounds a game has by itself", (first) => {
    const { nextState } = create({ dealers: [first, ...DEALERS.slice(1)] });
    expect(nextState?.coreState).toMatchObject({ totalRounds: 7, dealerIndex: first, currentPlayerIndex: (first + 1) % 4 });
  });

  it.each([
    { why: "a round too few", options: { dealers: DEALERS.slice(1) }, says: "each of the 7 rounds" },
    { why: "a round too many", options: { dealers: [...DEALERS, 1] }, says: "each of the 7 rounds" },
    { why: "the number of rounds is another", options: { dealers: DEALERS, numberOfRounds: 3 }, says: "each of the 3 rounds" },
    { why: "no round at all", options: { dealers: [], numberOfRounds: 0 }, says: "Number of rounds must be" },
    { why: "nobody at all", options: { dealers: [] }, says: "each of the 7 rounds" },
    { why: "no such seat at the end", options: { dealers: [2, 3, 0, 1, 2, 3, 4] }, says: "a seat from 0 to 3. Received 4 for round 7." },
    { why: "no such seat at the start", options: { dealers: [-1, 3, 0], numberOfRounds: 3 }, says: "a seat from 0 to 3" },
    { why: "half a seat", options: { dealers: [2, 1.5, 0], numberOfRounds: 3 }, says: "a seat from 0 to 3" },
    { why: "a round without a name", options: { dealers: [2, null, 0] as unknown as number[], numberOfRounds: 3 }, says: "a seat from 0 to 3" },
    { why: "the first one is named twice", options: { dealers: DEALERS, dealerIndex: 2 }, says: "not both" }
  ])("is refused, and no game is made: $why", ({ options, says }) => {
    const { nextState, errors } = create(options);
    expect(nextState).toBeUndefined();
    expect(errors.map(({ code }) => code)).toEqual(["create_game_failed"]);
    expect(errors[0]!.message).toContain(says);
  });
});

describe("the replay of a game with named dealers", () => {
  it("is at every step what the game was, and ends in the same state, half of them with Lightning", () => {
    TEN_GAMES.forEach((seed, index) => {
      const lightning = index % 2 === 0 ? LIGHTNING : undefined;
      const { events, states } = playDominoPoker({ seed, numberOfRounds: ROUNDS, dealers: DEALERS, humanSeatIndices: SEATS, ...(lightning ? { lightning } : {}) });
      const steps = replaySteps(events, seed, ROUNDS, lightning, DEALERS);
      for (const { eventSeq, coreState } of states) expect(asPeople(steps[eventSeq]!.state)).toEqual(asPeople(coreState));
      expect(steps.at(-1)!.state.phase).toBe("gameEnd");
      expect(replayEvents(events, seed, ROUNDS, lightning, DEALERS)).toEqual(steps.at(-1)!.state);
    });
  });

  it("stops with an error where the dealers are missing or others, and never tells of another game", () => {
    for (const seed of TEN_GAMES) {
      const { events, states } = playDominoPoker({ seed, numberOfRounds: ROUNDS, dealers: DEALERS });
      expect(deals(states).some(({ dealerIndex, lastRoundWinnerIndex }) => lastRoundWinnerIndex !== undefined && lastRoundWinnerIndex !== dealerIndex)).toBe(true);
      expect(() => replaySteps(events, seed, ROUNDS)).toThrow("Replay BID_ACCEPTED expected current player");
      expect(() => replaySteps(events, seed, ROUNDS, undefined, [...DEALERS.slice(0, -1), 1])).toThrow("Replay BID_ACCEPTED expected current player");
      expect(() => replaySteps(events, seed, ROUNDS, undefined, DEALERS.slice(1))).toThrow("each of the 7 rounds");
    }
  });

  it("with Crystal Eye in use it is the same as without", () => {
    const options = { seed: "dealers-and-eye", numberOfRounds: ROUNDS, dealers: DEALERS, lightning: LIGHTNING };
    const { events, end } = playAgain({ ...options, eye: EYE }, pressWhenAllowed);
    expect(end.eye!.opened.length).toBeGreaterThan(10);
    expect(events).toEqual(playDominoPoker({ ...options, humanSeatIndices: SEATS }).events);
    expect(asPeople(replayEvents(events, options.seed, ROUNDS, LIGHTNING, DEALERS))).toEqual(asPeople(end.coreState));
  });
});

/**
 * Games kept before dealers could be named. Those without Crystal Eye are held by `eyeUnchanged.test.ts`; these were
 * recorded from the code of that time (commit 2a388c28) with the Eye in use.
 */
describe("a game kept without dealers", () => {
  it("ten games with Lightning and Crystal Eye keep their states, events, views and replays", () => {
    const games = TEN_GAMES.map((seed) => {
      const states: MultiplayerGameState[] = [];
      const { events, end } = playAgain({ seed, numberOfRounds: 3, lightning: LIGHTNING, eye: EYE }, (state) => {
        states.push(state, pressWhenAllowed(state));
        return states.at(-1)!;
      });
      return { states, events, views: states.map(viewsOf), replay: replaySteps(events, seed, 3, LIGHTNING), opened: end.eye!.opened };
    });
    expect({
      opened: games.flatMap(({ opened }) => opened).length,
      events: games.flatMap(({ events }) => events).length,
      states: fingerprint(games.map(({ states }) => states)),
      told: fingerprint(games.map(({ events }) => events)),
      seen: fingerprint(games.map(({ views }) => views)),
      replayed: fingerprint(games.map(({ replay }) => replay))
    }).toEqual({
      opened: 90,
      events: 2392,
      states: "68cd37d12831e04c",
      told: "1b0f5731fb680871",
      seen: "9d542728b4a93b8e",
      replayed: "89435874a6e2b221"
    });
  });
});

/** A replay is not told who is a bot. */
function asPeople(state: GameState): GameState {
  return { ...state, players: state.players.map((player) => ({ ...player, isAI: false, playerType: "human" })) };
}

/** Whoever's turn runs presses the first back of the seat after the next, if the rule lets them. */
function pressWhenAllowed(state: MultiplayerGameState): MultiplayerGameState {
  if (state.currentTurn === undefined) return state;
  const seat = state.coreState.currentPlayerIndex as Seat;
  const answer = openTile(state, seat, ((seat + 2) % 4) as Seat, 0);
  return answer.ok ? { ...state, eye: answer.eye } : state;
}

/** A key holding `undefined` counts too: it would not show in plain JSON. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value, (_key, held: unknown) => (held === undefined ? "<undefined>" : held));
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
