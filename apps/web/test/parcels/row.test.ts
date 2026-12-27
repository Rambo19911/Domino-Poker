import { describe, expect, it } from "vitest";

import { arrived, dealt, EMPTY_ROW, filled, leaves, left, onTheWay, over, paid, placesIn, pressed, seatsOf, type Row } from "../../lib/parcels/row";
import type { WaitingReward } from "../../lib/parcels/waiting";

const daily = (turn: number): WaitingReward => ({ id: `day${turn}`, of: "daily", kind: "small", coins: 2_000 * turn, turn });
const club: WaitingReward = { id: "club", of: "weekly", kind: "club", coins: 40_000 };
const casket: WaitingReward = { id: "casket", of: "boss", kind: "casket", coins: 400_000 };
const rowOf = (...waiting: readonly WaitingReward[]): Row => filled(EMPTY_ROW, waiting);

/** Which box holds what, in the order they stand in. */
const held = ({ boxes }: Row): readonly string[] => boxes.map(({ nth, reward, is }) => `${nth} ${reward.id}${is === "standing" ? "" : ` ${is}`}`);
/** What the server says once a box is paid: the reward is no longer there. */
const paidOut = (row: Row, nth: number, coins: number): Row => {
  const { reward } = row.boxes.find((box) => box.nth === nth)!;
  const next = paid(row, nth, coins);
  return filled(next, next.waiting.filter(({ id }) => id !== reward.id));
};

describe("the row", () => {
  it("has a box for each reward, and keeps those boxes when the same is said again", () => {
    const row = rowOf(daily(1), daily(2), club);
    expect(held(row)).toEqual(["1 day1", "2 day2", "3 club"]);
    expect(filled(row, [daily(1), daily(2), club])).toEqual(row);
  });

  it("lets a box go whose reward was taken elsewhere, from wherever it stands", () => {
    expect(held(filled(rowOf(daily(1), club, casket), [daily(1), casket]))).toEqual(["1 day1", "3 casket"]);
  });

  it("puts a new one where it belongs by its worth, in a box of its own, whatever came before", () => {
    const row = filled(rowOf(club, casket), [daily(1), club, casket]);
    expect(held(row)).toEqual(["3 day1", "1 club", "2 casket"]);
    // The number of a box that has gone is not given again.
    expect(held(filled(filled(row, [club]), [daily(2), club]))).toEqual(["4 day2", "1 club"]);
  });

  it("is what was asked for: whichever box of the day is pressed gets the first task, and the others hold the rest", () => {
    const row = dealt(pressed(rowOf(daily(1), daily(2), daily(3), club), 3, false), 3);
    expect(held(row)).toEqual(["1 day3", "2 day2", "3 day1 pressed", "4 club"]);
    const next = dealt(pressed(paidOut(row, 3, 2_000), 1, false), 1);
    expect(held(next)).toEqual(["1 day2 pressed", "2 day3", "3 day1 pressed", "4 club"]);
  });

  it("deals the first task again when it was not paid", () => {
    const first = dealt(pressed(rowOf(daily(1), daily(2)), 2, false), 2);
    expect(held(dealt(pressed(first, 1, false), 1))).toEqual(["1 day1 pressed", "2 day2 pressed"]);
  });

  it("gives what has no order to the box that was pressed", () => {
    expect(held(dealt(pressed(rowOf(daily(1), club, casket), 3, false), 3))).toEqual(["1 day1", "2 club", "3 casket pressed"]);
    const row = rowOf(club);
    // Its box is gone, for the player has logged out.
    expect(dealt(row, 7)).toBe(row);
  });
});

