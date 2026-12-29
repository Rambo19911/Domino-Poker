// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useSteadyCrest } from "../../lib/teams/useSteadyCrest";

/** The pictures on their way, by the code of their crest. */
const onWay = vi.hoisted(() => new Map<string, () => void>());
const BROKEN = vi.hoisted(() => "3-1-1-1-1-1-v1");
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: (address: string) =>
    address.includes(BROKEN) ? Promise.reject(new Error("no picture")) : new Promise<void>((resolve) => void onWay.set(/crest\/([^?]+)/u.exec(address)![1]!, resolve))
}));

const [OWL, WOLF, BEAR] = ["1-11-1-1-2-1-v1", "3-7-12-4-11-2-v1", "2-3-8-3-9-2-v1"] as const;
const WIDTHS = [96];
const comes = (code: string): Promise<void> => act(async () => onWay.get(code)!());

interface Now {
  readonly place: string | null;
  readonly code: string | null;
}
function open(first: Now) {
  const { result, rerender } = renderHook(({ place, code }: Now) => useSteadyCrest(place, code, WIDTHS), { initialProps: first });
  return {
    shown: () => result.current,
    become: (next: Now): string | null => {
      rerender(next);
      return result.current;
    }
  };
}
beforeEach(() => onWay.clear());
afterEach(cleanup);

it("the first crest of a place is shown as it comes, and so is that of another place, and none at all", () => {
  const { shown, become } = open({ place: null, code: null });
  expect(shown()).toBeNull();
  expect(become({ place: "ann", code: OWL })).toBe(OWL);
  expect(become({ place: "ben", code: WOLF })).toBe(WOLF);
  expect(become({ place: "ben", code: null })).toBeNull();
  expect([...onWay.keys()]).toEqual([]);
});

it("another crest of the same place waits for its pictures, also after none", async () => {
  const { shown, become } = open({ place: "ann", code: OWL });
  expect(become({ place: "ann", code: WOLF })).toBe(OWL);
  await comes(WOLF);
  expect(shown()).toBe(WOLF);
  become({ place: "ann", code: null });
  expect(become({ place: "ann", code: BEAR })).toBeNull();
  await comes(BEAR);
  expect(shown()).toBe(BEAR);
});

it("of two that follow one another the last is shown, whichever has its pictures first", async () => {
  const { shown, become } = open({ place: "ann", code: OWL });
  become({ place: "ann", code: WOLF });
  become({ place: "ann", code: BEAR });
  await comes(BEAR);
  await comes(WOLF);
  expect(shown()).toBe(BEAR);
});

it("one whose picture does not come is shown all the same: the place knows what stands there instead", async () => {
  const { shown, become } = open({ place: "ann", code: OWL });
  await act(async () => void become({ place: "ann", code: BROKEN }));
  expect(shown()).toBe(BROKEN);
});
