// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { classicShown, useClassicStack } from "../../lib/shell/useClassicStack";

/**
 * Classic Domino above the screens: what the address and the player's
 * confirmation show. A match against bots is set up in a dialog over the
 * lobby, and its table takes the lobby's place only when the setup is
 * confirmed, the table's code has come and the server has given the match's
 * deals, or has not in time.
 */

/** A table's code: whatever the shell loads for it. */
const TABLE = { name: "the table" } as const;
type Table = typeof TABLE;

const BOTS = { kind: "bots", rules: "classic", seed: null } as const;
const ROOMS = { kind: "rooms", rules: "classic" } as const;
/** Matches as the server deals them. */
const DEALT = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b001", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b002" };
const OTHER = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b003", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b004" };

describe("classicShown: what Classic shows beside the lobby's own face", () => {
  it("shows nothing at the lobby's own address, whatever was confirmed before it was left", () => {
    expect(classicShown<Table>(null, null, null)).toEqual({ kind: "none" });
    expect(classicShown(null, { rules: "classic", level: "hard", table: TABLE, dealt: null }, null)).toEqual({ kind: "none" });
  });

  it("shows the setup at the bots' address until a match is confirmed: waiting for the choice, then for the table's code", () => {
    expect(classicShown<Table>(BOTS, null, null)).toEqual({ kind: "setup", rules: "classic", busy: false });
    expect(classicShown<Table>(BOTS, { rules: "classic", level: "hard", table: null, dealt: null }, null)).toEqual({ kind: "setup", rules: "classic", busy: true });
  });

  it("shows the table of the confirmed match once its code has come, with the server's deals or the address's seed", () => {
    expect(classicShown(BOTS, { rules: "classic", level: "easy", table: TABLE, dealt: DEALT }, null)).toEqual({ kind: "bots", rules: "classic", seed: null, level: "easy", table: TABLE, dealt: DEALT });
    expect(classicShown({ kind: "bots", rules: "fives", seed: "s 1" }, { rules: "fives", level: "hard", table: TABLE, dealt: null }, null)).toEqual({ kind: "bots", rules: "fives", seed: "s 1", level: "hard", table: TABLE, dealt: null });
  });

  it("shows the rooms at their address, and at any address while a seat holds the player", () => {
    expect(classicShown<Table>(ROOMS, null, null)).toEqual({ kind: "rooms", rules: "classic" });
    expect(classicShown<Table>(null, null, "classic")).toEqual({ kind: "rooms", rules: "classic" });
    expect(classicShown(BOTS, { rules: "classic", level: "hard", table: TABLE, dealt: null }, "classic")).toEqual({ kind: "rooms", rules: "classic" });
  });

  it("shows the rooms of the seat's game, unless the address names a game's rooms", () => {
    expect(classicShown<Table>(null, null, "fives")).toEqual({ kind: "rooms", rules: "fives" });
    expect(classicShown<Table>(BOTS, null, "fives")).toEqual({ kind: "rooms", rules: "fives" });
    expect(classicShown<Table>(ROOMS, null, "fives")).toEqual({ kind: "rooms", rules: "classic" });
  });
});

/** The table's code on its way: the test decides when it comes, or that it does not. */
function loader() {
  const asked: { come: (table: Table) => void; fail: (reason: Error) => void }[] = [];
  const load = vi.fn(() => new Promise<Table>((come, fail) => asked.push({ come, fail })));
  return { load, asked };
}

function mount(load: () => Promise<Table>, { on = true, token }: { readonly on?: boolean; readonly token?: string } = {}) {
  return renderHook(() => useClassicStack(load, () => token, on));
}

/** The game server: what it was asked for, and each answer when the test gives it. */
function server() {
  const asked: { readonly body: unknown; readonly answer: (status: number, body: unknown) => void }[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
    new Promise<Response>((resolve) => asked.push({ body: JSON.parse(String(init.body)), answer: (status, body) => resolve(new Response(JSON.stringify(body), { status })) }))
  );
  return asked;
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The stack as a build with these switches has it: they are read once, when it loads. */
async function buildWith(fives: string | undefined): Promise<typeof import("../../lib/shell/useClassicStack")> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", "on");
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fives);
  const built = await import("../../lib/shell/useClassicStack");
  vi.unstubAllEnvs();
  return built;
}

