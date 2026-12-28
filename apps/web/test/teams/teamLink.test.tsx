// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { keptLink } from "../../lib/friends/inviter";
import { useInviteLink } from "../../lib/shell/useInviteLink";
import { teamLinkHash, useTeamsAddress } from "../../lib/teams/teamLink";

/** Where in the page's address Teams is, and the team of a leader's link. */

const CODE = "K7QM2X";

const load = (address: string) => {
  window.history.replaceState({ of: "the page" }, "", address);
  // As the page does: the links of friends are read before.
  return renderHook(() => (useInviteLink(), useTeamsAddress()), { wrapper: StrictMode }).result;
};
const address = (): string => window.location.pathname + window.location.search + window.location.hash;
/** Somebody writes another address into the open page. */
const goTo = (hash: string): void =>
  act(() => {
    window.history.pushState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("a leader's link", () => {
  it("opens Teams with its team, and stays in the address, so that a page loaded again shows it too", () => {
    for (const _again of [1, 2]) {
      const teams = load(`/?lang=lv#team=${CODE}`);
      expect(teams.current).toMatchObject({ open: true, invite: CODE });
      expect(address()).toBe(`/?lang=lv${teamLinkHash(CODE)}`);
      cleanup();
    }
  });

  it("is over once Teams is closed: the next time it opens as always", () => {
    const teams = load(`/#team=${CODE}`);
    act(() => teams.current.leave());
    expect([teams.current.open, teams.current.invite, address()]).toEqual([false, null, "/"]);
    act(() => teams.current.enter());
    expect([teams.current.open, teams.current.invite, address()]).toEqual([true, null, "/#teams"]);
  });

  it("is the same team for who has registered meanwhile, and adds no step to the way back", () => {
    const teams = load(`/#team=${CODE}`);
    const steps = window.history.length;
    act(() => teams.current.enter());
    expect([teams.current.open, teams.current.invite, address(), window.history.length]).toEqual([true, CODE, `/#team=${CODE}`, steps]);
  });

  it("can be written into a page that is open already, and gives way to another layer", () => {
    const teams = load("/");
    expect(teams.current).toMatchObject({ open: false, invite: null });
    goTo(`#team=${CODE}`);
    expect(teams.current).toMatchObject({ open: true, invite: CODE });
    goTo("#cup");
    expect(teams.current).toMatchObject({ open: false, invite: null });
  });

  it("may be written in small letters, and come with the inviter's own link", () => {
    const teams = load(`/#team=${CODE.toLowerCase()}&friend=K7Q2M9`);
    expect(teams.current).toMatchObject({ open: true, invite: CODE });
    expect(address()).toBe(`/#team=${CODE}`);
    expect(keptLink()?.code).toBe("K7Q2M9");
  });

  it("with a code no team can have opens nothing, and leaves the address", () => {
    for (const wrong of ["", "K7QM2", "K7QM2XX", "K7QM2O", "../mine", "%E0%A4%A", "<script>"]) {
      const teams = load(`/#team=${wrong}`);
      expect([teams.current.open, teams.current.invite, address()], wrong).toEqual([false, null, "/"]);
      cleanup();
    }
  });

  it("is not looked for in any other address", () => {
    for (const other of ["/", "/#cup", "/#reset=a%2Bb"]) {
      const teams = load(other);
      expect([teams.current.open, teams.current.invite, address()]).toEqual([false, null, other]);
      cleanup();
    }
    expect(load("/#teams").current).toMatchObject({ open: true, invite: null });
  });
});
