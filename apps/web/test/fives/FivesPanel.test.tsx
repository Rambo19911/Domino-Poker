// @vitest-environment happy-dom
import type { fives, Pip, Seat } from "@domino-poker/core/classic";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MatchResult, TableContent } from "../../components/classic/ClassicTable";
import { spSeats } from "../../lib/classic/spView";
import { FIVES_DESKTOP } from "../../lib/classic/tableLayout";
import { classicTexts } from "../../lib/classic/texts";
import type { FivesScene, FivesVerdict } from "../../lib/fives/scene";
import { PLAIN_BOTS } from "../../lib/seatLooks";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { tile } from "../classic/fixtures";

/** The points beside an All Fives table, and the ends of its rounds and its match, as the player sees them. */

afterEach(cleanup);

const laid = (arm: fives.Arm | null, near: number, far: number, seat: Seat): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat });
/** 5 + 5 = 10, 1 + 10 = 11, 1 + 4 = 5, and 1 + 4 + 0 = 5. */
const PLAYED = [laid(null, 5, 5, 2), laid("left", 5, 1, 3), laid("right", 5, 4, 0), laid("up", 5, 0, 1)];

const ROUNDS: FivesScene["history"] = [
  { round: 1, points: [30, 45, 10, 5], seat: 1 },
  { round: 2, points: [10, 0, 55, 20], seat: null }
];
const OUT: FivesVerdict = { kind: "out", winner: 1, gain: 20, pips: [5, 0, 9, 7], addends: [5, 9, 7] };
const REACHED: FivesVerdict = { kind: "target", winner: 2, gain: 10, pips: [5, 6, 9, 7], addends: [0, 10] };
const HAND = [tile(2, 3)];

function show(part: Partial<FivesScene> = {}, tiles: readonly fives.LaidTile[] = PLAYED) {
  const open = part.verdict !== undefined;
  const scene: FivesScene = {
    view: { laid: tiles, hands: open ? [HAND, [], HAND, HAND] : [HAND, 5, 6, 4], open, turn: open ? null : 0, passing: null },
    seats: spSeats({ name: "Marta", avatarUrl: null, title: null }, PLAIN_BOTS),
    self: true,
    round: 3,
    target: 150,
    totals: [45, 50, 75, 25],
    verdict: null,
    history: ROUNDS,
    hand: { playable: [], myTurn: false, picked: null },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: [] },
    ...part
  };
  return render(
    <TableContent scene={scene} at={FIVES_DESKTOP} t={classicTexts("en")} locale="en" phone={false} emblem={tableEmblem("/mark.webp")} onTap={() => undefined} onEnd={() => undefined} onNext={() => undefined} />
  ).container;
}

const panel = () => screen.getByRole("complementary", { name: "Points so far" });
/** Each seat's row: the points just won and the total. */
const rows = () => [...panel().querySelectorAll(".classicRow")].map((row) => [row.querySelector("em")!.textContent, row.querySelector("b")!.textContent]);
const scored = () => [...panel().querySelectorAll("li")].map((line) => [...line.children].map((one) => one.textContent));
const rounds = () => within(panel()).getAllByRole("row").map((row) => [...row.children].map((one) => one.textContent));

describe("the panel of All Fives", () => {
  it("says the round, the target and every seat's points, with bars to the target", () => {
    show();
    expect(panel().querySelector("header")!.textContent).toBe("Round 3first to 150");
    expect([...panel().querySelectorAll(".classicRowName")].map((name) => name.textContent)).toEqual(["Marta", "AI 1", "AI 2", "AI 3"]);
    expect(rows()).toEqual([["", "45"], ["", "50"], ["", "75"], ["", "25"]]);
    expect([...panel().querySelectorAll<HTMLElement>(".classicBar i")].map((bar) => bar.style.width)).toEqual(["30%", `${(50 / 150) * 100}%`, "50%", `${(25 / 150) * 100}%`]);
  });

  it("marks the seat whose turn it is", () => {
    show();
    expect([...panel().querySelectorAll<HTMLElement>(".classicRow.turn")].map((row) => row.dataset.seat)).toEqual(["0"]);
  });

  it("goes down no further than its place, and the keyboard reaches the lists that scroll in it", () => {
    show();
    const { y, bottom } = FIVES_DESKTOP.panel;
    expect(panel().style.maxHeight).toBe(`${bottom - y}px`);
    expect(within(panel()).getByRole("group", { name: "Scored this round Rounds so far" }).tabIndex).toBe(0);
  });

  it("ends a bar at the target, which the points may pass", () => {
    show({ totals: [175, 0, 0, 0] });
    expect(panel().querySelector<HTMLElement>(".classicBar i")!.style.width).toBe("100%");
  });

  it("lists the plays of the round that scored, the newest first, each with its addition", () => {
    show();
    expect(within(panel()).getByText("Scored this round")).toBeTruthy();
    expect(scored()).toEqual([
      ["AI 1", "1 + 4 + 0 = 5", "+5"],
      ["Marta", "1 + 4 = 5", "+5"],
      ["AI 2", "5 + 5 = 10", "+10"]
    ]);
  });

  it("keeps to the five newest of them", () => {
    // Seven of these eight score: all but the second.
    const more = [...PLAYED, laid("down", 5, 0, 2), laid("up", 0, 0, 3), laid("down", 0, 5, 0), laid("down", 5, 5, 1)];
    show({}, more);
    expect(scored().map(([name]) => name)).toEqual(["AI 1", "Marta", "AI 3", "AI 2", "AI 1"]);
  });

  it("has neither list before there is something in it", () => {
    show({ history: [] }, PLAYED.slice(0, 0));
    expect(within(panel()).queryByText("Scored this round")).toBeNull();
    expect(within(panel()).queryByText("Rounds so far")).toBeNull();
    // Nothing for the keyboard to stop at either.
    expect(within(panel()).queryByRole("group")).toBeNull();
  });

  it("lists what every seat got in each round, the newest first, with its winner marked", () => {
    show();
    expect(rounds()).toEqual([
      ["", "Marta", "AI 1", "AI 2", "AI 3"],
      ["2", "10", "0", "55", "20"],
      ["1", "30", "45", "10", "5"]
    ]);
    expect([...panel().querySelectorAll(".won")].map((one) => one.textContent)).toEqual(["45"]);
    expect(panel().querySelector(".now")).toBeNull();
  });
});

