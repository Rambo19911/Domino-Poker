// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { PersonName } from "../../components/profile/PersonName";
import { PlayerWindows } from "../../components/profile/PlayerWindows";
import { GuestAsksContext } from "../../lib/friends/guestAsks";
import { friendTexts } from "../../lib/friends/texts";
import { en } from "../../lib/locales/en";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf, PUBLIC_KEY } from "../publicKey";

/** A guest wants somebody they see in a lobby as a friend: the whole game, with only the server's answers made up. */

const ANNA = { u: keyOf("Anna"), name: "Anna", avatar: "avatar-03" };
const NOBODY = { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" };
const reason = friendTexts("en")("reasonFriends");
/** What was asked of whom, with whose token. */
let asked: { readonly player: string; readonly by: string | undefined }[];
/** What the ask comes to. */
let answer: () => Response;
/** The server does not say yet whose the account is that the page came with. */
let isSilent: boolean;

const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(20)));
async function press(button: HTMLElement): Promise<void> {
  fireEvent.click(button);
  await settle();
}
const windows = (): string[] => screen.queryAllByRole("dialog").map(({ classList }) => ["authDialog", "friendsDialog", "leaderboardDialog", "playerCardDialog"].find((name) => classList.contains(name)) ?? classList.value);
const friendsWindow = () => within(document.querySelector<HTMLElement>(".friendsDialog")!);

function serverSays(address: string, init: RequestInit = {}): Response | Promise<Response> {
  const { pathname } = new URL(address);
  const by = (init.headers as Record<string, string> | undefined)?.authorization;
  const user = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" };
  if (pathname === "/auth/register") return Response.json({ token: "token-1", user });
  if (pathname === "/auth/me" && isSilent) return new Promise(() => undefined);
  if (pathname === "/auth/me") return Response.json({ user, stats: null, balance: 5_000 });
  if (pathname === "/auth/leaderboard") return Response.json({ entries: [{ rank: 1, publicKey: ANNA.u, username: ANNA.name, avatar: ANNA.avatar, avatarVersion: 0, gamesPlayed: 40, wins: 30, losses: 10, winRate: 0.75, language: "en" }], me: { status: "anonymous" }, minGames: 5 });
  if (pathname === "/friends/ask") {
    asked.push({ player: (JSON.parse(String(init.body)) as { player: string }).player, by });
    return answer();
  }
  if (pathname === "/friends/invite/K7QM2X") return Response.json({ player: { u: keyOf("Carl"), name: "Carl", avatar: "avatar-04" } });
  if (pathname === "/friends") return Response.json(asked.length === 0 ? NOBODY : { ...NOBODY, asked: [ANNA] });
  return new Promise(() => undefined);
}

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-28T12:00:00Z") });
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("domino-poker-locale", "en");
  asked = [];
  isSilent = false;
  answer = () => Response.json({ answer: "asked" });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => serverSays(address, init));
  stubSockets();
  render(<AppShell />);
  await settle();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openCard(): Promise<void> {
  await press(screen.getAllByRole("button", { name: en.leaderboard })[0]!);
  await press(document.querySelector<HTMLElement>(".leaderboardDialog .openPlayer")!);
  expect(windows()).toEqual(["playerCardDialog"]);
}
async function register(): Promise<void> {
  fireEvent.submit(document.querySelector(".authDialog form")!);
  await settle();
  await settle();
}

describe("a guest presses Add friend on a card in the lobby", () => {
  it("and registers, told why; then the ask is on its way, and Friends shows it", async () => {
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    expect(windows()).toEqual(["authDialog"]);
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText(reason)).not.toBeNull();
    expect(asked).toEqual([]);
    await register();
    expect(windows()).toEqual(["friendsDialog"]);
    expect(asked).toEqual([{ player: ANNA.u, by: "Bearer token-1" }]);
    expect(friendsWindow().queryByText("Anna has been asked")).not.toBeNull();
    expect(friendsWindow().getAllByRole("listitem")[0]!.textContent).toContain("has not answered yet");
  });

  it("the ask is sent once: neither a card opened from Friends nor Friends opened again sends it anew", async () => {
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    await register();
    await press(document.querySelector<HTMLElement>(".friendsDialog .openPlayer")!);
    await press(screen.getByRole("button", { name: en.close }));
    await press(screen.getByRole("button", { name: en.close }));
    expect(windows()).toEqual([]);
    await press(document.querySelector<HTMLElement>(".lobbyFriendsButton")!);
    expect(windows()).toEqual(["friendsDialog"]);
    expect(asked).toHaveLength(1);
    expect(friendsWindow().queryByText("Anna has been asked")).toBeNull();
  });

  it("an ask that comes to nothing says why", async () => {
    answer = () => Response.json({ error: "their_full" }, { status: 409 });
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    await register();
    expect(friendsWindow().queryByText(friendTexts("en")("theirListFull", { name: "Anna" }))).not.toBeNull();
  });

  it("who came by a friend's link still reads whose friend the account makes them, and both are asked", async () => {
    cleanup();
    window.history.replaceState(null, "", "/#friend=K7QM2X");
    render(<AppShell />);
    await settle();
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    expect(windows()).toEqual(["authDialog"]);
    expect([screen.queryByText("Create an account to be friends with Carl") === null, screen.queryByText(reason)]).toEqual([false, null]);
    await register();
    expect([windows(), asked.map(({ player }) => player)]).toEqual([["friendsDialog"], [ANNA.u]]);
  });

  it("nobody is asked by who closes the window and registers later", async () => {
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await settle();
    await press(document.querySelector<HTMLElement>(".lobbyFriendsButton")!);
    await register();
    expect([windows(), asked]).toEqual([["friendsDialog"], []]);
  });

  it("the page may be loaded anew on the way, and what it kept is not believed as it is", async () => {
    await openCard();
    await press(screen.getByRole("button", { name: "Add friend" }));
    const kept = sessionStorage.getItem("domino-poker-after-auth")!;
    for (const [written, asks] of [[kept, 1], [kept.replace(ANNA.u, "nobody"), 0]] as const) {
      cleanup();
      localStorage.removeItem("domino-poker-auth-token");
      asked = [];
      sessionStorage.setItem("domino-poker-after-auth", written);
      render(<AppShell />);
      await settle();
      await press(document.querySelector<HTMLElement>(".lobbyLoginButton")!);
      await press(screen.getByRole("tab", { name: en.register }));
      await register();
      expect([windows(), asked.length]).toEqual([["friendsDialog"], asks]);
    }
  });
});

