// @vitest-environment happy-dom
import { act, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inGame, mountLobby, table, waiting } from "./lobbyPage";

/** The seconds a room of Domino Poker shows, on a device whose clock is not the server's. */

/** What the server's clock says as the page opens. */
const START = Date.UTC(2026, 11, 31, 12);
let onServer: number;
/** The device's clock minus the server's. */
let off: number;

const setClocks = (): void => void vi.setSystemTime(onServer + off);
/** Time goes by, on both clocks. */
const pass = (ms: number): void => {
  onServer += ms;
  act(() => vi.advanceTimersByTime(ms));
};
const setDevice = (next: number): void => {
  off = next;
  setClocks();
};

/** `onItsWay`: how long ago the server has sent it. */
const snapshot = (deadlineAt: number | undefined, onItsWay = 0) => {
  const { turnId, ...rest } = table.snapshot as { readonly turnId: string };
  return { ...table, serverNow: onServer - onItsWay, snapshot: { ...rest, deadlineAt, ...(deadlineAt === undefined ? {} : { turnId }) } };
};
const pong = (onItsWay = 0) => ({ type: "PONG", clientTime: 0, serverNow: onServer - onItsWay });

/** The seconds of the seat whose turn it is. */
const turnSeconds = (): readonly string[] => [...document.querySelectorAll(".playerStats *")].filter(({ children, textContent }) => children.length === 0 && /^\d+s$/u.test(textContent!)).map(({ textContent }) => textContent!);

beforeEach(() => {
  vi.useFakeTimers();
  onServer = START;
  setDevice(0);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["right", 0],
  ["12 s fast", 12_000],
  ["a minute slow", -60_000]
])("on a device whose clock is %s", (_clock, ahead) => {
  beforeEach(() => setDevice(ahead));

  it("a turn of ten seconds shows ten, and counts down", () => {
    const { emit } = mountLobby();
    emit(inGame, snapshot(onServer + 10_000));
    expect(turnSeconds()).toEqual(["10s"]);
    pass(3_000);
    expect(turnSeconds()).toEqual(["7s"]);
  });

  it("the countdown before the first bid shows what is left of it", () => {
    const { emit } = mountLobby();
    emit(inGame, snapshot(undefined), { type: "GAME_STARTING", roomId: table.roomId, startsAt: onServer + 10_000, serverNow: onServer });
    expect(document.querySelector(".mpPreGameSeconds")!.textContent).toContain("10s");
  });

  it("the list of rooms, which does not say the server's time, shows how long a room still waits", () => {
    const { emit } = mountLobby();
    emit(pong(), { type: "LOBBY_STATE", onlineCount: 1, rooms: [{ ...(waiting.room as object), createdAt: onServer, expiresAt: onServer + 600_000 }] });
    expect(document.body.textContent).toContain("10:00");
  });
});

describe("the seconds of a turn", () => {
  it("do not go back when a message of the same turn was longer on its way", () => {
    const { emit } = mountLobby();
    const deadline = onServer + 10_000;
    emit(inGame, snapshot(deadline));
    pass(3_000);
    expect(turnSeconds()).toEqual(["7s"]);
    emit(snapshot(deadline, 900));
    expect(turnSeconds()).toEqual(["7s"]);
  });

  it("come nearer to the truth with a message that was quicker than the ones before it", () => {
    const { emit } = mountLobby();
    const deadline = onServer + 10_000;
    emit(inGame, snapshot(deadline, 900));
    pass(3_000);
    expect(turnSeconds()).toEqual(["8s"]);
    emit(pong(), snapshot(deadline, 900));
    expect(turnSeconds()).toEqual(["7s"]);
  });

  it.each([["forward", 3_600_000], ["back", -3_600_000]])("are right again with the next message after the device's clock was put %s", (_way, to) => {
    const { emit } = mountLobby();
    emit(inGame, snapshot(onServer + 10_000));
    setDevice(to);
    pass(2_000);
    emit(snapshot(onServer + 10_000));
    expect(turnSeconds()).toEqual(["10s"]);
  });
});
