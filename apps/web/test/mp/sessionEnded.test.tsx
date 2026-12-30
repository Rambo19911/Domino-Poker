// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiplayerLobby } from "../../components/MultiplayerLobby";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { NOWHERE } from "../../lib/shell/useInviteLink";
import { UpdateContext } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import recorded from "./live/table.json";

/** The account's password was set anew somewhere else: what a page says that was in it in multiplayer, and how it goes on. */

type Frame = { readonly type: string; readonly [key: string]: unknown };
const [waiting, inGame, table] = recorded as unknown as [Frame, Frame, Frame];
const ME = "#83892";
const GUEST = "#1";
const ENGLISH = "Your session has ended. Log in again.";
const LATVIAN = "Tava sesija ir beigusies. Ielogojies vēlreiz.";
const LOBBY = { type: "LOBBY_STATE", rooms: [], onlineCount: 1 };
const audio = { play: () => undefined, isMuted: true, toggleMute: () => undefined } as unknown as AudioSettings;

function mount() {
  const world = fakeConnection();
  render(
    <UpdateContext.Provider value={{ stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined, locale: "lv" }}>
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <MultiplayerLobby audio={audio} labels={getAppStrings("lv")} invite={NOWHERE} hasPlayed signIn={() => null} onPlayBots={() => undefined} onExit={() => undefined} />
      </LiveConnectionProvider>
    </UpdateContext.Provider>
  );
  const emit = (...frames: object[]): void => act(() => frames.forEach((frame) => world.last().emit(frame)));
  const welcome = (displayId: string): void => {
    act(() => world.last().open());
    emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId, reconnectToken: "t", serverNow: 1 });
  };
  welcome(ME);
  return {
    emit,
    /** As the server does it; the page comes back, and is a guest's. */
    isSignedOut: (): void => {
      emit({ type: "ERROR", code: "SESSION_ENDED", message: ENGLISH });
      act(() => {
        world.last().handlers.onClose(4004);
        world.runTimers();
      });
      welcome(GUEST);
    }
  };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a multiplayer page whose session has ended says so in the player's language", () => {
  it("in the lobby, for a while, whatever else the server tells meanwhile", () => {
    vi.useFakeTimers();
    try {
      const page = mount();
      page.isSignedOut();
      page.emit(LOBBY);
      expect(screen.getByRole("alert").textContent).toBe(LATVIAN);
      act(() => vi.advanceTimersByTime(5_000));
      page.emit(LOBBY);
      act(() => vi.advanceTimersByTime(1_500));
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("at the table, where the match goes on", () => {
    const page = mount();
    page.emit(inGame, table);
    page.isSignedOut();
    page.emit(inGame, table);
    expect(document.body.textContent).toContain(LATVIAN);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("in a room that waits, where its seat is gone with it", () => {
    const page = mount();
    page.emit(waiting);
    page.isSignedOut();
    page.emit({ type: "ERROR", code: "FORBIDDEN", message: "You are not in this room." });
    expect(screen.getByRole("dialog").textContent).toContain(LATVIAN);
  });

  it("but not of a room the guest loses later", () => {
    const page = mount();
    page.isSignedOut();
    page.emit(JSON.parse(JSON.stringify(waiting).replaceAll(ME, GUEST)) as Frame);
    page.emit({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." });
    expect(screen.getByRole("dialog").textContent).toContain("Šīs istabas vairs nav.");
  });
});
