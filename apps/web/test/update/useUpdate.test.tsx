// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { update } from "@domino-poker/shared";

import { UpdateBar } from "../../components/UpdateBar";
import { frameTop } from "../../lib/appFrame";
import type { StatusAnswer } from "../../lib/update/updateApi";
import { useUpdate } from "../../lib/update/useUpdate";
import { fakeConnection } from "../live/fakeServer";

const server = vi.hoisted(() => ({ asked: 0, answer: null as unknown, serverIs: vi.fn(), cameFor: null as string | null }));
vi.mock("../../lib/update/updateApi", () => ({
  fetchUpdateStatus: async () => {
    server.asked += 1;
    return server.answer as StatusAnswer;
  }
}));
vi.mock("../../lib/pwa/versionReload", () => ({ versionReload: { serverIs: server.serverIs, cameFor: () => server.cameFor, want: () => undefined } }));

const MIN = 60_000;
/** The server's clock is a day ahead of this device's. */
const AHEAD = 24 * 60 * MIN;
const says = (version: string, notice: update.UpdateNotice | null = null): void => {
  server.answer = { kind: "status", status: { version, serverNow: Date.now() + AHEAD, notice } };
};
const countdown = (leftMs: number): void => says("8.4", { phase: "countdown", version: "8.5", deadline: Date.now() + AHEAD + leftMs });

const fake = { current: fakeConnection() };
function Shell() {
  const { stage, startsHeld } = useUpdate(fake.current.connection);
  return (
    <div data-testid="shell" data-held={startsHeld}>
      <UpdateBar stage={stage} locale="en" onWhatsNew={null} />
    </div>
  );
}
const bar = (): string | null => document.querySelector(".updateBar")?.textContent ?? null;
const told = (): string => screen.getByRole("status").textContent ?? "";
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = async (state: "visible" | "hidden") => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  vi.useFakeTimers();
  server.asked = 0;
  server.cameFor = null;
  server.serverIs.mockClear();
  fake.current = fakeConnection();
  window.sessionStorage.clear();
  says("8.4");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("following the server's update", () => {
  it("asks at once, then every minute, not while the page is hidden, and at once when it is seen again", async () => {
    render(<Shell />);
    await pass(0);
    expect(server.asked).toBe(1);
    await pass(MIN);
    expect(server.asked).toBe(2);
    await show("hidden");
    await pass(10 * MIN);
    expect(server.asked).toBe(2);
    await show("visible");
    expect(server.asked).toBe(3);
    expect(server.serverIs).toHaveBeenLastCalledWith("8.4");
  });

  it("says nothing to a server without the service or a dead one", async () => {
    for (const kind of ["absent", "silent"]) {
      server.answer = { kind };
      render(<Shell />);
      await pass(2 * MIN);
      expect(bar()).toBeNull();
      expect(told()).toBe("");
      cleanup();
    }
  });

  it("counts by the server's clock and speaks as it appears and at 5 and 1 minutes", async () => {
    countdown(9 * MIN + 41_000);
    render(<Shell />);
    await pass(0);
    expect(bar()).toBe("Update in 9:41. New multiplayer games start after it.");
    expect(told()).toBe("Update in 10 minutes. New multiplayer games start after it.");
    expect(screen.getByTestId("shell").dataset.held).toBe("true");
    server.answer = { kind: "silent" };
    await pass(1_000);
    expect(bar()).toContain("9:40");
    await pass(3 * MIN);
    expect(told()).toContain("10 minutes");
    await pass(MIN + 40_000);
    expect(told()).toContain("5 minutes");
    await pass(4 * MIN);
    expect(told()).toBe("Update in 1 minute. New multiplayer games start after it.");
  });

  it("is updating from the deadline, asks every three seconds, and tells the new version for a moment", async () => {
    countdown(MIN);
    render(<Shell />);
    await pass(0);
    server.answer = { kind: "silent" };
    await pass(MIN);
    expect(bar()).toBe("Updating…");
    await pass(300);
    const asked = server.asked;
    for (let second = 0; second < 9; second += 1) await pass(1_000);
    expect(server.asked).toBe(asked + 3);
    says("8.5");
    await pass(3_000);
    expect(bar()).toBe("Updated to 8.5");
    expect(told()).toBe("Updated to 8.5");
    expect(screen.getByTestId("shell").dataset.held).toBe("false");
    expect(server.serverIs).toHaveBeenLastCalledWith("8.5");
    await pass(8_000);
    expect(bar()).toBeNull();
    expect(frameTop()).toBe(0);
  });

  it("is updating as soon as the socket closes for a restart, and asks at once", async () => {
    render(<Shell />);
    await pass(0);
    fake.current.connection.hold("game");
    fake.current.last().up();
    server.answer = { kind: "silent" };
    const asked = server.asked;
    await act(async () => fake.current.last().handlers.onClose(1012));
    expect(bar()).toBe("Updating…");
    expect(server.asked).toBe(asked + 1);
  });

  it("tells a page reloaded for the update its version, once", async () => {
    server.cameFor = "8.4";
    render(<Shell />);
    await pass(0);
    expect(bar()).toBe("Updated to 8.4");
    await pass(8_000);
    expect(bar()).toBeNull();
    cleanup();
    render(<Shell />);
    await pass(0);
    expect(bar()).toBeNull();
  });
});
