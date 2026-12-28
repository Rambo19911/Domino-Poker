// @vitest-environment happy-dom
import type { social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { CrestButton } from "../../components/teams/LobbyCrest";
import { friendTexts } from "../../lib/friends/texts";
import type { Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/en";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf, PUBLIC_KEY } from "../publicKey";

/** The way to one's team in the lobby: what is seen and said on it, and then in the whole game, where the numbers are the server's. */

const OWLS = { name: "Night Owls", tag: "OWL", crest: "/crest-of-owls.webp" };
const settle = (ms = 20): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));

afterEach(cleanup);

describe.each(["rim", "plate"] as const)("the crest on the %s", (place) => {
  type Values = Partial<Parameters<typeof CrestButton>[0]>;
  const onOpen = vi.fn();
  const crest = (values: Values = {}) => <CrestButton place={place} team={OWLS} unread={0} requests={0} isKnown locale="en" onOpen={onOpen} {...values} />;
  const button = (): HTMLButtonElement => document.querySelector("button")!;
  /** What is seen: the picture or the sign, the number, the dot; and what is read aloud. */
  const shown = () => ({
    picture: button().querySelector("img")?.getAttribute("src") ?? button().querySelector<HTMLElement>(".reliefIcon")?.dataset.icon,
    number: button().querySelector("b")?.textContent ?? null,
    dot: button().hasAttribute("data-dot"),
    said: button().getAttribute("aria-label")
  });
  const word = (): string | undefined => button().querySelector(":scope > span:last-child:not(:first-child)")?.textContent;

  beforeEach(() => onOpen.mockReset());

  it("is the sign of Teams and its word without a team", () => {
    render(crest({ team: null }));
    expect(shown()).toEqual({ picture: "teams", number: null, dot: false, said: "Teams" });
    expect(word()).toBe("Teams");
    expect(button().title).toBe("");
  });

  it("is the team's own crest, under its name", () => {
    render(crest());
    expect(shown()).toEqual({ picture: OWLS.crest, number: null, dot: false, said: "Night Owls" });
    expect(button().title).toBe("Night Owls [OWL]");
    // Beside the player's own name there is no room for another.
    expect(word()).toBe(place === "plate" ? "Night Owls" : undefined);
  });

  it("has a dot for what is new, and says so", async () => {
    render(crest({ unread: 4 }));
    expect(shown()).toEqual({ picture: OWLS.crest, number: null, dot: true, said: "Night Owls" });
    await vi.waitFor(() => expect(shown().said).toBe("Night Owls: something new"));
  });

  it("has the number of what waits for the leader, and no dot beside it", async () => {
    const { rerender } = render(crest({ unread: 4, requests: 3 }));
    await vi.waitFor(() => expect(shown()).toEqual({ picture: OWLS.crest, number: "3", dot: false, said: "Night Owls: 3 requests" }));
    rerender(crest({ unread: 4, requests: 1 }));
    expect(shown()).toMatchObject({ number: "1", said: "Night Owls: 1 request" });
    rerender(crest({ unread: 4 }));
    expect(shown()).toMatchObject({ number: null, dot: true, said: "Night Owls: something new" });
    rerender(crest());
    expect(shown()).toMatchObject({ number: null, dot: false, said: "Night Owls" });
  });

  it("says it in the language of the page, also after that has changed", async () => {
    const { rerender } = render(crest({ requests: 3 }));
    await vi.waitFor(() => expect(shown().said).toBe("Night Owls: 3 requests"));
    rerender(crest({ requests: 3, locale: "lv" satisfies Locale }));
    await vi.waitFor(() => expect(shown().said).toBe("Night Owls: 3 lūgumi"));
  });

  it("keeps to the name when the words cannot come: the connection is gone", async () => {
    vi.resetModules();
    vi.doMock("../../lib/teams/newsTexts", () => Promise.reject(new Error("offline")));
    const { CrestButton: Fresh } = await import("../../components/teams/LobbyCrest");
    render(<Fresh place={place} team={OWLS} unread={1} requests={0} isKnown locale="en" onOpen={onOpen} />);
    await settle();
    expect(shown()).toMatchObject({ dot: true, said: "Night Owls" });
    vi.doUnmock("../../lib/teams/newsTexts");
  });

  it("is a place alone until it is known who looks", () => {
    const { rerender } = render(crest({ team: null, isKnown: false }));
    expect(button().disabled).toBe(true);
    rerender(crest({ team: null }));
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe("the way to one's team in the lobby", () => {
  const crests = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".lobbyCrestRim, .lobbyCrestPlate")];
  const windows = (): string[] => screen.queryAllByRole("dialog").map(({ className }) => className);
  /** Who the page's token belongs to: an account, or nobody; or the server has not said yet. */
  let who: "account" | "nobody" | "not said";

  async function load(): Promise<void> {
    render(<AppShell />);
    await settle();
  }

  beforeEach(() => {
    who = "account";
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("domino-poker-locale", "en");
    localStorage.setItem("domino-poker-auth-token", "token-1");
    stubSockets();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (new URL(url).pathname === "/friends/invite/K7QM2X") return Promise.resolve(Response.json({ player: { u: keyOf("joao"), name: "JoaoR", avatar: "avatar-03" } }));
      if (new URL(url).pathname !== "/auth/me" || who === "not said") return new Promise(() => undefined);
      if (who === "nobody") return Promise.resolve(Response.json({ error: "unauthorized" }, { status: 401 }));
      return Promise.resolve(Response.json({ user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" }, stats: null, balance: 5_000 }));
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stands by the profile, and first of a phone's small plates", async () => {
    await load();
    expect(crests().map(({ disabled }) => disabled)).toEqual([false, false]);
    expect(document.querySelector(".lobbyProfile")?.nextElementSibling).toBe(crests()[0]);
    expect(document.querySelector(".lobbyPlates button")).toBe(crests()[1]);
  });

  it.each([0, 1])("asks a guest to register, and says why (button %i)", async (nth) => {
    localStorage.removeItem("domino-poker-auth-token");
    await load();
    expect(document.querySelector(".lobbyProfile")).toBeNull();
    await vi.waitFor(() => {
      fireEvent.click(crests()[nth]!);
      expect(screen.queryByText(friendTexts("en")("reasonTeam"))).not.toBeNull();
    });
    expect(windows()).toEqual([expect.stringContaining("authDialog")]);
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
  });

  it("tells a guest who came by a friend's link of that friend instead, as every way to register does", async () => {
    localStorage.removeItem("domino-poker-auth-token");
    window.history.replaceState(null, "", "/#friend=K7QM2X");
    await load();
    await vi.waitFor(() => {
      fireEvent.click(crests()[0]!);
      expect(screen.queryByText(friendTexts("en")("reasonFriendLink", { name: "JoaoR" }))).not.toBeNull();
    });
    expect(screen.queryByText(friendTexts("en")("reasonTeam"))).toBeNull();
  });

  it("asks nobody who has an account to register, nor one who is not known yet", async () => {
    await load();
    for (const crest of crests()) fireEvent.click(crest);
    expect(windows()).toEqual([]);
    cleanup();
    who = "not said";
    await load();
    expect(crests().map(({ disabled }) => disabled)).toEqual([true, true]);
  });

  it("shows what the server has counted for this account, and nothing once its line is gone", async () => {
    await load();
    const line = StubSocket.all.find(({ url }) => url.endsWith("/social"))!;
    const tell = (unread: { readonly team: number; readonly teamRequests: number }): void =>
      act(() => line.emit({ type: "SOCIAL_STATE", now: 1, online: [{ u: keyOf("anna"), friend: false, online: true, place: null }], unread: { letters: 0, requests: 0, friends: 0, ...unread } } satisfies social.ServerMessage));
    const marks = () => crests().map((crest) => [crest.querySelector("b")?.textContent ?? null, crest.hasAttribute("data-dot")]);
    expect(marks()).toEqual([[null, false], [null, false]]);
    act(() => void line.up());
    tell({ team: 5, teamRequests: 0 });
    expect(marks()).toEqual([[null, true], [null, true]]);
    tell({ team: 5, teamRequests: 12 });
    expect(marks()).toEqual([["12", false], ["12", false]]);
    act(() => line.end(4004));
    expect(marks()).toEqual([[null, false], [null, false]]);
  });
});
