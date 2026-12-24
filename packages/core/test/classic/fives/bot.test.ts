import { describe, expect, it } from "vitest";
import { applyCommand, chooseMove, fives, type Hands, type PassedOn, type Pip, type Seat, type Tile } from "../../../src/classic";
import { possibleHands } from "../../../src/classic/fives/hardBot";
import { createSeededRng } from "../../../src/multiplayer/determinism";
import { botViewOf, winsOf } from "./bots";
import { phaseOf, started, tableOf, taken, tile, type GoldenPlay } from "./fixtures";

const noDice = (): number => {
  throw new Error("no randomness expected here");
};
const said = ({ tile: { side1, side2 }, end }: fives.FivesPlay): string => `${side1}-${side2} ${end}`;
const key = ({ side1, side2 }: Tile): string => [side1, side2].sort().join("-");

/** A round in its middle with seat 0 to play. Hands are written "1-2 3-4", and `passed` says on which numbers a seat passed. */
function middle(hands: readonly string[], line: readonly GoldenPlay[], passed: readonly (readonly number[])[] = [], turn: Seat = 0): fives.FivesState {
  const { state } = started({ seed: "middle", target: 150 });
  const held = hands.map((hand) => hand.split(" ").map(tile)) as unknown as Hands;
  const pips: readonly Pip[] = [0, 1, 2, 3, 4, 5, 6];
  const passedOn = hands.map((_, seat) => pips.map((pip) => passed[seat]?.includes(pip) ?? false)) as unknown as PassedOn;
  return { ...state, phase: { ...phaseOf(state), hands: held, laid: tableOf(line), turn, passedOn } };
}

const normalAt = (hand: string, line: readonly GoldenPlay[]) => said(chooseMove(botViewOf(middle([hand, "3-3", "3-5", "0-0"], line)), "normal", noDice));

it("normal wins more than 75 % of 400 matches against three easy", () => {
  expect(winsOf("normal", "easy", 400) / 400).toBeGreaterThan(0.75);
});

describe("the clock", () => {
  it("plays what normal would play for the seat, turn after turn", () => {
    let { state } = started({ seed: "clock", target: 150 });
    while (state.phase.kind === "playing") {
      const { turn: seat } = state.phase;
      const play = chooseMove(botViewOf(state), "normal", noDice);
      const step = taken(state, { type: "TIMEOUT", seat, turnId: state.turnId });
      expect(step.events[0]).toMatchObject({ type: "PLAYED", seat, ...play, source: "timeout" });
      state = step.state;
    }
  });

  it("is refused where no match can come to: a turn without a legal play", () => {
    const state = middle(["1-2", "3-3", "3-5", "0-0"], [["6-4", null]]);
    const result = applyCommand(state, { type: "TIMEOUT", seat: 0, turnId: state.turnId });
    expect(result).toMatchObject({ events: [], errors: [{ code: "no_legal_play" }] });
    expect(result.state).toBe(state);
  });
});

describe("what a bot sees", () => {
  const line: readonly GoldenPlay[] = [["6-4", null], ["4-1", "right"]];
  const state = middle(["6-1 2-2", "6-6 5-5", "0-0", "0-3 2-5"], line, [[], [], [6, 1]]);

  it("is its own hand, the table, how many tiles the others hold, who passed on what, and its legal plays", () => {
    expect(botViewOf(state)).toEqual({
      seat: 0,
      hand: [tile("6-1"), tile("2-2")],
      handCounts: [2, 2, 1, 2],
      laid: tableOf(line),
      passedOn: phaseOf(state).passedOn,
      plays: [{ tile: tile("6-1"), end: "left" }, { tile: tile("6-1"), end: "right" }]
    });
  });

  it("is the same whoever of the others holds which tile", () => {
    const swapped = middle(["6-1 2-2", "0-0 0-3", "2-5", "6-6 5-5"], line, [[], [], [6, 1]]);
    expect(botViewOf(swapped)).toEqual(botViewOf(state));
  });

  it("is nothing for a seat that is not to play, and nothing between rounds", () => {
    const viewOf = (of: fives.FivesState, seat: Seat) => fives.fivesBotView(fives.fivesPlayerSnapshot(of, seat));
    // Seat 1 holds 6-6, which fits, but it is not its turn.
    expect(viewOf(state, 1)).toBeUndefined();
    const last = middle(["6-1", "3-3", "0-0", "2-5"], line);
    expect(viewOf(taken(last, { type: "TIMEOUT", seat: 0, turnId: last.turnId }).state, 0)).toBeUndefined();
  });
});

