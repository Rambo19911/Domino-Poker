// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { classicShown, useClassicStack } from "../../lib/shell/useClassicStack";

/**
 * Classic Domino above the screens: what the address and the player's
 * confirmation show. A match against bots is set up in a dialog over the
 * lobby, and its table takes the lobby's place only when the setup is
 * confirmed and the table's code has come.
 */

/** A table's code: whatever the shell loads for it. */
const TABLE = { name: "the table" } as const;
type Table = typeof TABLE;

const BOTS = { kind: "bots", seed: null } as const;
const ROOMS = { kind: "rooms" } as const;

describe("classicShown: what Classic shows beside the lobby's own face", () => {
  it("shows nothing at the lobby's own address, whatever was confirmed before it was left", () => {
    expect(classicShown<Table>(null, null, false)).toEqual({ kind: "none" });
    expect(classicShown(null, { level: "hard", table: TABLE }, false)).toEqual({ kind: "none" });
  });

  it("shows the setup at the bots' address until a match is confirmed: waiting for the choice, then for the table's code", () => {
    expect(classicShown<Table>(BOTS, null, false)).toEqual({ kind: "setup", busy: false });
    expect(classicShown<Table>(BOTS, { level: "hard", table: null }, false)).toEqual({ kind: "setup", busy: true });
  });

  it("shows the table of the confirmed match once its code has come, dealt from the address's seed", () => {
    expect(classicShown(BOTS, { level: "easy", table: TABLE }, false)).toEqual({ kind: "bots", seed: null, level: "easy", table: TABLE });
    expect(classicShown({ kind: "bots", seed: "s 1" }, { level: "hard", table: TABLE }, false)).toEqual({ kind: "bots", seed: "s 1", level: "hard", table: TABLE });
  });

  it("shows the rooms at their address, and at any address while a seat holds the player", () => {
    expect(classicShown<Table>(ROOMS, null, false)).toEqual({ kind: "rooms" });
    expect(classicShown<Table>(null, null, true)).toEqual({ kind: "rooms" });
    expect(classicShown(BOTS, { level: "hard", table: TABLE }, true)).toEqual({ kind: "rooms" });
  });
});

/** The table's code on its way: the test decides when it comes, or that it does not. */
function loader() {
  const asked: { come: (table: Table) => void; fail: (reason: Error) => void }[] = [];
  const load = vi.fn(() => new Promise<Table>((come, fail) => asked.push({ come, fail })));
  return { load, asked };
}

function mount(load: () => Promise<Table>, on = true) {
  return renderHook(() => useClassicStack(load, on));
}

/** The address changes under the app, as the browser's Back does it. */
function address(hash: string): void {
  act(() => {
    window.history.replaceState(null, "", `/${hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(cleanup);

describe("useClassicStack: a match against bots", () => {
  it("opens the setup over the lobby from the wheel, at the bots' address, and asks for no table yet", () => {
    const { load } = loader();
    const { result } = mount(load);
    expect(result.current.lobby?.setup).toBeNull();
    act(() => result.current.lobby?.onStartBots());
    expect(result.current.shown).toEqual({ kind: "setup", busy: false });
    expect(result.current.lobby?.setup?.busy).toBe(false);
    expect(window.location.hash).toBe("#classic");
    expect(load).not.toHaveBeenCalled();
  });

  it("keeps the lobby and its setup while the confirmed match's table is on its way, then shows the table", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots());
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.shown).toEqual({ kind: "setup", busy: true });
    expect(result.current.lobby?.setup?.busy).toBe(true);
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown).toEqual({ kind: "bots", seed: null, level: "hard", table: TABLE });
    expect(result.current.lobby?.setup).toBeNull();
  });

  it("closes the setup into the lobby: the address is the lobby's and the coin shows Classic", () => {
    const { load } = loader();
    window.history.replaceState(null, "", "/#classic=seed-1");
    const { result } = mount(load);
    expect(result.current.shown).toEqual({ kind: "setup", busy: false });
    expect(result.current.lobby?.game).toBe("poker");
    act(() => result.current.lobby?.setup?.onCancel());
    expect(result.current.shown).toEqual({ kind: "none" });
    expect(result.current.lobby?.setup).toBeNull();
    expect(result.current.lobby?.game).toBe("classic");
    expect(window.location.hash).toBe("");
  });

  it("shows no table that comes after the setup was closed, and sets the next match up anew", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots());
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    address("");
    expect(result.current.shown).toEqual({ kind: "none" });
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown).toEqual({ kind: "none" });
    act(() => result.current.lobby?.onStartBots());
    expect(result.current.shown).toEqual({ kind: "setup", busy: false });
  });

  it("leaves the match with its address: after the system's Back from the table the next match is set up anew", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots());
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown.kind).toBe("bots");
    address("");
    expect(result.current.shown).toEqual({ kind: "none" });
    act(() => result.current.lobby?.onStartBots());
    expect(result.current.shown).toEqual({ kind: "setup", busy: false });
  });

  it("leaves the table by its own way out for the lobby, with no setup over it", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots());
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => asked[0]!.come(TABLE));
    act(() => result.current.exit());
    expect(result.current.shown).toEqual({ kind: "none" });
    expect(result.current.lobby?.setup).toBeNull();
  });

  it("fails as every screen whose code does not come: the app's error screen takes over", async () => {
    /** The app's error boundary, as far as this test needs it. */
    class Boundary extends Component<{ readonly children: ReactNode }, { readonly failure: string | null }> {
      override state = { failure: null as string | null };
      static getDerivedStateFromError(error: Error) {
        return { failure: error.message };
      }
      override render() {
        return this.state.failure === null ? this.props.children : <p role="alert">{this.state.failure}</p>;
      }
    }
    const { load, asked } = loader();
    function Shell() {
      const stack = useClassicStack(load, true);
      return (
        <button type="button" onClick={() => stack.lobby?.setup?.onPlay("hard")}>
          {stack.shown.kind}
        </button>
      );
    }
    window.history.replaceState(null, "", "/#classic");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(
      <Boundary>
        <Shell />
      </Boundary>
    );
    act(() => view.getByRole("button").click());
    await act(async () => asked[0]!.fail(new Error("the chunk did not load")));
    expect(view.getByRole("alert").textContent).toBe("the chunk did not load");
    quiet.mockRestore();
  });

  it("is nothing without Classic's switch: no setup, no table, whatever the address", () => {
    const { load } = loader();
    window.history.replaceState(null, "", "/#classic");
    const { result } = mount(load, false);
    expect(result.current.lobby).toBeNull();
    expect(result.current.shown).toEqual({ kind: "none" });
  });
});
