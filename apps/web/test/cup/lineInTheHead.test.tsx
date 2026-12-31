// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CupArena } from "../../components/cup/CupArena";
import { useCupLive } from "../../lib/cup/live/useCupLive";
import type { UseCup } from "../../lib/cup/useCup";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { fakeConnection } from "../live/fakeServer";

// What the cup's head says of the page's line to the games, over a real shared connection.

afterEach(cleanup);

function Arena() {
  const live = useCupLive({ enabled: true, identity: "u-anna", signedIn: true, arenaOpen: true, inPlay: false });
  const cup: UseCup = { data: { status: "loading" }, pending: null, serverNow: () => 0, refresh: vi.fn(), send: vi.fn(), donate: vi.fn(), live };
  const nothing = () => undefined;
  return (
    <CupArena cup={cup} locale="en" cancelLabel="Cancel" viewer={null} origin={{ branch: null, wheel: null }} tab="overview" onTab={nothing} table={null} onClose={nothing} onLogin={nothing} onOpenStore={nothing} />
  );
}

it("says that it reconnects only when a line that was open is lost", () => {
  const { connection, last, runTimers } = fakeConnection();
  render(
    <LiveConnectionProvider connection={connection} token="token-1">
      <Arena />
    </LiveConnectionProvider>
  );
  const said = () => screen.queryByText("Reconnecting…");
  expect(connection.link()).toBe("connecting");
  expect(said()).toBeNull();
  act(() => last().handlers.onClose(1006));
  expect(said()).toBeNull();
  act(runTimers);
  act(() => void last().up());
  expect(said()).toBeNull();

  act(() => last().handlers.onClose(1006));
  expect(said()).not.toBeNull();
  act(runTimers);
  act(() => void last().up());
  expect(said()).toBeNull();
});
