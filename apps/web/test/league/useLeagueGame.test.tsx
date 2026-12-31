// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { isTableKept } from "../../lib/league/keptTable";
import { useLeagueGame } from "../../lib/league/useLeagueGame";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { roomFrame } from "../classic/rooms/frames";
import { fakeConnection } from "../live/fakeServer";
import { tableFrame } from "./leagueServer";

afterEach(cleanup);

describe("the league's table on a page", () => {
  it("knows nothing any more of a table that was left, when the player comes again", () => {
    const world = fakeConnection();
    const away: unknown[] = [];
    const wrapper = ({ children }: { readonly children: ReactNode }) => <LiveConnectionProvider connection={world.connection} token="t">{children}</LiveConnectionProvider>;
    const { result, rerender } = renderHook(({ isAt }) => useLeagueGame(isAt, { status: "authenticated", token: "t" }, (to) => away.push(to)), { wrapper, initialProps: { isAt: true } });
    act(() => {
      world.last().up().emit(tableFrame());
    });
    act(() => result.current.game?.bid(3));
    expect(result.current.state).toMatchObject({ link: "open", table: { view: { currentRound: 1 } }, moving: { turnId: "turn-1" } });
    act(() => world.last().emit(roomFrame()));
    expect(away).toEqual(["classic"]);

    rerender({ isAt: false });
    expect(world.last().closed).toBe(true);
    expect(result.current).toMatchObject({ game: null, state: { link: "idle", table: null, otherTable: null } });
    rerender({ isAt: true });
    expect(away).toEqual(["classic"]);
  });

  it("is come back to by what the tab has kept of it, and of nothing else", () => {
    expect(isTableKept("league-table 200", 199)).toBe(true);
    for (const kept of [null, "", "lobby", "mp-lobby", "league-table", "another 200", "league-table 199"]) expect(isTableKept(kept, 199), String(kept)).toBe(false);
  });
});
