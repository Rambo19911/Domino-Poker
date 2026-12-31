// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, it } from "vitest";

import { usePurse } from "../lib/auth/usePurse";

/** The purse of an account that has 1,000 coins. */
function open() {
  const { result } = renderHook(() => usePurse(), { wrapper: StrictMode });
  const tell = (sum: number | null, prize?: number): (() => void) => {
    let show!: () => void;
    act(() => void (show = result.current[1](sum, prize)));
    return () => act(show);
  };
  const seen = (): number | null => result.current[0];
  const sum = (): number | null => result.current[2];
  tell(1_000);
  return { tell, seen, sum };
}

it("shows the newest sum without the prizes that are not to be seen yet, and each of them in its own time", () => {
  const { tell, seen, sum } = open();
  const showFirst = tell(1_500, 500);
  const showSecond = tell(1_530, 30);
  expect([seen(), sum()]).toEqual([1_000, 1_530]);
  tell(1_730);
  expect(seen()).toBe(1_200);
  showFirst();
  showFirst();
  expect(seen()).toBe(1_700);
  showSecond();
  expect(seen()).toBe(1_730);
});

it("holds back no more than a sum has brought", () => {
  const { tell, seen } = open();
  const show = tell(1_100, 500);
  expect(seen()).toBe(1_000);
  show();
  expect(seen()).toBe(1_100);
});

it("holds a loss back as well, and never more of it than the sum has lost", () => {
  const { tell, seen } = open();
  const show = tell(900, -100);
  expect(seen()).toBe(1_000);
  tell(1_600);
  expect(seen()).toBe(1_700);
  show();
  expect(seen()).toBe(1_600);
  // It was in the purse already.
  tell(1_600, -100);
  expect(seen()).toBe(1_600);
  // Others of the account's coins are gone too, and nobody has told the purse of them.
  tell(1_300, -100);
  expect(seen()).toBe(1_400);
});

it("never shows less than nothing: the coins were spent on another device before the prize was seen", () => {
  const { tell, seen } = open();
  const show = tell(1_500, 500);
  tell(200);
  expect(seen()).toBe(0);
  show();
  expect(seen()).toBe(200);
});

it("shows nothing after the player has logged out, and the next one's coins as they are", () => {
  const { tell, seen } = open();
  const show = tell(1_500, 500);
  tell(null);
  expect(seen()).toBeNull();
  show();
  expect(seen()).toBeNull();
  tell(80);
  expect(seen()).toBe(80);
});