describe("a round's end", () => {
  it("gives the hands' points to the winner in the panel, on the seat and in the result, and marks the round", () => {
    const table = show({ verdict: OUT, history: [...ROUNDS, { round: 3, points: [5, 25, 10, 0], seat: 1 }] });
    expect(rows().map(([gain]) => gain)).toEqual(["", "+20", "", ""]);
    expect([...table.querySelectorAll(".classicChip")].map((chip) => chip.textContent)).toEqual(["+20", "9", "7", "5"]);
    expect(table.querySelector(".classicGain")!.textContent).toBe("+20");
    expect(table.querySelector(".classicSum")!.textContent).toBe("5 + 9 + 7 = 21, rounded to 20");
    expect([...panel().querySelectorAll(".now th")].map((round) => round.textContent)).toEqual(["3"]);
    expect(screen.getByRole("button", { name: "Next round" })).toBeTruthy();
  });

  it("gives nobody anything when the lowest hand is shared", () => {
    const table = show({ verdict: { kind: "blockedTie", pips: [5, 5, 9, 7], tied: [0, 1], lowest: 5 } });
    expect(rows().map(([gain]) => gain)).toEqual(["", "", "", ""]);
    expect(table.querySelector(".classicGain")).toBeNull();
    expect(table.querySelector(".classicVerdict p")!.textContent).toBe("Nobody can play. The lowest hand is shared: Marta and AI 1 with 5. No points for the hands.");
  });

  it("shows the points of the play that reached the target", () => {
    const table = show({ verdict: REACHED, lastRound: true });
    expect(screen.getByRole("heading", { name: "AI 2 reached 150" })).toBeTruthy();
    expect(rows().map(([gain]) => gain)).toEqual(["", "", "+10", ""]);
    expect([...table.querySelectorAll(".classicChip")].map((chip) => chip.textContent)).toEqual(["6", "+10", "7", "5"]);
    expect(table.querySelector(".classicGain")!.textContent).toBe("+10");
    expect(screen.getByRole("button", { name: "See the result" })).toBeTruthy();
  });
});

it("a long title of a round's end is written smaller, a short one is not", () => {
  const isLong = (name: string) => {
    const [me, ...bots] = spSeats({ name: "Marta", avatarUrl: null, title: null }, PLAIN_BOTS);
    const table = show({ verdict: REACHED, seats: [me, bots[0], { ...bots[1], person: { ...bots[1].person, name } }, bots[2]] });
    const { classList } = table.querySelector(".classicVerdict")!;
    cleanup();
    return classList.contains("long");
  };
  // " reached 150" is 12 letters.
  expect(isLong("Maximili")).toBe(false);
  expect(isLong("Maximilia")).toBe(true);
});

it("the match's result says who won and that they reached the target", () => {
  const standings = [
    { place: 1, seat: 0, total: 155 },
    { place: 2, seat: 2, total: 75 }
  ] as const;
  const who = { names: ["Marta", "AI 1", "AI 2", "AI 3"], self: true } as const;
  render(<MatchResult standings={standings} who={who} t={classicTexts("en")} asking={false} reached="You reached 150" onPlayAgain={() => undefined} onLeave={() => undefined} />);
  const result = within(screen.getByRole("dialog", { name: "Game over" }));
  expect(result.getByText("You win!")).toBeTruthy();
  expect(result.getByText("You reached 150")).toBeTruthy();
});