describe("useClassicStack: the coin's games", () => {
  it.each([
    ["two games", undefined, ["classic", "poker", "classic"]],
    ["three with All Fives in the build", "on", ["classic", "fives", "poker"]]
  ])("are flipped through one after another, each flip counted and the last game kept on the device: %s", async (_, fives, met) => {
    const built = await buildWith(fives);
    const { result } = renderHook(() => built.useClassicStack(loader().load, () => undefined, true));
    const flipped = met.map(() => {
      act(() => result.current.lobby?.onSwitch());
      return result.current.lobby?.game;
    });
    expect(flipped).toEqual(met);
    expect(result.current.lobby?.flips).toBe(3);
    expect(window.localStorage.getItem("domino-poker-game")).toBe(met[2]);
  });
});

describe("useClassicStack: All Fives beside Classic Domino", () => {
  async function mountBoth(token?: string) {
    const { load, asked } = loader();
    const { useClassicStack: useStack } = await buildWith("on");
    return { ...renderHook(() => useStack(load, () => token, true)), load, asked };
  }

  it("keeps the points of each game: All Fives begins at 150, and Classic still has its 100 after it", async () => {
    const { result } = await mountBoth();
    expect(result.current.lobby?.targets).toEqual({ classic: 100, fives: 150 });
    act(() => result.current.lobby?.onTargetChange("fives", 250));
    expect(result.current.lobby?.targets).toEqual({ classic: 100, fives: 250 });
    expect(result.current.targets).toEqual({ classic: 100, fives: 250 });
  });

  it("flips the coin to a game that was named, and an ask for the game it shows is no flip", async () => {
    const { result } = await mountBoth();
    act(() => result.current.lobby?.onSwitch("fives"));
    act(() => result.current.lobby?.onSwitch("fives"));
    expect(result.current.lobby).toMatchObject({ game: "fives", flips: 1 });
    expect(window.localStorage.getItem("domino-poker-game")).toBe("fives");
  });

  it("asks the server for a match of All Fives, to its own points, and shows its table", async () => {
    const asked = server();
    const { result, asked: tables } = await mountBoth("token-1");
    act(() => result.current.lobby?.onStartBots("fives"));
    expect(window.location.hash).toBe("#fives");
    expect(result.current.lobby?.setup).toMatchObject({ rules: "fives", busy: false });
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    expect(asked.map(({ body }) => body)).toEqual([{ rules: "fives", target: 150, level: "hard" }]);
    await act(async () => {
      tables[0]!.come(TABLE);
      asked[0]!.answer(200, DEALT);
    });
    expect(result.current.shown).toEqual({ kind: "bots", rules: "fives", seed: null, level: "hard", table: TABLE, dealt: DEALT });
  });

  it.each([
    ["#fives", "fives"],
    ["#fives=seed-1", "fives"],
    ["#fives-rooms", "fives"],
    ["#classic-rooms", "classic"]
  ])("leaves %s for the lobby with the coin on %s", async (hash, game) => {
    window.history.replaceState(null, "", `/${hash}`);
    const { result } = await mountBoth();
    expect(result.current.shown).toMatchObject({ kind: hash.endsWith("rooms") ? "rooms" : "setup" });
    act(() => result.current.exit());
    expect(result.current.shown).toEqual({ kind: "none" });
    expect(result.current.lobby?.game).toBe(game);
    expect(window.location.hash).toBe("");
  });

  it("leaves a match when the address becomes the other game's: that one is set up anew", async () => {
    const { result, asked } = await mountBoth();
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown.kind).toBe("bots");
    address("#fives");
    expect(result.current.shown).toEqual({ kind: "setup", rules: "fives", busy: false });
    expect(result.current.lobby?.setup?.rules).toBe("fives");
  });
});

describe("useClassicStack: a seat at a room's table", () => {
  const visit = () => mount(loader().load).result;

  it("brings the player back to the rooms of the seat's game on the device's next visit, until the server knows of no seat", () => {
    const first = visit();
    act(() => first.current.onSeated(true, "fives"));
    expect(first.current.shown).toEqual({ kind: "rooms", rules: "fives" });
    cleanup();
    const { current } = visit();
    expect(current.shown).toEqual({ kind: "rooms", rules: "fives" });
    act(() => current.onSeated(false));
    cleanup();
    expect(visit().current.shown).toEqual({ kind: "none" });
  });

  it("takes a seat that was kept without its game for Classic's", () => {
    window.localStorage.setItem("domino-poker-classic-seat", "1");
    expect(visit().current.shown).toEqual({ kind: "rooms", rules: "classic" });
  });
});

