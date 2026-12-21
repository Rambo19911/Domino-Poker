import { describe, expect, it } from "vitest";

import { decidePayout } from "../../src/classic/payout.js";
import type { Seat } from "../../src/classic/room.js";

/** Design 07, "Izmaksa": who of the eligible gets what of the pot, and what burns. */

const STANDINGS: readonly Seat[] = [2, 0, 3, 1];
const eligible = (...seats: Seat[]) => (seat: Seat) => seats.includes(seat);

describe("decidePayout", () => {
  it("2–4 eligible: 70/30 to the best two by place, the remainder to the first", () => {
    expect(decidePayout(1001, STANDINGS, eligible(0, 1, 2, 3))).toEqual({ shares: [{ seat: 2, amount: 701 }, { seat: 0, amount: 300 }], burned: 0 });
    expect(decidePayout(100, STANDINGS, eligible(3, 1))).toEqual({ shares: [{ seat: 3, amount: 70 }, { seat: 1, amount: 30 }], burned: 0 });
  });

  it("J17: one eligible in 1st place takes the whole pot", () => {
    expect(decidePayout(400, STANDINGS, eligible(2))).toEqual({ shares: [{ seat: 2, amount: 400 }], burned: 0 });
  });

  it("J17: one eligible in 2nd place behind a bot takes 30 %, the rest burns", () => {
    expect(decidePayout(401, STANDINGS, eligible(0))).toEqual({ shares: [{ seat: 0, amount: 120 }], burned: 281 });
  });

  it("J17a: one eligible in 3rd or 4th place gets nothing, the pot burns", () => {
    expect(decidePayout(400, STANDINGS, eligible(3))).toEqual({ shares: [], burned: 400 });
    expect(decidePayout(400, STANDINGS, eligible(1))).toEqual({ shares: [], burned: 400 });
  });

  it("J16: no eligible human, the pot burns", () => {
    expect(decidePayout(400, STANDINGS, eligible())).toEqual({ shares: [], burned: 400 });
  });

  it("a free room's empty pot pays and burns nothing", () => {
    expect(decidePayout(0, STANDINGS, eligible(0, 2))).toEqual({ shares: [], burned: 0 });
    expect(decidePayout(0, STANDINGS, eligible())).toEqual({ shares: [], burned: 0 });
  });

  it("a share too small to be a coin is not a share", () => {
    expect(decidePayout(3, STANDINGS, eligible(2, 0))).toEqual({ shares: [{ seat: 2, amount: 3 }], burned: 0 });
    expect(decidePayout(3, STANDINGS, eligible(0))).toEqual({ shares: [], burned: 3 });
  });
});
