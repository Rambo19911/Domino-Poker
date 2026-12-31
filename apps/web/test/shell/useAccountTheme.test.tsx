// @vitest-environment happy-dom
import type { LoadoutChoice } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_TOKEN_STORAGE_KEY, type AuthStatus } from "../../lib/auth/useAuthUser";
import { useAccountTheme } from "../../lib/shell/useAccountTheme";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import { THEME_STORAGE_KEY, tryTheme } from "../../lib/theme";
import { PUBLIC_KEY } from "../publicKey";
import { purseOf } from "../purse";

/** The server's side of an account. */
interface Account {
  owned: string[];
  worn: LoadoutChoice;
  /** Whether the player has ever chosen. */
  saved: boolean;
}

let accounts: Record<string, Account>;
let puts: LoadoutChoice[];
let refuse: "nothing" | "put" | "read";
/** Holds every PUT back until it is let go. */
let held: (() => void)[] | null;

async function answer(url: string, init: RequestInit): Promise<Response> {
  const id = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
  const account = accounts[id];
  if (account === undefined || (refuse === "read" && init.method === "GET")) return Response.json({}, { status: 500 });
  if (url.endsWith("/store/owned")) return Response.json({ owned: account.owned });
  if (init.method === "PUT") {
    const { loadout } = JSON.parse(String(init.body)) as { loadout: LoadoutChoice };
    puts.push(loadout);
    if (held !== null) await new Promise<void>((resolve) => held?.push(resolve));
    if (refuse === "put") return Response.json({ error: "internal_error" }, { status: 500 });
    Object.assign(account, { worn: loadout, saved: true });
  }
  return Response.json({ loadout: account.worn, public: {}, saved: account.saved });
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const applyBalance = purseOf();
const tokenOf: Record<string, () => string> = { u1: () => "u1", u2: () => "u2" };

interface Session {
  readonly status: AuthStatus;
  readonly id?: string;
}
const GUEST: Session = { status: "anonymous" };
const signedIn = (id = "u1"): Session => ({ status: "authenticated", id });

/** The page as it loads: the look kept in the browser is on it before anything is asked. */
async function page(session: Session = signedIn()) {
  const kept = localStorage.getItem(THEME_STORAGE_KEY);
  if (kept === null) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = kept;
  const view = renderHook(
    ({ status, id }: Session) => {
      const store = usePlayerStore({
        status,
        user: id === undefined ? null : { id, publicKey: PUBLIC_KEY, username: id, avatar: "avatar-01" },
        getToken: (id === undefined ? undefined : tokenOf[id]) ?? noToken,
        applyBalance
      });
      useAccountTheme(status, store);
      return store;
    },
    { initialProps: session }
  );
  await settle();
  return {
    store: () => view.result.current,
    leave: view.unmount,
    async become(next: Session) {
      view.rerender(next);
      await settle();
    }
  };
}
const noToken = (): undefined => undefined;

const look = (): string => document.documentElement.dataset.theme ?? "default";
const kept = (): string | null => localStorage.getItem(THEME_STORAGE_KEY);

beforeEach(() => {
  accounts = { u1: { owned: ["theme.rain", "theme.bubbles"], worn: {}, saved: false }, u2: { owned: [], worn: {}, saved: false } };
  puts = [];
  refuse = "nothing";
  held = null;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(answer));
});

