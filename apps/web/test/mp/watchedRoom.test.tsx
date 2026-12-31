// @vitest-environment happy-dom
import type { RoomSummary, RoomView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { inGame, ME, mountLobby, table } from "./lobbyPage";

/** A room of the list that the player looks at and does not sit in: the server tells its changes only to who sits there. */

const t = getAppStrings("lv");
const TAKEN = "Kāds šo vietu ieņēma pirmais.";
const GONE = "Šīs istabas vairs nav. Tu esi atpakaļ lobby.";

/** Who sits in the room's four seats: a name, "bot", or "" for nobody. */
const roomOf = (seats: readonly string[], more: Partial<RoomView> = {}): RoomView => ({
  id: "room-1",
  code: "ABCD2345",
  visibility: "public",
  isPrivate: false,
  status: "WAITING",
  seatsFilled: seats.filter((who) => who !== "").length,
  seatsTotal: 4,
  hostDisplayId: seats[0],
  createdAt: 0,
  expiresAt: 3_600_000,
  numberOfRounds: 7,
  entryFee: 0,
  pot: 0,
  seats: seats.map((who, index) => ({ index, kind: who === "" ? "empty" : who === "bot" ? "bot" : "human", displayId: who === "" ? undefined : who, isHost: index === 0, isAI: who === "bot" })),
  ...more
});
const listed = ({ seats: _seats, pot: _pot, ...room }: RoomView): RoomSummary => ({ ...room, code: "" });
const list = (...rooms: readonly RoomView[]) => ({ type: "LOBBY_STATE", rooms: rooms.map(listed), onlineCount: 3 });
const seen = (room: RoomView) => ({ type: "ROOM_VIEW", room });
const refusal = (code: string) => ({ type: "ERROR", code, message: `The server's own words for ${code}` });

const FREE = roomOf(["Boris", "", "", ""]);
const CLARA_SITS = roomOf(["Boris", "", "", "Clara"]);
const BEGUN = roomOf(["Boris", "bot", "bot", "bot"], { status: "IN_GAME" });

const offered = () => [...document.querySelectorAll(".mpSeatCard")].flatMap((card, seat) => (card.querySelector(".mpSeatChooseButton") === null ? [] : [seat]));
const told = () => [...document.querySelectorAll('[role="alert"]')].map(({ textContent }) => textContent);
const isInRoom = () => document.querySelector(".mpWaitingRoom") !== null;
const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]!);