describe("a guest presses Add friend on a card in the multiplayer lobby", () => {
  const theirCard = () => within(document.querySelector<HTMLElement>(".playerCardDialog")!);
  /** The server of the games welcomes whoever has come: again for each account. */
  async function welcome(...more: readonly object[]): Promise<void> {
    const games = StubSocket.all.filter(({ url }) => url.endsWith("/ws")).at(-1)!;
    await act(async () => void games.up());
    await act(async () => more.forEach((frame) => games.emit(frame)));
    await settle();
  }
  const SAID = { type: "CHAT_HISTORY", messages: [{ id: "m1", scope: "lobby", authorDisplayId: "Anna", publicKey: ANNA.u, text: "Hello", createdAt: 1 }] };
  const ROOM = {
    id: "room-1", code: "ABCD2345", visibility: "private", isPrivate: true, status: "WAITING", seatsFilled: 2, seatsTotal: 4, hostDisplayId: "#1", createdAt: 0, expiresAt: Date.parse("2026-12-28T13:00:00Z"), numberOfRounds: 1, entryFee: 0, pot: 0,
    seats: [0, 1, 2, 3].map((index) => ({ index, kind: index < 2 ? "human" : "empty", displayId: ["#1", "Anna"][index], publicKey: index === 1 ? ANNA.u : undefined, isHost: index === 0, isAI: false }))
  };
  async function openTheirCard(...more: readonly object[]): Promise<void> {
    await press(screen.getAllByRole("button", { name: en.modeMultiplayer })[0]!);
    await welcome(SAID, ...more);
    await press(document.querySelector<HTMLElement>(".mpLobby .openPlayer")!);
    expect(windows()).toEqual(["playerCardDialog"]);
  }

  it("and registers over the card, told why; then the ask is on its way, and the card shows it", async () => {
    await openTheirCard();
    await press(theirCard().getByRole("button", { name: "Add friend" }));
    expect(windows()).toEqual(["playerCardDialog", "authDialog"]);
    expect(screen.getByRole("tab", { name: en.register }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText(reason)).not.toBeNull();
    expect(asked).toEqual([]);
    await register();
    await welcome();
    expect(asked).toEqual([{ player: ANNA.u, by: "Bearer token-1" }]);
    expect(windows()).toEqual(["playerCardDialog"]);
    expect(theirCard().getByRole("status").textContent).toBe("Asked");
  });

  it("nobody is asked by who closes the window", async () => {
    await openTheirCard();
    await press(theirCard().getByRole("button", { name: "Add friend" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await settle();
    expect(windows()).toEqual(["playerCardDialog"]);
    expect(theirCard().queryByRole("button", { name: "Add friend" })).not.toBeNull();
    expect(asked).toEqual([]);
  });

  it("who came by a friend's link reads whose friend the account makes them", async () => {
    cleanup();
    window.history.replaceState(null, "", "/#friend=K7QM2X");
    render(<AppShell />);
    await settle();
    await openTheirCard();
    await press(theirCard().getByRole("button", { name: "Add friend" }));
    expect([screen.queryByText("Create an account to be friends with Carl") === null, screen.queryByText(reason)]).toEqual([false, null]);
  });

  it("who has an account is not taken for a guest while it is not known yet whose it is", async () => {
    cleanup();
    localStorage.setItem("domino-poker-auth-token", "token-1");
    isSilent = true;
    render(<AppShell />);
    await settle();
    await openTheirCard();
    expect(theirCard().queryByRole("button", { name: "Add friend" })).toBeNull();
  });

  it("is offered nothing with a seat, which a new account would cost", async () => {
    await openTheirCard({ type: "ROOM_JOINED", room: ROOM });
    expect(theirCard().queryByRole("button", { name: "Add friend" })).toBeNull();
  });
});

it("the card goes with the press where another window tells what came of the ask", async () => {
  cleanup();
  const ask = vi.fn();
  render(
    <GuestAsksContext.Provider value={{ ask, isCardKept: false }}>
      <PlayerWindows labels={en} playClick={() => undefined}><PersonName name="Anna" publicKey={ANNA.u} /></PlayerWindows>
    </GuestAsksContext.Provider>
  );
  await press(document.querySelector<HTMLElement>(".openPlayer")!);
  await press(screen.getByRole("button", { name: "Add friend" }));
  expect(ask.mock.calls).toEqual([[expect.objectContaining({ u: ANNA.u, name: "Anna" }), reason]]);
  expect(windows()).toEqual([]);
});