afterEach(() => {
  cleanup();
  tryTheme(null);
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

describe("the theme of an account", () => {
  it("comes to a browser that has never had it, and is kept there for the next load", async () => {
    accounts.u1 = { owned: ["theme.rain"], worn: { theme: "theme.rain" }, saved: true };
    await page();
    expect(look()).toBe("rain");
    expect(kept()).toBe("rain");
    expect(puts).toEqual([]);
  });

  it("wins over the browser's, also when it is the standard look", async () => {
    accounts.u1 = { owned: ["theme.rain"], worn: {}, saved: true };
    localStorage.setItem(THEME_STORAGE_KEY, "rain");
    await page();
    expect(look()).toBe("default");
    expect(kept()).toBeNull();
    expect(puts).toEqual([]);
  });

  it("is on the page as soon as it is put on, and goes with what else is worn", async () => {
    accounts.u1 = { owned: ["theme.rain", "frame.clockwork"], worn: { frame: "frame.clockwork" }, saved: true };
    held = [];
    const { store } = await page();
    act(() => void store().wear("theme", "theme.rain"));
    expect(look()).toBe("rain");
    held.shift()?.();
    await settle();
    expect(accounts.u1.worn).toEqual({ frame: "frame.clockwork", theme: "theme.rain" });
    expect(look()).toBe("rain");
  });

  it("leaves the page again when it could not be saved", async () => {
    accounts.u1 = { owned: ["theme.rain", "theme.bubbles"], worn: { theme: "theme.bubbles" }, saved: true };
    refuse = "put";
    const { store } = await page();
    await act(async () => void (await store().wear("theme", "theme.rain")));
    expect(look()).toBe("bubbles");
    expect(kept()).toBe("bubbles");
  });

  it("can be the look of a season, which is earned", async () => {
    accounts.u1 = { owned: ["reward.theme.winter"], worn: { theme: "reward.theme.winter" }, saved: true };
    await page();
    expect(look()).toBe("winter");
    expect(kept()).toBe("winter");
  });

  it("comes back after another was tried on, of which neither the account nor the browser hears", async () => {
    accounts.u1 = { owned: ["theme.rain"], worn: { theme: "theme.rain" }, saved: true };
    const { store } = await page();
    tryTheme("winter");
    await act(async () => void (await store().load()));
    expect(look()).toBe("winter");
    expect(kept()).toBe("rain");
    expect(puts).toEqual([]);
    tryTheme(null);
    expect(look()).toBe("rain");
  });

  it("is the standard look when this page does not know it", async () => {
    accounts.u1 = { owned: ["theme.future"], worn: { theme: "theme.future" }, saved: true };
    await page();
    expect(look()).toBe("default");
  });

  it("stays as the browser has it while the account cannot be read", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "rain");
    refuse = "read";
    await page();
    expect(look()).toBe("rain");
    expect(kept()).toBe("rain");
  });
});

describe("Crystal Cave, which is its player's for as long as they are in a team that has it", () => {
  const CAVE = "reward.theme.crystal-cave";
  /** What the server says of who wears it, and once they have left the team: it leaves out what is not theirs, and keeps the choice itself. */
  const inTeam = (): Account => ({ owned: ["theme.rain", CAVE], worn: { theme: CAVE }, saved: true });
  const outside = (): Account => ({ owned: ["theme.rain"], worn: {}, saved: true });

  it("gives way to the standard look when they leave, not to one they wore before, and the browser keeps nothing of it", async () => {
    accounts.u1 = { owned: ["theme.rain", CAVE], worn: { theme: "theme.rain" }, saved: true };
    const { store, leave } = await page();
    await act(async () => void (await store().wear("theme", CAVE)));
    expect([look(), kept()]).toEqual(["crystal-cave", "crystal-cave"]);
    puts = [];
    // The page hears that something about their team has changed, and asks anew (useCrestNews).
    accounts.u1 = outside();
    await act(async () => void (await store().load()));
    expect([look(), kept()]).toEqual(["default", null]);
    leave();
    await page();
    expect(look()).toBe("default");
    expect(puts, "nothing is chosen for them").toEqual([]);
  });

  it("goes as well when they left while the page was closed", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "crystal-cave");
    accounts.u1 = outside();
    await page();
    expect([look(), kept(), puts]).toEqual(["default", null, []]);
  });

  it("is back by itself when they are in such a team again", async () => {
    accounts.u1 = outside();
    const { store } = await page();
    accounts.u1 = inTeam();
    await act(async () => void (await store().load()));
    expect([look(), kept(), puts]).toEqual(["crystal-cave", "crystal-cave", []]);
  });
});

