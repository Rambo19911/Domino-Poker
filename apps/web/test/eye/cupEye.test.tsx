// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import type { UseCup } from "../../lib/cup/useCup";
import { COMET_MS } from "../../lib/eye/comet";
import { getAppStrings } from "../../lib/i18n";
import type { EyePress } from "../../lib/sp/spTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { KEY, ME, reply } from "../cup/table/messages";
import { wantMotion } from "../slam/table";
import { cupFrame, dealt, OPENER, untilTurnOf } from "./games";

/** The Eye at a whole table of the Weekly Cup, whose server answers each request by its name. */

vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => false }));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const openEye = vi.fn<(press: EyePress) => boolean>(() => true);
const noop = (): void => undefined;
const cup = (state: TableState) => {
  const api: CupTableApi = { state, screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000), canGo: true, notice: null, reactions: null, link: "open", open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye, resume: noop, chat: noop, draft: noop, playHere: noop } as unknown as CupTableApi;
  return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={getAppStrings("en")} viewerId={ME} />;
};
const wait = (ms = 0) => act(async () => (await vi.dynamicImportSettled(), void (await vi.advanceTimersByTimeAsync(ms))));
const button = (name: string) => screen.getAllByRole("button", { name })[0]!;

beforeEach(() => {
  vi.useFakeTimers();
  wantMotion(false);
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 404 }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("a press goes to the cup's server, and what it refuses is told", async () => {
  const message = cupFrame(untilTurnOf(OPENER, dealt()), OPENER, { serverNow: 1_000 });
  const state = reduceTables(EMPTY_TABLES, { type: "frame", message, now: 1_000 });
  const view = render(cup(state));
  await wait();
  fireEvent.click(button("Open a tile"));
  fireEvent.click(button("Open tile 3 of Aleks77"));
  await wait(COMET_MS);
  expect(openEye.mock.calls).toEqual([[{ seat: 2, back: 2 }]]);
  const sent = reduceTables(state, { type: "sent", requestId: "r-1", kind: "eye" });
  view.rerender(cup(reduceTables(sent, { type: "frame", message: reply("r-1", "eye_used"), now: 1_100 })));
  await wait();
  expect([...document.querySelectorAll(".toast")].map(({ textContent }) => textContent)).toEqual(["You have already opened a tile this round."]);
});
