// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { friendTexts } from "../../lib/friends/texts";
import { shopTexts } from "../../lib/store/texts";
import { en } from "../../lib/locales/en";
import { PUBLIC_KEY } from "../publicKey";

/**
 * A guest who has to sign in on the way to somewhere, in the whole game with only the server's answers made up. Most
 * go the Store's way: its "Create a free account to buy".
 */

const MINUTE = 60_000;
const NOON = Date.parse("2026-12-27T12:00:00Z");
/** What the next try to sign in is answered with. */
let answer: () => Response | Promise<Response>;
/** Whether the server knows the account of the page's token. */
let isKnown: boolean;
/** The server has not said yet who the page's token belongs to. */
let isSilent: boolean;
const accepted = (): Response => Response.json({ token: "token-1", user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" } });

const at = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(20)));
async function press(button: HTMLElement): Promise<void> {
  fireEvent.click(button);
  await settle();
}
/** The windows on the page. */
const windows = (): string[] => screen.queryAllByRole("dialog").map((dialog) => ["authDialog", "storeDialog", "friendsDialog"].find((name) => dialog.classList.contains(name)) ?? dialog.className);

/** The page comes, or comes anew: what it knew is gone but for what the browser keeps. */
async function load(): Promise<void> {
  cleanup();
  render(<AppShell />);
  await settle();
}
async function wantToBuy(): Promise<void> {
  await press(at(".lobbyStoreButton"));
  await press(screen.getByRole("button", { name: shopTexts("en")("guestBuy") }));
  expect(windows()).toEqual(["authDialog"]);
}
async function signIn(way: string = en.logIn): Promise<void> {
  await press(screen.getByRole("tab", { name: way }));
  fireEvent.submit(at(".authDialog form"));
  await settle();
}
/** Signs in by the lobby's own button, which leads nowhere by itself. */
async function signInFromTheBar(): Promise<void> {
  await press(at(".lobbyLoginButton"));
  await signIn();
}
async function logOut(): Promise<void> {
  await press(at(".lobbyProfile"));
  await press(screen.getByRole("button", { name: en.logOut }));
  expect(windows()).toEqual([]);
}

/** Another tab took a reward: the lobby asks for its account anew. */
const tellOfAnotherTab = (): boolean => window.dispatchEvent(new StorageEvent("storage", { key: "domino-poker-reward-taken" }));

