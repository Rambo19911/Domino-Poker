// @vitest-environment happy-dom
import { CRYSTAL_PRICE } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { mine } from "../../lib/teams/mine";
import { useTeamAhead } from "../../lib/teams/ownTeam";
import { asLeader, asMember, outside } from "../teams/answers";
import { costOf, grown } from "../teams/crystals";

/** Whose crystal is loaded ahead: `undefined` says that nothing of Teams is to come yet, and `null` that they are in no team. */

type Who = Parameters<typeof useTeamAhead>[0];
const GUEST: Who = { status: "anonymous", token: null };
const ANN: Who = { status: "authenticated", token: "ann" };

function open(who: Who, switches: Switches = ALL_ON) {
  const wrapper = ({ children }: { readonly children: ReactNode }) => <SwitchesContext.Provider value={{ get: () => switches, subscribe: () => () => undefined }}>{children}</SwitchesContext.Provider>;
  return renderHook(({ now }: { readonly now: Who }) => useTeamAhead(now), { wrapper, initialProps: { now: who } });
}
afterEach(cleanup);

it("is nobody's while it is not known who plays, or whether Teams is on, and where it is off", () => {
  expect(open({ status: "loading", token: null }).result.current).toBeUndefined();
  expect(open(GUEST, { ...ALL_ON, isSettled: false }).result.current).toBeUndefined();
  expect(open(GUEST, { ...ALL_ON, isOn: (part) => part !== "teams" }).result.current).toBeUndefined();
});

it("a guest is in no team", () => {
  expect(open(GUEST).result.current).toBeNull();
});

it("goes with what the server says of the account: let in, another level, out again; and says nothing of another account", () => {
  const { result, rerender } = open(ANN);
  expect(result.current).toBeUndefined();
  const says = (said: Parameters<typeof mine.note>[1]) => {
    act(() => mine.note("ann", said));
    return result.current;
  };
  expect(says(outside())).toBeNull();
  const seven = says(grown(7));
  expect(seven).toEqual({ level: 7, known: 7, isNextNear: false });
  // Loading ahead begins anew with another one: not each time the bank has other coins.
  expect(says(grown(7, 100, { bank: 5 }))).toBe(seven);
  expect(says(asLeader({ level: 8, crystal: grown(8).crystal }))).toEqual({ level: 8, known: 8, isNextNear: false });
  expect(says(outside())).toBeNull();
  expect(says(asMember({ level: 7 })), "a server that knows of no crystal").toEqual({ level: 7, known: 7, isNextNear: false });
  rerender({ now: { status: "authenticated", token: "ben" } });
  expect(result.current).toBeUndefined();
});

it("tells which level the player has seen, so that its growth comes as well; not where the server does not say", () => {
  const knows = (level: number, knownLevel?: number) => {
    act(() => mine.note("ann", grown(level, 0, { ...(knownLevel === undefined ? {} : { knownLevel }) })));
    const { known } = open(ANN).result.current!;
    cleanup();
    return known;
  };
  expect([knows(8, 5), knows(8, 8), knows(8, 0), knows(8)]).toEqual([5, 8, 0, 8]);
});

describe("the next level is near", () => {
  const near = (level: number, ahead: number, playedDays = 90): boolean => {
    act(() => mine.note("ann", grown(level, ahead, { playedDays })));
    const isNear = open(ANN).result.current!.isNextNear;
    cleanup();
    return isNear;
  };

  it("once no more coins are missing than one may put in at once", () => {
    expect([near(0, 0, 0), near(7, 4_999_999), near(7, 5_000_000), near(9, 13_999_999), near(9, 14_000_000)]).toEqual([true, false, true, false, true]);
  });

  it("and no more than one day, which this night can bring", () => {
    // The tenth level takes 90 days.
    expect([near(9, 24_000_000, 88), near(9, 24_000_000, 89), near(9, 24_000_000, 90)]).toEqual([false, true, true]);
  });

  it("never at the highest", () => {
    expect([costOf(30), near(30, 0)]).toEqual([CRYSTAL_PRICE, false]);
  });
});