describe("normal", () => {
  // The ends are 6 on the left and 4 on the right.
  const line: readonly GoldenPlay[] = [["6-4", null]];

  it.each([
    ["points before weight: 1 and 4 make 5", "6-6 6-1 2-3", "6-1 left"],
    ["the heavier of two tiles that score nothing", "4-0 6-5 1-2", "6-5 left"],
    ["a double before a heavier tile", "6-2 4-4 4-6 2-0", "4-4 right"],
    ["of equal tiles the one that leaves more different numbers", "6-0 4-2 2-2", "4-2 right"]
  ])("plays %s", (_, hand, play) => {
    expect(normalAt(hand, line)).toBe(play);
  });

  it("plays the first of equal plays", () => {
    expect(normalAt("4-1 6-6", [["4-0", null], ["0-3", "right"], ["3-4", "right"]])).toBe("4-1 left");
  });
});

it("easy plays any of its legal plays, each for an equal share of the dice", () => {
  const view = botViewOf(middle(["6-1 4-4 6-4", "3-3", "3-5", "0-0"], [["6-0", null], ["0-4", "right"]]));
  const { plays } = view;
  expect(plays).toHaveLength(4);
  plays.forEach((play, index) => {
    for (const dice of [index / 4, (index + 0.99) / 4]) expect(chooseMove(view, "easy", () => dice)).toEqual(play);
  });
});

describe("one play of each kind", () => {
  const kinds = (hand: string, line: readonly GoldenPlay[]) => {
    const laid = tableOf(line);
    return fives.choicesOf(fives.legalPlays(hand.split(" ").map(tile), laid), laid).map(said);
  };

  it("asks nothing when both ways leave the same ends", () => {
    expect(kinds("4-1 4-2", [["4-0", null], ["0-3", "right"], ["3-4", "right"]])).toEqual(["4-1 left", "4-2 left"]);
  });

  it("keeps two ways apart when the ends look alike but only one opens the side arms", () => {
    // On the right 0-0 is the spinner; on the left the end is a 0 too, and both count nothing.
    expect(kinds("0-3", [["1-0", null], ["0-0", "right"], ["1-2", "left"], ["2-0", "left"]])).toEqual(["0-3 left", "0-3 right"]);
  });
});

describe("the deals hard thinks about", () => {
  it("give every unseen tile to one of the others, as many as each holds and none with a number the seat passed on", () => {
    const state = middle(
      ["0-0 1-2 3-3 5-6 0-5", "1-1 2-2 3-5 0-3 1-3 0-2", "0-1 2-6 4-4 4-6 6-6", "2-4 3-4 1-4 2-5 5-5 1-6"],
      [["4-0", null], ["0-6", "right"], ["4-5", "left"], ["5-1", "left"], ["6-3", "right"], ["3-2", "right"]],
      [[], [4, 6], [], [0]]
    );
    const view = botViewOf(state);
    const rng = createSeededRng("deals");
    const holdersOf11 = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const hands = possibleHands(view, rng)!;
      expect(hands[0]).toEqual(view.hand);
      expect(hands.map((hand) => hand.length)).toEqual(view.handCounts);
      expect(hands.flat().map(key).sort()).toEqual(phaseOf(state).hands.flat().map(key).sort());
      expect(hands[1].some(({ side1, side2 }) => [4, 6].some((pip) => pip === side1 || pip === side2))).toBe(false);
      expect(hands[3].some(({ side1, side2 }) => side1 === 0 || side2 === 0)).toBe(false);
      holdersOf11.add(hands.findIndex((hand) => hand.some((one) => key(one) === "1-1")));
    }
    expect([...holdersOf11].sort()).toEqual([1, 2, 3]);
  });
});

