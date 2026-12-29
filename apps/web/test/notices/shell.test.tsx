// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import "../../lib/teams/newsTexts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asMember, NOW } from "../teams/answers";

/** The whole game, with the server played by the test: the shell shows the notices beside whatever screen it is on. */

const ANSWERS: Readonly<Record<string, unknown>> = {
  "/auth/me": { user: { id: "ben", publicKey: keyOf("Ben"), username: "Ben", avatar: "avatar-01" }, stats: { wins: 0, losses: 0, gamesPlayed: 0 }, rankBadge: null, balance: 0, language: "en" },
  "/teams/mine": asMember()
};

beforeEach(() => {
  stubSockets();
  localStorage.setItem("domino-poker-auth-token", "token of Ben");
  vi.stubGlobal("fetch", async (address: string) => {
    const answer = ANSWERS[new URL(address, "http://localhost").pathname];
    return answer === undefined ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json(answer);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("shows what has happened in the player's team over the screen they are on, but not over that of Teams", async () => {
  let seq = 0;
  const says = () => document.querySelector(".notice p")?.textContent;
  render(<AppShell />);
  const line = () => StubSocket.all.find(({ url }) => url.endsWith("/ws/social"))!;
  await waitFor(() => expect(line()).toBeDefined());
  const join = (name: string): void =>
    act(() => line().emit({ type: "SOCIAL_TEAM_LINE", line: { seq: (seq += 1), at: NOW, kind: "joined", player: { u: keyOf(name), name } }, notice: true, unread: { team: 1, teamRequests: 0 } }));
  act(() => void line().up());
  join("Ann");
  await waitFor(() => expect(says()).toBe("Ann joined the team"));

  act(() => void fireEvent.click(document.querySelector(".lobbyCrestRim")!));
  expect(window.location.hash).toBe("#teams");
  join("Cid");
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
  expect(says()).toBeUndefined();
});
