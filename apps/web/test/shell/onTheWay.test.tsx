// @vitest-environment happy-dom
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OnTheWay } from "../../components/share/OnTheWay";
import { ON_THE_WAY_SCRIPT, type WordsOnTheWay } from "../../lib/shell/onTheWay";
import { useInviteLink } from "../../lib/shell/useInviteLink";

/** The line that says the page is going to a friend's table: when it is there, as `<html>` has it. That it is seen then, and covers nothing, is in tests/e2e/room-link.spec.ts. */

const isTold = (): boolean => document.documentElement.hasAttribute("data-on-the-way");
/** The page is loaded at this address, and its own code has not come yet. */
function load(address: string): void {
  window.history.replaceState(null, "", address);
  new Function(ON_THE_WAY_SCRIPT)();
}
const failed = (part: HTMLElement): void => {
  document.body.append(part);
  part.dispatchEvent(new Event("error"));
};

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute("data-on-the-way");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

describe("before the game's own code", () => {
  it("is told to who comes by a link to a table, and to nobody else", () => {
    for (const [address, told] of [["/", false], ["/#friend=K7QM2X", false], ["/#cup", false], ["/#join=ABCD2345", true], ["/#friend=K7QM2X&join=ABCD2345", true]] as const) {
      document.documentElement.removeAttribute("data-on-the-way");
      load(address);
      expect(isTold(), address).toBe(told);
    }
  });

  it("is over when that code does not come, though not over a picture that does not", () => {
    load("/#join=ABCD2345");
    failed(document.createElement("img"));
    expect(isTold()).toBe(true);
    failed(document.createElement("script"));
    expect(isTold()).toBe(false);
  });

  it("is over after a minute, whatever the page waits for", () => {
    load("/#join=ABCD2345");
    vi.advanceTimersByTime(59_000);
    expect(isTold()).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(isTold()).toBe(false);
  });
});

describe("with the game's own code", () => {
  const invite = () => renderHook(useInviteLink, { wrapper: StrictMode }).result.current;

  it("goes on until the player is at the table, or the way there is given up", () => {
    load("/#join=ABCD2345");
    const { end } = invite();
    expect(isTold()).toBe(true);
    end();
    expect(isTold()).toBe(false);
  });

  it("is over at once when no table can have the code", () => {
    load("/#join=ABC");
    expect(isTold()).toBe(true);
    invite();
    expect(isTold()).toBe(false);
  });

  it("is over with a press on anything that can be pressed, and not with one beside it", () => {
    load("/#join=ABCD2345");
    render(
      <main>
        <OnTheWay words={{ lv: "Dodamies" } as WordsOnTheWay} locale="lv" place="lobby" />
        <p>The ground</p>
        <button type="button"><span>Leaderboard</span></button>
      </main>
    );
    expect(screen.getByRole("status").textContent).toBe("Dodamies");
    fireEvent.click(screen.getByText("The ground"));
    expect(isTold()).toBe(true);
    fireEvent.click(screen.getByText("Leaderboard"));
    expect(isTold()).toBe(false);
  });
});