beforeEach(async () => {
  vi.useFakeTimers({ now: NOON });
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("domino-poker-locale", "en");
  answer = accepted;
  isKnown = true;
  isSilent = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const path = new URL(url).pathname;
    if (path === "/auth/register" || path === "/auth/login") return Promise.resolve(answer());
    if (path === "/auth/me" && isSilent) return new Promise(() => undefined);
    if (path === "/auth/me" && !isKnown) return Promise.resolve(Response.json({ error: "unauthorized" }, { status: 401 }));
    if (path === "/auth/me") return Promise.resolve(Response.json({ user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" }, stats: null, balance: 5_000 }));
    if (path === "/auth/logout") return Promise.resolve(Response.json({ ok: true }));
    return new Promise(() => undefined);
  }));
  await load();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("who has to sign in on the way to somewhere", () => {

  it.each([en.register, en.logIn])("gets there by itself after signing in under %s", async (way) => {
    await wantToBuy();
    await signIn(way);
    expect(windows()).toEqual(["storeDialog"]);
  });

  it("gets there after a try that was refused", async () => {
    answer = () => Response.json({ error: "invalid_credentials" }, { status: 401 });
    await wantToBuy();
    await signIn();
    expect(windows()).toEqual(["authDialog"]);
    answer = accepted;
    await signIn();
    expect(windows()).toEqual(["storeDialog"]);
  });

  it("gets there when the page was loaded anew on the way", async () => {
    await wantToBuy();
    await load();
    expect(windows()).toEqual([]);
    await signInFromTheBar();
    expect(windows()).toEqual(["storeDialog"]);
  });

  it("meets the window on Register, as the button said, without a line over the fields; the lobby's own button leads to Log in", async () => {
    await wantToBuy();
    expect(screen.getByRole("dialog", { name: en.account })).toBeTruthy();
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("#auth-dialog-reason")).toBeNull();
    await press(screen.getByRole("button", { name: en.close }));
    await press(at(".lobbyLoginButton"));
    expect(screen.getByRole("tab", { name: en.logIn }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("Friends, for whoever has no account", () => {
  const friends = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".lobbyFriendsButton, .lobbyFriendsPlate")];
  const reason = (): HTMLElement | null => screen.queryByText(friendTexts("en")("reasonFriends"));

  it.each([0, 1])("asks for one, says why, and goes on once there is one (button %i)", async (nth) => {
    friends()[nth]!.focus();
    await press(friends()[nth]!);
    expect(windows()).toEqual(["authDialog"]);
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
    expect(reason()).toBeTruthy();
    await signIn(en.register);
    expect(windows()).toEqual(["friendsDialog"]);
    expect(at(".lobbyProfile").textContent).toContain("Marta");
    await press(screen.getByRole("button", { name: en.close }));
    expect(windows()).toEqual([]);
    expect(document.activeElement).toBe(friends()[nth]);
    await press(friends()[nth]!);
    expect(windows()).toEqual(["friendsDialog"]);
  });

  it("is a window of the account: it goes when the account is signed out elsewhere", async () => {
    await press(friends()[0]!);
    await signIn(en.register);
    expect(windows()).toEqual(["friendsDialog"]);
    isKnown = false;
    tellOfAnotherTab();
    await act(async () => void (await vi.advanceTimersByTimeAsync(400)));
    expect(windows()).toEqual([]);
  });

  it("does not ask an account whose name has not come yet: until then there is only its place", async () => {
    localStorage.setItem("domino-poker-auth-token", "token-1");
    isSilent = true;
    await load();
    expect(friends().map(({ disabled }) => disabled)).toEqual([true, true]);
    await press(friends()[0]!);
    expect(windows()).toEqual([]);
    isSilent = false;
    await load();
    expect(friends().map(({ disabled }) => disabled)).toEqual([false, false]);
  });
});

describe("where a guest was going is forgotten", () => {
  it("when the window is closed without signing in", async () => {
    await wantToBuy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await settle();
    await signInFromTheBar();
    expect(windows()).toEqual([]);
  });

  it("when it was closed before the answer came, though there is an account then", async () => {
    let arrive: (response: Response) => void = () => undefined;
    answer = () => new Promise((resolve) => (arrive = resolve));
    await wantToBuy();
    await signIn();
    await press(screen.getByRole("button", { name: en.close }));
    arrive(accepted());
    await settle();
    expect(windows()).toEqual([]);
    expect(at(".lobbyProfile").textContent).toContain("Marta");
  });

  it("once it was used: the next account stays in the lobby", async () => {
    await wantToBuy();
    await signIn();
    await press(screen.getByRole("button", { name: en.close }));
    await logOut();
    await signInFromTheBar();
    expect(windows()).toEqual([]);
  });

  it("when the page comes back with an account already, however that one is signed out", async () => {
    await wantToBuy();
    localStorage.setItem("domino-poker-auth-token", "signed-in-elsewhere");
    await load();
    expect(windows()).toEqual([]);
    isKnown = false;
    // The lobby asks for the account again, and the server knows it no more: no window has been open.
    tellOfAnotherTab();
    await settle();
    isKnown = true;
    await signInFromTheBar();
    expect(windows()).toEqual([]);
  });

  it("after half an hour", async () => {
    await wantToBuy();
    vi.setSystemTime(NOON + 29 * MINUTE);
    await load();
    await signInFromTheBar();
    expect(windows()).toEqual(["storeDialog"]);
    await press(screen.getByRole("button", { name: en.close }));
    await logOut();
    vi.setSystemTime(NOON);
    await wantToBuy();
    vi.setSystemTime(NOON + 31 * MINUTE);
    await load();
    await signInFromTheBar();
    expect(windows()).toEqual([]);
  });
});
