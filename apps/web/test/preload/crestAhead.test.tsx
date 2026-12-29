// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it } from "vitest";

import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { mine } from "../../lib/teams/mine";
import { useCrestAhead } from "../../lib/teams/ownTeam";
import { asLeader, asMember, outside } from "../teams/answers";

/** Whose crest is loaded ahead: `undefined` says that nothing of Teams is to come yet, and `null` that they are in no team. */

type Who = Parameters<typeof useCrestAhead>[0];
const GUEST: Who = { status: "anonymous", token: null };
const ANN: Who = { status: "authenticated", token: "ann" };

function open(who: Who, switches: Switches = ALL_ON) {
  const wrapper = ({ children }: { readonly children: ReactNode }) => <SwitchesContext.Provider value={{ get: () => switches, subscribe: () => () => undefined }}>{children}</SwitchesContext.Provider>;
  return renderHook(({ now }: { readonly now: Who }) => useCrestAhead(now), { wrapper, initialProps: { now: who } });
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

it("goes with what the server says of the account: let in, another crest, out again; and says nothing of another account", () => {
  const { result, rerender } = open(ANN);
  expect(result.current).toBeUndefined();
  const says = (said: Parameters<typeof mine.note>[1]): string | null | undefined => {
    act(() => mine.note("ann", said));
    return result.current;
  };
  expect(says(outside())).toBeNull();
  expect(says(asMember({ crest: "1-1-1-1-2-1-v1" }))).toBe("1-1-1-1-2-1-v1");
  expect(says(asLeader({ crest: "1-11-1-1-2-1-v1" }))).toBe("1-11-1-1-2-1-v1");
  rerender({ now: { status: "authenticated", token: "ben" } });
  expect(result.current).toBeUndefined();
});
