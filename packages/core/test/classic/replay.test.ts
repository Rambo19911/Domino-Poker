import { describe, expect, it } from "vitest";

import { applyClassicCommand, legalPlays, replayClassic, startClassicMatch, type ClassicState } from "../../src/classic";

/**
 * `replayClassic(setup, commands)` atjauno spēli no sēklas, mērķa un pieņemtajām komandām
 * (strīdiem un `classic_matches.moves`). Pilna salīdzināšana ar 10 000 spēlēm ir invariantu testā.
 */

function playFirstLegal(state: ClassicState): { state: ClassicState; command: unknown } {
  if (state.phase.kind === "roundOver") {
    const command = { type: "NEXT_ROUND" };
    return { state: applyClassicCommand(state, command).state, command };
  }
  if (state.phase.kind !== "playing") throw new Error("match is over");
  const [first] = legalPlays(state.phase.hands[state.phase.turn], state.phase.line);
  const command = { type: "PLAY", seat: state.phase.turn, turnId: state.turnId, tile: first!.tile, end: first!.end };
  return { state: applyClassicCommand(state, command).state, command };
}

describe("replayClassic", () => {
  it("rebuilds the same state and the same events from the seed, the target and the commands", () => {
    const started = startClassicMatch({ seed: "replay-1", target: 50 });
    if (!started.ok) throw new Error("expected start");
    let state = started.state;
    const commands: unknown[] = [];
    for (let i = 0; i < 40 && state.phase.kind !== "matchOver"; i += 1) {
      const next = playFirstLegal(state);
      state = next.state;
      commands.push(next.command);
    }

    const replayed = replayClassic({ seed: "replay-1", target: 50 }, commands);
    expect(replayed.ok && replayed.state).toEqual(state);
  });

  it("with no commands gives the opening state and its events", () => {
    expect(replayClassic({ seed: "replay-2", target: 100 }, [])).toEqual(
      startClassicMatch({ seed: "replay-2", target: 100 })
    );
  });

  it("refuses an invalid setup with invalid_setup", () => {
    const result = replayClassic({ seed: "", target: 100 }, []);
    expect(result.ok ? [] : result.errors.map((e) => e.code)).toEqual(["invalid_setup"]);
  });

  it("stops at the first command the live game would have refused and names its position", () => {
    const started = startClassicMatch({ seed: "replay-3", target: 100 });
    if (!started.ok) throw new Error("expected start");
    const good = playFirstLegal(started.state).command;
    const result = replayClassic({ seed: "replay-3", target: 100 }, [good, { type: "NEXT_ROUND" }, good]);

    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.errors).toEqual([
      { code: "wrong_phase", message: "Command 1: NEXT_ROUND is only allowed between rounds." }
    ]);
  });
});