/** The page with the room open that Boris waits in. */
function lookAt(room = FREE) {
  const page = mountLobby();
  const asked = () => page.world.last().sent.filter(({ type }) => type === "VIEW_ROOM" || type === "JOIN_ROOM");
  page.emit(list(room));
  press(t.mpJoin);
  page.emit(seen(room));
  expect(asked()).toEqual([LOOK]);
  return { ...page, asked };
}
const LOOK = { type: "VIEW_ROOM", roomId: "room-1" };

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a room the player looks at", () => {
  it("shows who has sat down since, and offers that seat no more", () => {
    const page = lookAt();
    expect(offered()).toEqual([1, 2, 3]);
    page.emit(list(CLARA_SITS));
    expect(page.asked()).toEqual([LOOK, LOOK]);
    page.emit(seen(CLARA_SITS));
    expect(offered()).toEqual([1, 2]);
    expect(told()).toEqual([]);
  });

  it("is not asked for again when only other rooms have changed, nor twice before the answer", () => {
    const page = lookAt();
    page.emit(list(FREE, roomOf(["Dora", "", "", ""], { id: "room-2" })));
    expect(page.asked()).toEqual([LOOK]);
    page.emit(list(CLARA_SITS), list(roomOf(["Boris", "Dora", "", "Clara"])));
    expect(page.asked()).toEqual([LOOK, LOOK]);
  });

  it("says that somebody was faster, and shows who, when a seat is pressed before the news of it", () => {
    const page = lookAt();
    page.emit(refusal("ROOM_FULL"));
    expect(told()).toEqual([TAKEN]);
    expect(page.asked()).toEqual([LOOK, LOOK]);
    page.emit(seen(CLARA_SITS));
    expect([told(), offered()]).toEqual([[TAKEN], [1, 2]]);
    page.emit({ type: "ROOM_JOINED", room: roomOf(["Boris", ME, "", "Clara"]) });
    expect(told()).toEqual([]);
  });

  it("that has begun says so once, and offers no seat", () => {
    const page = lookAt();
    page.emit(refusal("GAME_ALREADY_STARTED"), list(BEGUN), seen(BEGUN));
    expect([told(), offered(), isInRoom()]).toEqual([[t.mpPublicRoomsHint], [], true]);
  });

  it("that has begun says so also to who has pressed nothing", () => {
    const page = lookAt();
    page.emit(list(BEGUN), seen(BEGUN));
    expect([told(), offered()]).toEqual([[t.mpPublicRoomsHint], []]);
  });

  it("is asked for again when all that changed is its host, or that the game has begun", () => {
    const full = roomOf(["Boris", "bot", "bot", "bot"]);
    const page = lookAt();
    page.emit(list(roomOf(["Dora", "", "", ""])), seen(full), list(full));
    expect(page.asked()).toHaveLength(2);
    page.emit(list(BEGUN));
    expect(page.asked()).toHaveLength(3);
  });

  it("is asked for again by the next list when the server heard too many questions", () => {
    const page = lookAt();
    page.emit(list(CLARA_SITS), refusal("RATE_LIMITED"), list(CLARA_SITS));
    expect(page.asked()).toEqual([LOOK, LOOK, LOOK]);
  });

  it("opens again after the connection broke before the answer", () => {
    const page = lookAt();
    page.emit(list(CLARA_SITS));
    act(() => {
      page.world.last().handlers.onClose(1006);
      page.world.runTimers();
    });
    page.welcome(ME);
    page.emit(refusal("FORBIDDEN"), list(CLARA_SITS));
    expect(isInRoom()).toBe(false);
    press(t.mpJoin);
    page.emit(seen(CLARA_SITS));
    expect(offered()).toEqual([1, 2]);
  });

  it("that is closed leads back to the list, which says why", () => {
    const page = lookAt();
    page.emit(list());
    expect(page.asked()).toEqual([LOOK, LOOK]);
    page.emit(refusal("ROOM_NOT_FOUND"));
    expect([isInRoom(), told()]).toEqual([false, [GONE]]);
  });

  it("that is closed as a seat is pressed leads back as well, once the list is without it", () => {
    const page = lookAt();
    page.emit(refusal("ROOM_NOT_FOUND"));
    // The list still has it: what is gone may be the table of a friend's link.
    expect([isInRoom(), told()]).toEqual([true, [GONE]]);
    page.emit(list(), refusal("ROOM_NOT_FOUND"));
    expect([isInRoom(), told()]).toEqual([false, [GONE]]);
  });

  it("does not come back by an answer that was still on its way when the player left it, and opens again when asked to", () => {
    const page = lookAt();
    page.emit(list(CLARA_SITS));
    press(t.mpBackToLobby);
    page.emit(seen(CLARA_SITS));
    expect(isInRoom()).toBe(false);
    press(t.mpJoin);
    page.emit(seen(CLARA_SITS));
    expect(offered()).toEqual([1, 2]);
  });

  it("takes no word along from the room before it", () => {
    const page = lookAt();
    page.emit(list(), refusal("ROOM_NOT_FOUND"));
    const next = roomOf(["Dora", "", "", ""], { id: "room-2" });
    page.emit(list(next), seen(next));
    expect([isInRoom(), told()]).toEqual([true, []]);
  });

  it("whose game is on is not taken for the game the player has left", () => {
    const page = mountLobby();
    page.emit(inGame, table);
    page.emit({ type: "ROOM_LEFT", roomId: (inGame.room as RoomView).id });
    page.emit(list(FREE), seen(FREE), list(BEGUN), seen(BEGUN));
    expect([isInRoom(), told()]).toEqual([true, [t.mpPublicRoomsHint]]);
  });
});

describe("a room the player sits in", () => {
  it("is not asked for: the server tells its changes by itself", () => {
    const page = mountLobby();
    page.emit({ type: "ROOM_JOINED", room: roomOf([ME, "", "", ""]) }, list(roomOf([ME, "", "", "Clara"])));
    expect(page.world.last().sent.map(({ type }) => type)).not.toContain("VIEW_ROOM");
  });

  it("is not asked for when its game is over and the player has another name since: the result stays", () => {
    const page = mountLobby();
    page.emit(inGame, { ...table, snapshot: { ...(table.snapshot as object), phase: "gameEnd" } });
    page.welcome("Rita");
    page.emit(list());
    expect(page.world.last().sent.map(({ type }) => type)).not.toContain("VIEW_ROOM");
  });
});