describe("useClassicStack: a match against bots", () => {
  it("opens the setup over the lobby from the wheel, at the bots' address, and asks for no table yet", () => {
    const { load } = loader();
    const { result } = mount(load);
    expect(result.current.lobby?.setup).toBeNull();
    act(() => result.current.lobby?.onStartBots("classic"));
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: false });
    expect(result.current.lobby?.setup?.busy).toBe(false);
    expect(window.location.hash).toBe("#classic");
    expect(load).not.toHaveBeenCalled();
  });

  it("keeps the lobby and its setup while the confirmed match's table is on its way, then shows the table", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: true });
    expect(result.current.lobby?.setup?.busy).toBe(true);
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown).toEqual({ kind: "bots", rules: "classic", seed: null, level: "hard", table: TABLE, dealt: null });
    expect(result.current.lobby?.setup).toBeNull();
  });

  it("closes the setup into the lobby: the address is the lobby's and the coin shows Classic", () => {
    const { load } = loader();
    window.history.replaceState(null, "", "/#classic=seed-1");
    const { result } = mount(load);
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: false });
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
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    address("");
    expect(result.current.shown).toEqual({ kind: "none" });
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown).toEqual({ kind: "none" });
    act(() => result.current.lobby?.onStartBots("classic"));
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: false });
  });

  it("leaves the match with its address: after the system's Back from the table the next match is set up anew", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => asked[0]!.come(TABLE));
    expect(result.current.shown.kind).toBe("bots");
    address("");
    expect(result.current.shown).toEqual({ kind: "none" });
    act(() => result.current.lobby?.onStartBots("classic"));
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: false });
  });

  it("leaves the table by its own way out for the lobby, with no setup over it", async () => {
    const { load, asked } = loader();
    const { result } = mount(load);
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => asked[0]!.come(TABLE));
    act(() => result.current.exit());
    expect(result.current.shown).toEqual({ kind: "none" });
    expect(result.current.lobby?.setup).toBeNull();
  });

  it("waits for the table's code and the server's deals, whichever comes last, and opens the table with them", async () => {
    for (const last of ["code", "deals"]) {
      const asked = server();
      const { load, asked: tables } = loader();
      const { result, unmount } = mount(load, { token: "token-1" });
      act(() => result.current.lobby?.onStartBots("classic"));
      act(() => result.current.lobby?.onTargetChange("classic", 150));
      act(() => result.current.lobby?.setup?.onPlay("hard"));
      expect(asked.map(({ body }) => body)).toEqual([{ rules: "classic", target: 150, level: "hard" }]);
      const come = [() => tables[0]!.come(TABLE), () => asked[0]!.answer(200, DEALT)];
      if (last === "code") come.reverse();
      await act(async () => come[0]!());
      expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: true });
      await act(async () => come[1]!());
      expect(result.current.shown).toEqual({ kind: "bots", rules: "classic", seed: null, level: "hard", table: TABLE, dealt: DEALT });
      unmount();
      window.history.replaceState(null, "", "/");
    }
  });

  it("opens the table without the server's deals when it refuses", async () => {
    const asked = server();
    const { load, asked: tables } = loader();
    const { result } = mount(load, { token: "token-1" });
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => {
      tables[0]!.come(TABLE);
      asked[0]!.answer(429, { error: "rate_limited" });
    });
    expect(result.current.shown).toEqual({ kind: "bots", rules: "classic", seed: null, level: "easy", table: TABLE, dealt: null });
  });

  it("asks the server for nothing when the address gives the seed", async () => {
    const asked = server();
    const { load, asked: tables } = loader();
    window.history.replaceState(null, "", "/#classic=seed-1");
    const { result } = mount(load, { token: "token-1" });
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => tables[0]!.come(TABLE));
    expect(result.current.shown).toEqual({ kind: "bots", rules: "classic", seed: "seed-1", level: "easy", table: TABLE, dealt: null });
    expect(asked).toEqual([]);
  });

  it("gives a match no deals that were asked for another, closed before they came", async () => {
    const asked = server();
    const { load, asked: tables } = loader();
    const { result } = mount(load, { token: "token-1" });
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("hard"));
    address("");
    act(() => result.current.lobby?.onStartBots("classic"));
    act(() => result.current.lobby?.setup?.onPlay("easy"));
    await act(async () => {
      tables[0]!.come(TABLE);
      asked[0]!.answer(200, DEALT);
    });
    expect(result.current.shown).toEqual({ kind: "setup", rules: "classic", busy: true });
    await act(async () => {
      tables[1]!.come(TABLE);
      asked[1]!.answer(200, OTHER);
    });
    expect(result.current.shown).toEqual({ kind: "bots", rules: "classic", seed: null, level: "easy", table: TABLE, dealt: OTHER });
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
      const stack = useClassicStack(load, () => undefined, true);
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
    const { result } = mount(load, { on: false });
    expect(result.current.lobby).toBeNull();
    expect(result.current.shown).toEqual({ kind: "none" });
  });
});
