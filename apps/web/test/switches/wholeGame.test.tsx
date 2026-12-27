// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { useSwitches } from "../../lib/switches/useSwitches";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { SwitchesServer } from "./switchesServer";

/** The whole game, whose lobby is a stand-in that draws one part. Of the server's answers only that about the switches comes. */
vi.mock("../../components/LobbyScreen", () => ({
  LobbyScreen: () => {
    const { isSettled, isOn } = useSwitches();
    return <p data-testid="lobby">{isOn("social") ? (isSettled ? "button" : "its place") : "nothing"}</p>;
  }
}));

let server: SwitchesServer;
const shows = (): string | null => screen.getByTestId("lobby").textContent;
const settle = (): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
async function open(): Promise<void> {
  render(<AppShell />);
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  stubSockets();
  server = SwitchesServer.stub();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("knows what is off in the lobby of a guest", async () => {
  await open();
  expect([server.asked, shows()]).toEqual([1, "its place"]);
  server.off(1, "social");
  await settle();
  expect(shows()).toBe("nothing");
  expect(StubSocket.all).toHaveLength(0);
});

it("hears of a switch on the line of an account", async () => {
  localStorage.setItem("domino-poker-auth-token", "token-1");
  await open();
  server.off(1);
  await settle();
  expect(shows()).toBe("button");
  act(() => StubSocket.last.up().emit({ type: "SOCIAL_SWITCHES", off: ["social"] }));
  expect(shows()).toBe("nothing");
});

it("has its whole lobby without a server", async () => {
  const thrown = vi.spyOn(console, "error");
  await open();
  server.fail(1);
  await settle();
  expect(shows()).toBe("button");
  expect(thrown).not.toHaveBeenCalled();
});