describe("a theme chosen before accounts kept it", () => {
  beforeEach(() => localStorage.setItem(THEME_STORAGE_KEY, "rain"));

  it("moves from the browser to the account, once", async () => {
    const first = await page();
    expect(puts).toEqual([{ theme: "theme.rain" }]);
    expect(look()).toBe("rain");
    first.leave();
    await page();
    expect(puts).toHaveLength(1);
    expect(look()).toBe("rain");
  });

  it("does not move when the account does not own it: the page has the standard look", async () => {
    accounts.u1 = { owned: ["theme.bubbles"], worn: {}, saved: false };
    await page();
    expect(puts).toEqual([]);
    expect(look()).toBe("default");
    expect(kept()).toBeNull();
  });

  it("does not move when it is a season's that the account has not earned", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "winter");
    await page();
    expect(puts).toEqual([]);
    expect(look()).toBe("default");
    expect(kept()).toBeNull();
  });

  it("is not lost when it could not be saved, and moves the next time", async () => {
    refuse = "put";
    const first = await page();
    expect(look()).toBe("rain");
    expect(kept()).toBe("rain");
    first.leave();
    refuse = "nothing";
    await page();
    expect(accounts.u1).toMatchObject({ worn: { theme: "theme.rain" }, saved: true });
  });

  it("is not lost when the page is loaded again before the server has answered", async () => {
    held = [];
    const first = await page();
    expect(kept()).toBe("rain");
    first.leave();
    held = null;
    await page();
    expect(accounts.u1?.worn).toEqual({ theme: "theme.rain" });
    expect(look()).toBe("rain");
  });

  it("gives way to what was chosen in another tab meanwhile", async () => {
    refuse = "put";
    const { store } = await page();
    refuse = "nothing";
    accounts.u1 = { owned: ["theme.rain"], worn: {}, saved: true };
    await act(async () => void (await store().load()));
    expect(puts).toHaveLength(1);
    expect(look()).toBe("default");
  });

  it("gives way to a choice made while it is on its way", async () => {
    held = [];
    const { store } = await page();
    act(() => void store().wear("theme", undefined));
    expect(look()).toBe("default");
    held.shift()?.();
    await settle();
    held.shift()?.();
    await settle();
    expect(accounts.u1).toMatchObject({ worn: {}, saved: true });
    expect(look()).toBe("default");
    expect(kept()).toBeNull();
  });

  it("goes along with the next thing put on when it could not be saved by itself", async () => {
    accounts.u1 = { owned: ["theme.rain", "frame.clockwork"], worn: {}, saved: false };
    refuse = "put";
    const { store } = await page();
    refuse = "nothing";
    await act(async () => void (await store().wear("frame", "frame.clockwork")));
    expect(accounts.u1.worn).toEqual({ frame: "frame.clockwork", theme: "theme.rain" });
    expect(look()).toBe("rain");
  });
});

describe("the theme of nobody", () => {
  it("is the standard look: a paid one goes with the account that signs out, and the next does not see it", async () => {
    accounts.u1 = { owned: ["theme.rain"], worn: { theme: "theme.rain" }, saved: true };
    const { become } = await page();
    await become(GUEST);
    expect(look()).toBe("default");
    expect(kept()).toBeNull();
    await become(signedIn("u2"));
    expect(look()).toBe("default");
    expect(puts).toEqual([]);
    await become(GUEST);
    await become(signedIn("u1"));
    expect(look()).toBe("rain");
  });

  it("leaves the look of whoever has signed in meanwhile in another tab to the next load", async () => {
    accounts.u1 = { owned: ["theme.bubbles"], worn: { theme: "theme.bubbles" }, saved: true };
    const { become } = await page();
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "u2");
    localStorage.setItem(THEME_STORAGE_KEY, "rain");
    await become(GUEST);
    expect([look(), kept()]).toEqual(["default", "rain"]);
  });

  it("is not touched before it is known who is here", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "rain");
    await page({ status: "loading" });
    expect(look()).toBe("rain");
    expect(kept()).toBe("rain");
  });
});