describe("a box that was pressed", () => {
  const open = (coins = 2_000): Row => paidOut(dealt(pressed(rowOf(daily(1), daily(2)), 1, false), 1), 1, coins);

  it("stays until it is gone, although its reward no longer waits, and does not come back", () => {
    expect(held(open())).toEqual(["1 day1 pressed", "2 day2"]);
    const leaving = leaves(open(), 1);
    expect(held(leaving)).toEqual(["1 day1 leaving", "2 day2"]);
    expect(held(over(leaving, 1))).toEqual(["2 day2"]);
  });

  it("is not there again when the server's list comes late", () => {
    const row = over(leaves(paid(pressed(rowOf(daily(1), club), 1, false), 1, 2_000), 1), 1);
    expect(held(row)).toEqual(["1 day1 gone", "2 club"]);
    expect(seatsOf(row, 8).map(({ box }) => box.nth)).toEqual([2]);
    expect(held(filled(row, [club]))).toEqual(["2 club"]);
  });

  it("stands in its place again when nothing came, and goes when it was taken elsewhere", () => {
    const asked = pressed(rowOf(daily(1), club), 1, false);
    expect(held(over(asked, 1))).toEqual(["1 day1", "2 club"]);
    expect(held(over(filled(asked, [club]), 1))).toEqual(["2 club"]);
    expect(held(over(paidOut(asked, 1, 0), 1))).toEqual(["2 club"]);
  });

  it("holds back its coins from the purse until they have come in, each box its own", () => {
    expect([onTheWay(rowOf(daily(1))), onTheWay(open())]).toEqual([0, 2_000]);
    const both = paidOut(dealt(pressed(arrived(leaves(open(), 1), 1, 1_200), 2, false), 2), 2, 4_000);
    expect(onTheWay(both)).toBe(800 + 4_000);
    expect(onTheWay(over(both, 1))).toBe(4_000);
    expect(onTheWay(over(arrived(both, 1, 2_000), 1))).toBe(4_000);
  });

  it("in a lobby that is left holds back nothing: what is paid is in the purse, and what is not waits on", () => {
    const row = left(pressed(leaves(open(), 1), 2, false));
    expect([held(row), onTheWay(row)]).toEqual([["2 day2"], 0]);
    // It had been pressed, and is paid all the same.
    expect(onTheWay(paid(dealt(row, 2), 2, 4_000))).toBe(0);
    expect(seatsOf(paid(dealt(row, 2), 2, 4_000), 8)).toEqual([]);
  });
});

describe("the places", () => {
  it("are as many as the room has, up to eight on a computer and two on a phone, and always one", () => {
    // A window 1920, 1366, 1100, 1024, 960, 900 and 821 px wide, without the seven buttons.
    expect([1_432, 878, 612, 536, 534 - 66, 472, 393].map((room) => placesIn(room, 66, false))).toEqual([8, 8, 8, 8, 7, 7, 5]);
    expect([527, 528].map((room) => placesIn(room, 66, false))).toEqual([7, 8]);
    expect([103, 104, 400].map((room) => placesIn(room, 52, true))).toEqual([1, 2, 2]);
    expect([placesIn(20, 66, false), placesIn(400, 0, false)]).toEqual([1, 1]);
  });

  const seats = (row: Row, places: number): readonly string[] => seatsOf(row, places).map(({ box, place, more }) => `${box.nth} at ${place}${more > 0 ? ` +${more}` : ""}`);
  const eleven = rowOf(...Array.from({ length: 11 }, (_, nth): WaitingReward => ({ ...club, id: `club${nth}`, coins: 10_000 + nth })));

  it("are taken from the buttons on, and the last box says how many more wait", () => {
    expect(seats(eleven, 2)).toEqual(["1 at 0", "2 at 1 +9"]);
    expect(seats(eleven, 11).at(-1)).toBe("11 at 10");
    expect(seats(rowOf(), 8)).toEqual([]);
  });

  it("are free as soon as a box is on its way: the others close up, and the next one comes in at the end", () => {
    const opened = paid(pressed(eleven, 2, false), 2, 10_001);
    expect(seats(opened, 3)).toEqual(["1 at 0", "2 at 1", "3 at 2 +8"]);
    expect(seats(leaves(opened, 2), 3)).toEqual(["1 at 0", "2 at 1", "3 at 1", "4 at 2 +7"]);
    expect(seats(over(leaves(opened, 2), 2), 3)).toEqual(["1 at 0", "3 at 1", "4 at 2 +7"]);
  });

  it("do not take a box away that is open when the window gets narrower", () => {
    expect(seats(pressed(eleven, 7, false), 2)).toEqual(["1 at 0", "2 at 1", "7 at 2 +8"]);
  });
});
