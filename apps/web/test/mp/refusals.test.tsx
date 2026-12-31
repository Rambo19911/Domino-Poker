// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { inGame, mountLobby, table } from "./lobbyPage";

/** What the server refuses it says in English. A page in another language tells it in its own words, and where it belongs. */

const t = getAppStrings("lv");
const LOBBY = { type: "LOBBY_STATE", rooms: [], onlineCount: 1 };
const refusal = (code: string, message: string, requestId?: string) => ({ type: "ERROR", code, message, ...(requestId === undefined ? {} : { requestId }) });
const said = (selector: string) => [...document.querySelectorAll(selector)].map(({ textContent }) => textContent);
/** What stands over the rooms, and what stands under the chat. */
const told = () => ({ rooms: said(".mpErrorNote"), chat: said(".mpChatError") });

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a refusal on a Latvian page", () => {
  it("of a bid that came after the clock is told at the table in Latvian", () => {
    const page = mountLobby();
    page.emit(inGame, table);
    page.emit(refusal("NOT_YOUR_TURN", "bid requires an active turn.", "bid-1"));
    expect(said(".toast")).toEqual(["Tagad nav tavs gājiens."]);
  });

  it("of a sixth room in a row is told over the rooms, and the chat says nothing", () => {
    const page = mountLobby();
    page.emit(LOBBY, refusal("RATE_LIMITED", "You are creating rooms too quickly."));
    expect(told()).toEqual({ rooms: ["Pārāk daudz mēģinājumu. Uzgaidi un mēģini vēlreiz."], chat: [] });
  });

  it("of a new guest from an address that has had too many is told over the rooms, before the page is let in", () => {
    const page = mountLobby();
    act(() => page.world.last().handlers.onClose(1006));
    act(() => page.world.connection.retry());
    act(() => page.world.last().open());
    page.emit(refusal("RATE_LIMITED", "Too many new guests came from your address."));
    act(() => page.world.last().handlers.onClose(4006));
    expect(told()).toEqual({ rooms: ["Pārāk daudz mēģinājumu. Uzgaidi un mēģini vēlreiz."], chat: [] });
  });

  it("of a line of the chat is told under the chat", () => {
    const page = mountLobby();
    page.emit(LOBBY);
    fireEvent.change(screen.getByPlaceholderText(t.mpChatPlaceholder), { target: { value: "Sveiki" } });
    fireEvent.click(screen.getByRole("button", { name: t.mpSend }));
    const line = page.world.last().sent.find(({ type }) => type === "SEND_CHAT");
    page.emit(refusal("RATE_LIMITED", "You are sending messages too quickly.", String(line?.requestId)));
    expect(told()).toEqual({ rooms: [], chat: [t.mpChatRateLimited] });
  });

  it("of a seat somebody else has just taken does not name the room by its id", () => {
    const page = mountLobby();
    page.emit(LOBBY, refusal("ROOM_FULL", "The seat in room ff5cd7f4-49b6-4d0f-8f2b-c482f99eee8a is taken."));
    expect(told()).toEqual({ rooms: ["Kāds šo vietu ieņēma pirmais."], chat: [] });
  });

  it("is told for six seconds", () => {
    vi.useFakeTimers();
    try {
      const page = mountLobby();
      page.emit(LOBBY, refusal("FORBIDDEN", "Room r1 needs 4 players."));
      act(() => vi.advanceTimersByTime(5_900));
      expect(told().rooms).toEqual(["To istabā pašlaik nevar izdarīt."]);
      act(() => vi.advanceTimersByTime(200));
      expect(told().rooms).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
