// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import "../../lib/friends/texts";
import { NO_LINK, type FriendLink } from "../../lib/friends/useFriendLink";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { en } from "../../lib/locales/en";
import { NOWHERE } from "../../lib/shell/useInviteLink";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import { keyOf } from "../publicKey";

/** Who comes by the link to a friend's table never sees the first lobby: what the link comes to is asked and told in this one, between games. */

const JOAO = { u: keyOf("JoaoR"), name: "JoaoR", avatar: "avatar-03" };
const audio = { play: () => undefined, isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;
const ROOM = {
  id: "room-1", code: "ABCD2345", visibility: "private", isPrivate: true, status: "WAITING", seatsFilled: 1, seatsTotal: 4, hostDisplayId: "Host", createdAt: 0, expiresAt: Date.now() + 3_600_000, numberOfRounds: 1, entryFee: 0, pot: 0,
  seats: [0, 1, 2, 3].map((index) => ({ index, kind: index === 0 ? "human" : "empty", displayId: index === 0 ? "#83892" : undefined, isHost: index === 0, isAI: false }))
};

function mount(link: Partial<FriendLink>) {
  const world = fakeConnection();
  render(
    <LiveConnectionProvider connection={world.connection} token={null}>
      <MultiplayerLobby
        audio={audio}
        labels={en}
        invite={NOWHERE}
        hasPlayed
        friendLink={{ ...NO_LINK, ...link }}
        signIn={(onClose, tab) => <button onClick={onClose}>{`sign in, ${tab ?? "log in"}`}</button>}
        onPlayBots={() => undefined}
        onExit={() => undefined}
      />
    </LiveConnectionProvider>
  );
  const emit = (...frames: readonly object[]): Promise<void> => act(async () => frames.forEach((frame) => world.last().emit(frame)));
  return {
    emit,
    /** `more`: what the server says in the same breath, as to somebody who has a table already. */
    welcome: async (...more: readonly object[]): Promise<void> => {
      await act(async () => world.last().open());
      await emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId: "#83892", reconnectToken: "t", serverNow: 1 }, ...more);
    }
  };
}
const register = () => screen.queryByRole("button", { name: "sign in, register" });

beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("what a friend's link comes to in the multiplayer lobby", () => {
  it("is a guest asked once to create an account, back from the table and not at it", async () => {
    let hasAsked = false;
    const noteAsked = vi.fn(() => void (hasAsked = true));
    const lobby = mount({ guestOf: { person: JOAO, coins: 5_000 }, shouldAsk: () => !hasAsked, noteAsked });
    expect(register()).toBeNull();
    await lobby.welcome();
    expect(register()).toBeTruthy();
    expect(noteAsked).toHaveBeenCalledTimes(1);
    fireEvent.click(register()!);
    await lobby.emit({ type: "ROOM_JOINED", room: ROOM });
    expect(register()).toBeNull();
  });

  it("waits for as long as there is a table", async () => {
    const noteAsked = vi.fn();
    await mount({ guestOf: { person: JOAO, coins: null }, shouldAsk: () => true, noteAsked, word: { is: "own" } }).welcome({ type: "ROOM_JOINED", room: ROOM });
    expect(register()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(noteAsked).not.toHaveBeenCalled();
  });

  it.each([/Create room/u, /With code/u, "Game rules"])("waits until another window is closed (%s)", async (name) => {
    let isTime = false;
    const lobby = mount({ guestOf: { person: JOAO, coins: null }, shouldAsk: () => isTime, noteAsked: () => void (isTime = false) });
    await lobby.welcome();
    fireEvent.click(screen.getAllByRole("button", { name })[0]!);
    isTime = true;
    await lobby.emit({ type: "CHAT_HISTORY", messages: [{ id: "m1", scope: "lobby", authorDisplayId: "Marta", text: "Hello", createdAt: Date.now() }] });
    expect(screen.getByText("Hello")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(register()).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(await screen.findByRole("button", { name: "sign in, register" })).toBeTruthy();
  });

  it("is told when two are friends now, and is closed with a press", async () => {
    const done = vi.fn();
    await mount({ word: { is: "met", person: JOAO, coins: null }, done }).welcome();
    const window = screen.getByRole("dialog", { name: "You and JoaoR are friends now" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("asks nothing while a guest is already creating an account to ask somebody else", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    let isTime = false;
    const noteAsked = vi.fn();
    const lobby = mount({ guestOf: { person: JOAO, coins: null }, shouldAsk: () => isTime, noteAsked });
    await lobby.welcome({ type: "CHAT_HISTORY", messages: [{ id: "m1", scope: "lobby", authorDisplayId: "Marta", publicKey: keyOf("Marta"), text: "Hello", createdAt: Date.now() }] });
    await act(async () => void fireEvent.click(document.querySelector(".openPlayer")!));
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Add friend" })));
    expect(screen.getAllByRole("button", { name: "sign in, register" })).toHaveLength(1);
    isTime = true;
    await lobby.emit({ type: "CHAT_HISTORY", messages: [] });
    expect(screen.getAllByRole("button", { name: "sign in, register" })).toHaveLength(1);
    expect(noteAsked).not.toHaveBeenCalled();
  });
});
