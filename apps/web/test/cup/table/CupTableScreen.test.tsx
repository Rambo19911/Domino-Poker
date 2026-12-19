// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../../components/cup/table/CupTableScreen";
import { getAppStrings } from "../../../lib/i18n";
import { cupModel, type CupModel } from "../../../lib/cup/model";
import type { UseCup } from "../../../lib/cup/useCup";
import { tableScreen } from "../../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableAction, type TableState } from "../../../lib/cup/table/tableState";
import type { CupTableApi } from "../../../lib/cup/table/useCupTable";
import type { AudioSettings } from "../../../lib/useAudioSettings";

import { viewOf } from "../views";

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

const audio = { play: vi.fn() } as unknown as AudioSettings;

function tableOf(state: TableState, model: CupModel | null): ReactElement {
  const cupApi = { data: model === null ? { status: "loading" } : { status: "ready", cup: model, stale: null }, live: null } as unknown as UseCup;
  return <CupTableScreen api={apiOf(state)} cup={cupApi} locale="en" audio={audio} labels={getAppStrings("en")} viewerId={ME} />;
}

function draw(state: TableState): HTMLElement {
  return render(tableOf(state, null)).container;
}

const FINAL: cup.Stage = { index: 0, rule: "final", name: "final", players: 4, tables: 1, rounds: 7, bots: 0 };
const prizesOf = (...amounts: number[]): CupModel["prizes"] => amounts.map((amount, index) => ({ place: index + 1, weight: 0, amount }));
/** The cup the table belongs to, playing its final: four in the field, the pool paid as the database paid it. */
const PLAYED: CupModel = {
  ...cupModel(viewOf({ state: "running" })),
  id: KEY.cupId,
  stages: [{ stage: FINAL, minutes: 21, progress: null }],
  prizes: prizesOf(190_000, 95_000, 57_000, 38_000)
};
/** What the server shows once that cup is paid: next week's, in registration, with the guarantee's split and the same small plan. */
const NEXT_CUP: CupModel = { ...PLAYED, id: "cup-2026-W52", phase: "registration", prizes: prizesOf(100_000, 50_000, 30_000, 20_000) };

const prizeRows = (): readonly string[] => [...document.querySelectorAll(".cupTableEndPrize")].map((node) => node.textContent ?? "");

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

  it("shows the tournament's emblem in the table's centre, not the game's logo, on a desktop and on a phone", () => {
    const emblem = "/assets/images/weekly-cup-emblem.webp";
    const desktop = draw(run(frame(seatFrame())));
    expect(desktop.querySelector(".tableLogo")?.getAttribute("src")).toBe(emblem);
    cleanup();
    phone.portrait = true;
    const onPhone = draw(run(frame(seatFrame())));
    expect(onPhone.querySelector(".mpmTableLogo")?.getAttribute("src")).toBe(emblem);
  });

  it("the result's button goes back to the challenge lobby while no table waits, and says it goes to the table once the next one has come", () => {
    draw(over());
    expect(screen.getByRole("button", { name: "Challenge Lobby" })).toBeTruthy();
    cleanup();
    draw(reduceTables(over(), frame(seatFrame({ key: NEXT_KEY, v: 2 ** 32, moment: { kind: "countdown", startsAt: 1_060_000 } }), 2_010)));
    expect(screen.getByRole("button", { name: "My table" })).toBeTruthy();
  });

  it("the final's result keeps the prizes its own cup paid after the server has moved on to next week's cup", () => {
    const { rerender } = render(tableOf(over(), PLAYED));
    expect(screen.getByText(/Your prize: 190,000\./u)).toBeTruthy();
    expect(prizeRows()).toEqual(["190,000", "95,000", "57,000"]);

    rerender(tableOf(over(), NEXT_CUP));
    expect(screen.getByText(/Your prize: 190,000\./u)).toBeTruthy();
    expect(prizeRows()).toEqual(["190,000", "95,000", "57,000"]);
  });

  it("shows no prize for a final whose own cup it never saw, rather than another cup's", () => {
    render(tableOf(over(), NEXT_CUP));
    expect(screen.queryByText(/Your prize/u)).toBeNull();
    expect(prizeRows()).toEqual([]);
  });
});
