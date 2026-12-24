import { describe, expect, it } from "vitest";

import {
  applyCommand,
  classicPlayerSnapshot,
  fives,
  playText,
  playerSnapshot,
  readRecord,
  replayClassic,
  replayMatch,
  startClassicMatch,
  startMatch,
  type MatchEvent,
  type MatchState
} from "../../src/classic";
import { playClassic } from "../lightning/games";

function started(setup: unknown): { readonly state: MatchState; readonly events: readonly MatchEvent[] } {
  const start = startMatch(setup);
  if (!start.ok) throw new Error(start.errors[0]?.message);
  return { state: start.state, events: start.events };
}

/** A whole All Fives match through the door, with choices that differ from turn to turn. */
function playFives(setup: { readonly seed: string; readonly target: number }) {
  let { state, events } = started({ ...setup, rules: "fives" });
  const commands: unknown[] = [];
  let text = "";
  while (state.phase.kind !== "matchOver") {
    let command: unknown = { type: "NEXT_ROUND" };
    if (state.phase.kind === "playing") {
      if (!("laid" in state.phase)) throw new Error("expected an All Fives table");
      const { hands, laid, turn } = state.phase;
      const legal = fives.legalPlays(hands[turn], laid);
      const play = legal[(state.turnId * 7) % legal.length]!;
      command = { type: "PLAY", seat: turn, turnId: state.turnId, ...play };
      text += playText(play);
    }
    const result = applyCommand(state, command);
    expect(result.errors).toEqual([]);
    commands.push(command);
    state = result.state;
    events = [...events, ...result.events];
  }
  return { state, events, commands, text, place: state.phase.standings.indexOf(0) + 1 };
}

const SETUP = { seed: "door", target: 150 };

describe("a Classic match through the door", () => {
  it.each([
    ["without rules", {}],
    ["with Classic's rules", { rules: "classic" }]
  ])("%s is Classic, move for move", (_, rules) => {
    const lightning = { seed: "door:lightning", seats: [0, 2] };
    const setup = { ...SETUP, lightning };
    const played = playClassic(setup);
    let { state, events } = started({ ...setup, ...rules });
    expect({ state, events }).toEqual({ state: played.steps[0]!.state, events: played.steps[0]!.events });
    played.commands.forEach((command, index) => {
      ({ state, events } = applyCommand(state, command));
      expect({ state, events }).toEqual(played.steps[index + 1]);
    });
    expect(state).toMatchObject({ rules: "classic", phase: { kind: "matchOver" } });
    expect(replayMatch({ ...setup, ...rules }, played.commands)).toEqual(replayClassic(setup, played.commands));
  });

  /** Played and written down by the version before All Fives; it is never to be written anew. */
  it("reads a match recorded before there were rules to name", () => {
    const text =
      "36L26R12R03L01R05R35R34R24R06L02R16L13L04R44R33L23L45R22L25L56R15L11L46R35L13L16L26L02L06L66L56L05R15L00R14L24L01R12L11R";
    expect(readRecord({ seed: "stored-2", target: 50 }, text)).toEqual({ ok: true, place: 2, points: 15, botPlays: 29 });
  });

  it("knows no side arms, neither in a command nor in a record", () => {
    const { state } = started(SETUP);
    if (state.phase.kind !== "playing") throw new Error("expected a round");
    const { turn: seat, hands } = state.phase;
    for (const end of ["up", "down"]) {
      const refused = applyCommand(state, { type: "PLAY", seat, turnId: state.turnId, tile: hands[seat][0], end });
      expect(refused).toMatchObject({ events: [], errors: [{ code: "invalid_command" }] });
      expect(refused.state).toBe(state);
    }
    expect(readRecord(SETUP, "66U")).toEqual({ ok: false, why: "illegal_play" });
  });
});

describe("an All Fives match through the door", () => {
  const match = playFives(SETUP);

  it("comes back from its commands", () => {
    expect(replayMatch({ ...SETUP, rules: "fives" }, match.commands)).toEqual({ ok: true, state: match.state, events: match.events });
  });

  it("comes back from its record, which names all four arms", () => {
    const signs = new Set(match.text.replace(/\d/g, ""));
    expect(signs).toEqual(new Set("LRUD"));
    const botPlays = match.commands.filter((command) => /"seat":[123]/.test(JSON.stringify(command))).length;
    expect(readRecord({ ...SETUP, rules: "fives" }, match.text)).toEqual({ ok: true, place: match.place, points: match.state.totals[0], botPlays });
    expect(readRecord(SETUP, match.text)).toEqual({ ok: false, why: "illegal_play" });
  });

  it("stops its replay at the first command the game would have refused", () => {
    const [first, ...rest] = match.commands;
    expect(replayMatch({ ...SETUP, rules: "fives" }, [first, first, ...rest])).toMatchObject({
      ok: false,
      errors: [{ message: expect.stringMatching(/^Command 1: /) }]
    });
  });
});

it("shows a seat the table of its own game", () => {
  const classic = started(SETUP).state;
  const allFives = started({ ...SETUP, rules: "fives" }).state;
  expect(playerSnapshot(classic, 1)).toMatchObject({ rules: "classic", seat: 1, phase: { line: { first: 0 } } });
  expect(playerSnapshot(allFives, 2)).toMatchObject({ rules: "fives", seat: 2, phase: { laid: [] } });
  if (classic.rules !== "classic") throw new Error("expected Classic");
  expect(playerSnapshot(classic, 1)).toEqual(classicPlayerSnapshot(classic, 1));
});

it("does not start a game it does not know, nor All Fives by Classic's own name", () => {
  for (const rules of ["muggins", null, 5]) {
    expect(startMatch({ ...SETUP, rules })).toMatchObject({ ok: false, errors: [{ code: "invalid_setup" }] });
  }
  expect(startMatch({ rules: "fives", seed: "", target: 150 })).toMatchObject({ ok: false, errors: [{ code: "invalid_setup" }] });
  expect(startClassicMatch({ ...SETUP, rules: "fives" })).toMatchObject({ ok: false, errors: [{ code: "invalid_setup" }] });
});
