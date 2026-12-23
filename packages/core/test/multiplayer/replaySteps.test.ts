import { describe, expect, it } from "vitest";

import type { GameState, LightningSetup } from "../../src";
import { replayEvents, replaySteps } from "../../src/multiplayer";
import { playDominoPoker } from "../lightning/games";

const LIGHTNING: LightningSetup = { seed: "secret", seats: [0, 1, 2, 3] };
const HUMANS = [0, 1, 2, 3];

/** A replay is not told who is a bot, and nothing in the rules asks it. */
const plain = (state: GameState): string => JSON.stringify(state.players.map((player) => ({ ...player, isAI: false, playerType: "human" }))) + JSON.stringify({ ...state, players: [] });

describe("every step of a replay", () => {
  it("is what the real game was at that moment, in a hundred random games, half of them with Lightning", () => {
    let reveals = 0;
    for (let index = 0; index < 100; index += 1) {
      const seed = `game-${index}`;
      const lightning = index % 2 === 0 ? LIGHTNING : undefined;
      const rounds = 1 + (index % 3);
      const { steps: real } = playDominoPoker({ seed, numberOfRounds: rounds, humanSeatIndices: HUMANS, ...(lightning ? { lightning } : {}) });
      const steps = replaySteps(real.flatMap(({ events }) => events), seed, rounds, lightning);
      for (const { state } of real) {
        const step = steps[state.eventSeq]!;
        expect(step.event?.eventSeq ?? 0).toBe(state.eventSeq);
        expect(plain(step.state)).toBe(plain(state.coreState));
        expect(step.revealed).toEqual(state.lightning?.revealed ?? []);
        reveals += step.revealed.length;
      }
      expect(steps.at(-1)!.state.phase).toBe("gameEnd");
    }
    expect(reveals).toBeGreaterThan(100);
  });

  it("begins with the game as it was dealt, before any event, and ends where the replay does", () => {
    const { events, states } = playDominoPoker({ seed: "ends", humanSeatIndices: HUMANS });
    expect(replaySteps([], "ends", 2)).toEqual([{ state: replayEvents([], "ends", 2), revealed: [] }]);
    expect(plain(replaySteps([], "ends", 2)[0].state)).toBe(plain(states[0]!.coreState));
    expect(replayEvents(events, "ends", 2)).toEqual(replaySteps(events, "ends", 2).at(-1)!.state);
  });
});
