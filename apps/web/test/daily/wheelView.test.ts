import type { DailyRewards, WheelSpin, WheelView } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { goldenWords, isLate, oddsWords, RING_PRIZES, spinMarks, spinsEndAt, WHEEL_PRIZES, wheelButton, wheelHead, wheelPlace, type WheelPhase } from "../../lib/daily/wheelView";

const TODAY = "20261224";
const YESTERDAY = "20261223";

const wheel = (earned: WheelView["earned"], used: WheelView["used"], golden: Partial<WheelView> = {}): WheelView => ({
  day: TODAY,
  earned,
  used,
  next: used < earned ? `wheel:${TODAY}:${used + 1}` : null,
  goldenDays: 4,
  goldenReady: 0,
  ...golden
});
const GOLDEN: Partial<WheelView> = { next: "wheel:gold:1", goldenDays: 7, goldenReady: 1 };
const LATE: Partial<WheelView> = { day: YESTERDAY, next: `wheel:${YESTERDAY}:2` };

const STILL: WheelPhase = { kind: "still" };
const paid = (stops: WheelSpin["stops"], coins: number): WheelPhase => ({ kind: "paid", spin: { ref: `wheel:${TODAY}:1`, stops, coins } });
const ONE_ONE = paid([{ sector: 5 }, { sector: 6 }], 6_500);
const FROM_RING = paid([{ sector: 0 }, { ring: 4 }], 20_000);

interface Row {
  readonly state: string;
  readonly view: WheelView;
  readonly phase?: WheelPhase;
  readonly words: string;
  readonly prize?: true;
  readonly button: string;
  readonly does: string | null;
  /** Which of the two is drawn, and the field that is lit under the pointer. */
  readonly place: { readonly ring: boolean; readonly field: number | null };
}

const DISC = { ring: false, field: null };
const RING = { ring: true, field: null };

const ROWS: readonly Row[] = [
  { state: "nothing yet", view: wheel(0, 0), words: "Play for a spin", button: "Play a game", does: "play", place: DISC },
  { state: "spins used, but the day has more", view: wheel(2, 2), words: "Play for a spin", button: "Play a game", does: "play", place: DISC },
  { state: "spins ready", view: wheel(2, 0), words: "2 spins ready", button: "Spin", does: "spin", place: DISC },
  { state: "one spin ready", view: wheel(3, 2), words: "1 spin ready", button: "Spin", does: "spin", place: DISC },
  { state: "turning", view: wheel(2, 1), phase: { kind: "turning" }, words: "1 spin ready", button: "Skip", does: "skip", place: DISC },
  { state: "turning, a golden spin comes after it", view: wheel(2, 1, GOLDEN), phase: { kind: "turning" }, words: "1 spin ready", button: "Skip", does: "skip", place: DISC },
  { state: "0-0", view: wheel(2, 1), phase: { kind: "ringOpens" }, words: "The ring opens", button: "Skip", does: "skip", place: RING },
  { state: "respin", view: wheel(2, 1), phase: { kind: "respin" }, words: "+500 and a new spin", button: "Skip", does: "skip", place: { ring: false, field: 5 } },
  { state: "paid, one more is ready", view: wheel(2, 1), phase: ONE_ONE, words: "+6,500", prize: true, button: "Spin", does: "spin", place: { ring: false, field: 6 } },
  { state: "paid by the ring, a game to play", view: wheel(1, 1), phase: FROM_RING, words: "+20,000", prize: true, button: "Play a game", does: "play", place: { ring: true, field: 4 } },
  { state: "paid, the last of the day", view: wheel(3, 3), phase: ONE_ONE, words: "+6,500", prize: true, button: "Come back tomorrow", does: null, place: { ring: false, field: 6 } },
  { state: "paid, a golden spin comes next", view: wheel(3, 1, GOLDEN), phase: ONE_ONE, words: "+6,500", prize: true, button: "Golden spin", does: "spin", place: { ring: false, field: 6 } },
  { state: "golden spin ready", view: wheel(3, 1, GOLDEN), words: "Your golden spin", button: "Golden spin", does: "spin", place: RING },
  { state: "yesterday's spins, in the hour of grace", view: wheel(3, 1, LATE), words: "2 spins ready", button: "Spin", does: "spin", place: DISC },
  { state: "all used", view: wheel(3, 3), words: "All spins used today", button: "Come back tomorrow", does: null, place: DISC },
  { state: "the server does not answer", view: wheel(2, 0), phase: { kind: "failed" }, words: "Could not spin right now. Try again.", button: "Spin", does: "spin", place: DISC },
  { state: "the server does not answer a golden spin", view: wheel(3, 1, GOLDEN), phase: { kind: "failed" }, words: "Could not spin right now. Try again.", button: "Golden spin", does: "spin", place: RING }
];

