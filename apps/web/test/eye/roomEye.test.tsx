// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { MpGameTable } from "../../components/mp/MpGameTable";
import { COMET_MS } from "../../lib/eye/comet";
import { getAppStrings } from "../../lib/i18n";
import { initialClientView, type ClientError } from "../../lib/mp/clientView";
import type { MpHint } from "../../lib/mp/useMpHint";
import type { EyePress } from "../../lib/sp/spTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { wantMotion } from "../slam/table";
import { dealt, OPENER, roomTable, untilTurnOf } from "./games";

/** What the server of a room refuses it says in English, whatever it was of: here it is told what the Eye was refused. */

vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => false }));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: vi.fn(), hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
const table = roomTable(untilTurnOf(OPENER, dealt()), OPENER);
const openEye = vi.fn<(press: EyePress) => string | undefined>();
const room = (lastError?: ClientError) => (
  <MpGameTable audio={audio} labels={getAppStrings("en")} table={table} view={{ ...initialClientView, connection: "connected", ...(lastError && { lastError }) }} hint={hint} ownsBot={false} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onOpenEye={openEye} onExitToLobby={vi.fn()} onLeaveFinishedGame={vi.fn()} />
);
const wait = (ms = 0) => act(async () => (await vi.dynamicImportSettled(), void (await vi.advanceTimersByTimeAsync(ms))));
const button = (name: string) => screen.getAllByRole("button", { name })[0]!;
const canPress = () => button("Open a tile").getAttribute("aria-disabled") === "false";
const toasts = () => [...document.querySelectorAll(".toast")].map(({ textContent }) => textContent);
async function presses(): Promise<void> {
  fireEvent.click(button("Open a tile"));
  fireEvent.click(button("Open tile 1 of Aleks77"));
  await wait(COMET_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
  wantMotion(false);
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 404 }));
  openEye.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("tells a refusal of the Eye in the player's own words, and never in the server's, also after the next press", async () => {
  openEye.mockReturnValueOnce("req-1").mockReturnValueOnce("req-2");
  const view = render(room());
  await wait();
  await presses();
  const first: ClientError = { code: "eye_no_such_back", message: "No such back", requestId: "req-1" };
  view.rerender(room(first));
  expect([toasts(), canPress()]).toEqual([["This tile can no longer be opened."], true]);
  await wait(6_000);
  expect(toasts()).toEqual([]);

  await presses();
  expect([openEye.mock.calls.length, toasts(), canPress()]).toEqual([2, [], false]);
  view.rerender(room({ code: "eye_not_owned", message: "You do not have the Eye", requestId: "req-2" }));
  expect([toasts(), canPress()]).toEqual([[], true]);
});

it("tells every other refusal as ever, and the Eye waits on for its own answer", async () => {
  openEye.mockReturnValue("req-1");
  const view = render(room());
  await wait();
  await presses();
  view.rerender(room({ code: "MOVE_REJECTED", message: "Not this tile", requestId: "req-9" }));
  expect([toasts(), canPress()]).toEqual([["Not this tile"], false]);
});

it("a press that could not go is let go of at once", async () => {
  openEye.mockReturnValue(undefined);
  render(room());
  await wait();
  await presses();
  expect([openEye.mock.calls, canPress(), toasts()]).toEqual([[[{ seat: 2, back: 0 }]], true, []]);
});
