import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Turns, type Turning } from "../../lib/parcels/turns";

/** Boxes that only say what they are told. */

let told: string[];
let turns: Turns;

class Box implements Turning {
  isStill = true;
  /** What it does when it hears that another waits for it. */
  onGoOn = (): void => undefined;

  constructor(readonly name: string) {
    turns.join(this);
  }

  stir(nth: number): void {
    told.push(`${this.name} stirs, ${nth}`);
    this.isStill = false;
    turns.look();
    setTimeout(() => {
      this.isStill = true;
      turns.look();
    }, 1_000);
  }

  open(): void {
    told.push(`${this.name} opens`);
  }

  goOn(): void {
    told.push(`${this.name} hears`);
    this.onGoOn();
  }
}

/** When something is told in the next while, in milliseconds from now. */
function heard(ms: number): readonly (readonly [number, string])[] {
  const all: [number, string][] = [];
  for (let now = 100; now <= ms; now += 100) {
    told.length = 0;
    vi.advanceTimersByTime(100);
    all.push(...told.map((what): [number, string] => [now, what]));
  }
  return all;
}

beforeEach(() => {
  vi.useFakeTimers();
  told = [];
  turns = new Turns();
});
afterEach(() => vi.useRealTimers());

describe("stirring by turns", () => {
  it("one alone stirs after 2.2, 3.4, 5, 8 and then every 14 seconds", () => {
    new Box("a");
    turns.look();
    const at = heard(80_000).map(([ms]) => ms);
    expect(at.map((ms, nth) => ms - (at[nth - 1] ?? -1_000) - 1_000)).toEqual([2_200, 3_400, 5_000, 8_000, 14_000, 14_000, 14_000]);
  });

  it("eight stir no more often than one, each when it is its turn", () => {
    new Box("alone");
    turns.look();
    const alone = heard(120_000).map(([ms]) => ms);
    turns = new Turns();
    vi.clearAllTimers();
    for (const name of "abcdefgh") new Box(name);
    turns.look();
    const together = heard(120_000);
    expect(together.map(([ms]) => ms)).toEqual(alone);
    expect(together.map(([, what]) => what)).toEqual([..."abcdefghab"].map((name, nth) => `${name} stirs, ${nth}`).slice(0, alone.length));
  });

  it("nobody stirs while one of them is not still, and the pause begins anew after that", () => {
    const [, second] = [new Box("a"), new Box("b")];
    turns.look();
    expect(heard(2_100)).toEqual([]);
    second.isStill = false;
    turns.look();
    expect(heard(60_000)).toEqual([]);
    second.isStill = true;
    turns.look();
    expect(heard(2_200)).toEqual([[2_200, "a stirs, 0"]]);
  });

  it("begins with the short pauses again when something has come", () => {
    new Box("a");
    turns.look();
    heard(30_000);
    turns.begin();
    turns.look();
    expect(heard(2_200)).toEqual([[2_200, "a stirs, 0"]]);
  });

  it("goes on with those that are left when one is taken off the page, and with the last one nothing is left behind", () => {
    const [first, second] = [new Box("a"), new Box("b")];
    turns.look();
    turns.leave(first);
    expect(heard(2_200)).toEqual([[2_200, "b stirs, 0"]]);
    vi.advanceTimersByTime(1_000);
    turns.leave(second);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("coming", () => {
  it("is at once for one, and one after another for several", () => {
    expect([1_000, 1_000, 1_010, 1_500].map((now) => turns.comes(now))).toEqual([1_000, 1_090, 1_180, 1_500]);
  });
});

describe("opening one at a time", () => {
  it("lets the first open at once and calls the others in the order they were pressed in", () => {
    const [a, b, c] = [new Box("a"), new Box("b"), new Box("c")];
    expect([turns.press(b), turns.press(c), turns.press(a)]).toEqual([true, false, false]);
    expect([a, b, c].map((box) => turns.isAwaited(box))).toEqual([false, true, false]);
    turns.over(b);
    expect([told, turns.isAwaited(c)]).toEqual([["c opens"], true]);
    turns.over(c);
    expect([told, turns.isAwaited(a)]).toEqual([["c opens", "a opens"], false]);
    turns.over(a);
    expect(turns.press(b)).toBe(true);
  });

  it("tells the open one that another waits", () => {
    const [a, b] = [new Box("a"), new Box("b")];
    turns.hurry();
    expect(told).toEqual([]);
    turns.press(a);
    turns.press(b);
    turns.hurry();
    expect(told).toEqual(["a hears"]);
  });

  it("one that is over before its turn is not called, and holds up nobody", () => {
    const [a, b, c] = [new Box("a"), new Box("b"), new Box("c")];
    [a, b, c].forEach((box) => turns.press(box));
    turns.over(b);
    expect(told).toEqual([]);
    turns.over(a);
    expect(told).toEqual(["c opens"]);
  });

  it("goes on when the open one is taken off the page", () => {
    const [a, b] = [new Box("a"), new Box("b")];
    [a, b].forEach((box) => turns.press(box));
    turns.leave(a);
    expect(told).toEqual(["b opens"]);
  });
});