describe("hard", () => {
  it("does not think when there is one choice", () => {
    const view = botViewOf(middle(["4-1 6-6", "1-1", "2-2", "5-5"], [["4-0", null], ["0-3", "right"], ["3-4", "right"]]));
    expect(said(chooseMove(view, "hard", noDice))).toBe("4-1 left");
  });

  // Both are from real matches, and few enough tiles are out that every seed comes to the same.
  it.each<[string, readonly string[], Seat, readonly GoldenPlay[], string, string]>([
    [
      "leaves a heavier tile for later",
      ["0-3", "0-1 0-2", "3-5", "3-3"],
      1,
      [["5-5", null], ["4-5", "left"], ["1-5", "right"], ["0-5", "up"], ["1-6", "right"], ["4-4", "left"], ["0-6", "up"], ["6-6", "right"], ["2-4", "left"], ["2-6", "right"], ["1-2", "left"], ["5-6", "down"], ["2-2", "right"], ["4-6", "up"], ["1-1", "left"], ["0-4", "up"], ["3-6", "down"], ["3-4", "down"], ["1-3", "left"], ["0-0", "up"], ["2-3", "left"], ["2-5", "left"], ["1-4", "down"]],
      "0-2 right",
      "0-1 up"
    ],
    [
      "plays the same tile at another end",
      ["1-4 0-3", "0-1 0-2", "3-5", "2-5 3-3"],
      3,
      [["5-5", null], ["4-5", "left"], ["1-5", "right"], ["0-5", "up"], ["1-6", "right"], ["4-4", "left"], ["0-6", "up"], ["6-6", "right"], ["2-4", "left"], ["2-6", "right"], ["1-2", "left"], ["5-6", "down"], ["2-2", "right"], ["4-6", "up"], ["1-1", "left"], ["0-4", "up"], ["3-6", "down"], ["3-4", "down"], ["1-3", "left"], ["0-0", "up"], ["2-3", "left"]],
      "2-5 left",
      "2-5 right"
    ]
  ])("looks further than normal: %s", (_, hands, seat, line, normal, hard) => {
    const view = botViewOf(middle(hands, line, [], seat));
    expect(said(chooseMove(view, "normal", noDice))).toBe(normal);
    for (const seed of ["a", "b", "c", "d", "e"]) {
      expect(said(chooseMove(view, "hard", createSeededRng(seed)))).toBe(hard);
    }
  });

  it("thinks with the dice it is given: the same seed, the same move", () => {
    // Two plays are about as good here, so other dice may choose the other one.
    const line: readonly GoldenPlay[] = [["0-5", null], ["2-5", "right"], ["2-4", "right"], ["0-6", "left"], ["6-6", "left"], ["3-4", "right"], ["4-6", "left"], ["1-3", "right"], ["5-6", "up"], ["1-6", "right"], ["4-4", "left"], ["1-5", "up"], ["0-4", "left"], ["2-6", "right"], ["3-6", "down"], ["1-2", "right"], ["0-0", "left"], ["3-3", "down"], ["3-5", "down"], ["1-4", "right"], ["0-3", "left"], ["0-1", "up"]];
    const view = botViewOf(middle(["5-5 1-1", "0-2", "2-2", "2-3 4-5"], line, [], 3));
    const moves = () => Array.from({ length: 20 }, (_, seed) => said(chooseMove(view, "hard", createSeededRng(`dice ${seed}`))));
    const first = moves();
    expect(new Set(first)).toEqual(new Set(["2-3 left", "4-5 down"]));
    expect(moves()).toEqual(first);
  });

  it("plays like normal on a view no match can give, where no deal fits", () => {
    // 6-4 is worth the same on both sides, and the first one is played.
    const view = botViewOf(middle(["2-3 6-4", "3-3", "3-5", "0-0"], [["6-0", null], ["0-4", "right"]], [[], [0, 1, 2, 3, 4, 5, 6]]));
    expect(possibleHands(view, createSeededRng("none"))).toBeUndefined();
    expect(said(chooseMove(view, "normal", noDice))).toBe("6-4 left");
    expect(said(chooseMove(view, "hard", createSeededRng("none")))).toBe("6-4 left");
  });
});
