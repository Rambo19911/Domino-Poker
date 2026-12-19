// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../../components/cup/table/CupTableScreen";
import { getAppStrings } from "../../../lib/i18n";
import type { UseCup } from "../../../lib/cup/useCup";
import { tableScreen } from "../../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableAction, type TableState } from "../../../lib/cup/table/tableState";
import type { CupTableApi } from "../../../lib/cup/table/useCupTable";
import type { AudioSettings } from "../../../lib/useAudioSettings";

import { KEY, ME, NEXT_KEY, RESULT, seatFrame } from "./messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const frame = (message: cup.TableServerMessage, now = 5_000): TableAction => ({ type: "frame", message, now });
const run = (...actions: TableAction[]): TableState => actions.reduce(reduceTables, EMPTY_TABLES);
const noop = (): void => {};

function apiOf(state: TableState): CupTableApi {
  return {
    state,
    screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000),
    canGo: false,
    notice: null,
    link: "open",
    open: noop,
    leave: noop,
    watch: noop,
    bid: noop,
    move: noop,
    resume: noop,
    chat: noop,
    draft: noop,
    playHere: noop
  };
}

function draw(state: TableState): HTMLElement {
  const cupApi = { data: { status: "loading" }, live: null } as unknown as UseCup;
  const audio = { play: vi.fn() } as unknown as AudioSettings;
  return render(<CupTableScreen api={apiOf(state)} cup={cupApi} locale="en" audio={audio} labels={getAppStrings("en")} viewerId={ME} />).container;
}

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

const over = (): TableState => run(frame(seatFrame({ v: 10 }), 1_000), frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }), 2_000));

describe("the cup table screen", () => {
  it("puts the chat under the score panel on a desktop, and in a sheet of its own on a phone", () => {
    const desktop = draw(run(frame(seatFrame())));
    expect(desktop.querySelector(".mpInfoColumn .cupTableChatDock .cupTableChat")).not.toBeNull();
    cleanup();
    phone.portrait = true;
    const onPhone = draw(run(frame(seatFrame())));
    expect(onPhone.querySelector(".cupTableChatDock")).toBeNull();
    expect(onPhone.querySelector(".cupTableChatToggle")).not.toBeNull();
  });

  it("the result's button goes back to the cup while no table waits, and says it goes to the table once the next one has come", () => {
    draw(over());
    expect(screen.getByRole("button", { name: "Back to the cup now" })).toBeTruthy();
    cleanup();
    draw(reduceTables(over(), frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, moment: { kind: "countdown", startsAt: 1_060_000 } }), 2_010)));
    expect(screen.getByRole("button", { name: "Go to my table" })).toBeTruthy();
  });
});
