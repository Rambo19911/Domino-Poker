// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

import { chatLine, KEY, ME, NEXT_KEY, RESULT, seatFrame, seatsOf } from "./messages";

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
    ownMatch: "playing", canGo: false,
    notice: null, reactions: null,
    link: "open",
    open: noop,
    leave: noop,
    watch: noop,
    bid: noop,
    move: noop,
    openEye: () => false,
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
    expect([...desktop.querySelector(".mpInfoColumn")!.children].map((part) => part.className)).toEqual(["infoPanel", "infoPanel aroundPanel", "cupTableChatDock"]);
    cleanup();
    phone.portrait = true;
    const onPhone = draw(run(frame(seatFrame())));
    expect(onPhone.querySelector(".cupTableChatDock")).toBeNull();
    expect(onPhone.querySelector(".cupTableChatToggle")).not.toBeNull();
  });

  it("says the round in the panel under the score panel on a desktop, and at the top on a phone", () => {
    const where = (drawn: HTMLElement) => [".cupTableTop", ".aroundPanel"].map((part) => drawn.querySelector(part)?.textContent?.includes("Round 1 of 7") ?? false);
    expect(where(draw(run(frame(seatFrame()))))).toEqual([false, true]);
    cleanup();
    phone.portrait = true;
    expect(where(draw(run(frame(seatFrame()))))).toEqual([true, false]);
  });

  it("says the round once on a desktop: the score panel above begins with the tricks", () => {
    const [scores] = draw(run(frame(seatFrame()))).querySelectorAll(".mpInfoColumn .roundTitle");
    expect(scores!.textContent).toBe("0 tricks / 7");
  });

  it.each([
    ["the countdown", { kind: "countdown", startsAt: 1_057_000 }, "Your table starts in"],
    ["the deal", { kind: "dealing", until: 1_030_000 }, "Dealing round 1 of 7"],
    ["a round's end", { kind: "round_result", round: 1, until: 1_030_000 }, "Round 1 of 7 is over"]
  ] as const)("shows %s on the app's glass surface", (_, moment, text) => {
    draw(run(frame(seatFrame({ moment }))));
    expect(screen.getByText(text).closest(".glass")).not.toBeNull();
  });

  it.each([
    ["en", "Autopilot is playing for you.", "I'm back"],
    ["lv", "Tavā vietā spēlē autopilots.", "Esmu atpakaļ"]
  ] as const)("tells the player in %s, in one short line on glass, that the autopilot plays for them, with the way back", (locale, line, back) => {
    const state = run(frame(seatFrame({ seats: seatsOf({ 0: { control: "autopilot" } }), game: { phase: "playing", currentPlayerIndex: 2 } })));
    const cupApi = { data: { status: "loading" }, live: null } as unknown as UseCup;
    render(<CupTableScreen api={apiOf(state)} cup={cupApi} locale={locale} audio={audio} labels={getAppStrings(locale)} viewerId={ME} />);
    const notice = screen.getByText(line).closest(".glass")!;
    expect(notice).not.toBeNull();
    expect(within(notice as HTMLElement).getByRole("button", { name: back })).toBeTruthy();
    expect(notice.textContent).toBe(`${line}${back}`);
  });

  it("opens the phone's chat with an icon named Chat, calm while nothing is unread", () => {
    phone.portrait = true;
    draw(run(frame(seatFrame())));
    const button = screen.getByRole("button", { name: "Chat" });
    expect(button.querySelector('[data-icon="chat"]')).not.toBeNull();
    expect(button.textContent).toBe("");
    expect(button.hasAttribute("data-unread")).toBe(false);
  });

  it("shows on the phone's chat icon how many lines are unread, and calls for a look", () => {
    phone.portrait = true;
    draw(run(frame(seatFrame()), frame(chatLine("c1", 990_000, "Good luck!")), frame(chatLine("c2", 995_000, "Have fun"))));
    const button = screen.getByRole("button", { name: "Chat" });
    expect(button.textContent).toBe("2");
    expect(button.hasAttribute("data-unread")).toBe(true);
  });

  describe("the phone's open chat", () => {
    const sheet = () => screen.queryByRole("dialog", { name: "Table chat" });
    const toggle = () => screen.getByRole("button", { name: "Chat" });
    const turnOf = (player: number, turnId: string, phase: "bidding" | "playing" = "playing", v = 10): TableAction =>
      frame(seatFrame({ v, game: { phase, currentPlayerIndex: player, turnId } }));
    const opened = (...actions: TableAction[]) => {
      phone.portrait = true;
      const view = render(tableOf(run(...actions), null));
      fireEvent.click(toggle());
      expect(sheet()).not.toBeNull();
      return view;
    };

    it.each([
      ["to bid", turnOf(0, "t-2", "bidding", 11)],
      ["to play", turnOf(0, "t-2", "playing", 11)],
      ["to see how the match has ended", frame(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }))]
    ])("closes when the player is asked %s, and counts what comes after that as unread", (_, asked) => {
      const line = frame(chatLine("c1", 990_000, "Good luck!"));
      const view = opened(turnOf(2, "t-1"), line);
      view.rerender(tableOf(run(turnOf(2, "t-1"), line, asked), null));
      expect(sheet()).toBeNull();
      expect(toggle().textContent).toBe("");
      view.rerender(tableOf(run(turnOf(2, "t-1"), line, asked, frame(chatLine("c2", 995_000, "Have fun"))), null));
      expect(toggle().textContent).toBe("1");
    });

    it("stays while the others play and when a round ends, and in the turn it was opened in", () => {
      const view = opened(turnOf(0, "t-1"));
      for (const next of [turnOf(1, "t-2"), frame(seatFrame({ moment: { kind: "round_result", round: 1, until: 1_030_000 }, game: { phase: "roundEnd" } }))]) {
        view.rerender(tableOf(run(next), null));
        expect(sheet()).not.toBeNull();
      }
    });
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

  it("keeps the tournament's emblem whatever emblem anyone at the table wears", () => {
    const emblem = { loadout: { medallion: "emblem.owl" } };
    const drawn = draw(run(frame(seatFrame({ seats: seatsOf({ 0: emblem, 2: emblem, 3: emblem }) }))));
    expect([...drawn.querySelectorAll(".tableLogo")].map((picture) => [picture.getAttribute("src"), picture.hasAttribute("data-worn")])).toEqual([["/assets/images/weekly-cup-emblem.webp", false]]);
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