describe("the wheel's words, button and place", () => {
  it.each(ROWS)("$state: $words / $button", ({ view, phase = STILL, words, prize = false, button, does, place }) => {
    expect(wheelHead(view, phase, "en")).toEqual({ words, isPrize: prize });
    expect(wheelButton(view, phase, "en")).toEqual({ label: button, does });
    expect(wheelPlace(view, phase)).toEqual(place);
  });

  it("speaks the language, with its plural and its way of writing numbers", () => {
    expect(wheelHead(wheel(1, 0), STILL, "lv").words).toBe("1 pieejams grieziens");
    expect(wheelHead(wheel(1, 1), FROM_RING, "de").words).toBe("+20.000");
  });
});

describe("the marks of the day", () => {
  it("shows a used spin, one that is ready and a game to finish", () => {
    expect(spinMarks(wheel(2, 1))).toEqual(["used", "ready", "none"]);
    expect(spinMarks(wheel(3, 1, LATE))).toEqual(["used", "ready", "ready"]);
    expect(spinMarks(wheel(0, 0))).toEqual(["none", "none", "none"]);
  });

  it("counts the days that are left to a golden spin", () => {
    expect(goldenWords(wheel(2, 1), "en")).toBe("3 more spin days to a golden spin");
    expect(goldenWords(wheel(2, 1, { goldenDays: 6 }), "en")).toBe("1 more spin day to a golden spin");
    expect(goldenWords(wheel(2, 1, GOLDEN), "en")).toBe("Golden spin ready");
  });
});

describe("the prizes and their odds", () => {
  const plain = (lines: readonly string[]): string[] => lines.map((line) => line.replaceAll("\u00a0", " "));

  it("tells them of the wheel and of the ring in the numbers of the tables", () => {
    expect(plain(oddsWords(false, "en"))).toEqual([
      "All 12 fields have the same chance: 1 in 12. The arrows pay 500 and spin again.",
      "0-0 opens the ring: 3 × 5,000, 3 × 10,000, 20,000 and 50,000, 1 in 8 each. On average a spin pays 3,325 coins."
    ]);
    expect(plain(oddsWords(true, "en"))).toEqual(["The ring: 3 × 5,000, 3 × 10,000, 20,000 and 50,000, 1 in 8 each. On average it pays 14,375 coins."]);
  });

  it("lists each field of the wheel once, the best first", () => {
    expect(WHEEL_PRIZES.map(({ id }) => id)).toEqual(["00", "11", "16", "15", "chest", "plain2000", "66", "06", "55", "44", "plain1000", "respin"]);
  });

  it("lists the ring's prizes, the best first, with how many fields each has", () => {
    expect(RING_PRIZES).toEqual([{ coins: 50_000, fields: 1 }, { coins: 20_000, fields: 1 }, { coins: 10_000, fields: 3 }, { coins: 5_000, fields: 3 }]);
  });
});

describe("until when the spins on the screen can be used", () => {
  const RESET_AT = 1_800_000_000_000;
  const rewards = (view: WheelView): DailyRewards => ({ serverDay: TODAY, secondsUntilReset: 0, wheel: view });

  it("is the end of the day", () => {
    expect(isLate(rewards(wheel(2, 0)))).toBe(false);
    expect(spinsEndAt(rewards(wheel(2, 0)), RESET_AT)).toBe(RESET_AT);
  });

  it("is 23 hours before the end of the day for yesterday's spins", () => {
    expect(isLate(rewards(wheel(3, 1, LATE)))).toBe(true);
    expect(spinsEndAt(rewards(wheel(3, 1, LATE)), RESET_AT)).toBe(RESET_AT - 23 * 3_600_000);
  });
});
