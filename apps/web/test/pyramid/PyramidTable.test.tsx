// @vitest-environment happy-dom
import { dayDeal, moveText, solve } from "@domino-poker/core/pyramid";
import type { PyramidRow } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PanelContent } from "../../components/pyramid/PyramidPanel";
import { PyramidTable, type PyramidTableProps } from "../../components/pyramid/PyramidTable";
import { getAppStrings } from "../../lib/i18n";
import { newTable, step, type TableState } from "../../lib/pyramid/table";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { keyOf } from "../publicKey";

/*
 * The bottom row of this day, from the left (positions 21 to 27): 0-0, 4-4, 2-5, 1-3, 0-2, 1-5, 0-5.
 * 4-4 goes with 1-3 and 2-5 with 0-5; 0-2 and 1-5 have no partner yet.
 */
const { deal, par } = dayDeal("day-a");
const start = newTable(deal, 2);
/** 5-6 and 4-5 wait in the pockets, and no move is left. */
const DEAD_END = ["t21", "p22", "m15+22", "m23+27", "p16", "p10"];
const TO_THE_END = solve(deal, 2)!.line.map(moveText);

const practice: PanelContent = { kind: "practice", level: "normal", onNew: () => undefined };
const MARTA = { name: "Marta", avatarUrl: "/avatars/marta.webp", title: "Mushroom", loadout: { material: "mat.walnut" } };

function Table({ initial = start, ...rest }: { readonly initial?: TableState } & Partial<PyramidTableProps>) {
  const [state, dispatch] = useReducer(step, initial);
  return (
    <PyramidTable
      state={state}
      act={dispatch}
      par={par}
      clock={{ ms: 0 }}
      panel={practice}
      me={MARTA}
      t={pyramidTexts("en")}
      labels={getAppStrings("en")}
      onHelp={() => undefined}
      onLeave={() => undefined}
      {...rest}
    />
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (...names: readonly string[]) => names.forEach((name) => fireEvent.click(button(name)));
const tiles = () => document.querySelectorAll(".classicTile");
const sum = () => document.querySelector(".pyrSum")!;
const figure = (word: string) => screen.getByText(word, { selector: ".pyrFigures span" }).querySelector("b")!.textContent;
const marked = (mark: string) => [...document.querySelectorAll(`[data-${mark}] .classicTile`)].map((tile) => tile.getAttribute("data-tile"));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the pyramid's tiles", () => {
  it("lets a free tile be pressed and says its points; a covered one is no button", () => {
    render(<Table />);
    expect(tiles()).toHaveLength(28);
    expect(button("2-5, 7 points")).toBeTruthy();
    expect(screen.getByRole("img", { name: "6-6, 12 points, covered" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /6-6/ })).toBeNull();
  });

  it("lights the partners of the picked tile and takes both away", () => {
    render(<Table />);
    press("4-4, 8 points");
    expect(marked("picked")).toEqual(["4-4"]);
    expect(marked("lit")).toEqual(["1-3"]);
    expect(sum().textContent).toBe("8 + 4 = 12Touch a lit tile");

    press("1-3, 4 points");
    expect(tiles()).toHaveLength(26);
    expect(sum().textContent).toBe("Find two that make 12");
  });

  it("shows what lies on a covered tile that is touched", () => {
    render(<Table />);
    expect(marked("blocks")).toEqual([]);
    fireEvent.click(screen.getByRole("img", { name: "0-4, 4 points, covered" }));
    expect(marked("blocks")).toHaveLength(2);
    expect(tiles()).toHaveLength(28);
  });

  it("gives an edge of gold to what goes alone, once it is free", () => {
    render(<Table />);
    expect(marked("alone")).toEqual(["0-0"]);
    press("0-0, 0 points");
    expect(tiles()).toHaveLength(27);
    expect(marked("alone")).toEqual([]);
  });

  it("is made of what its player chose, and standard for a guest", () => {
    const { rerender } = render(<Table />);
    expect(document.querySelectorAll('.classicTile[data-mat="walnut"]')).toHaveLength(28);
    expect(document.querySelector(".profileName")!.textContent).toBe("Marta");
    // Nobody waits for a turn here, and nobody else plays the seat.
    expect(document.querySelector(".playerProfile.active, .autoPlayMark")).toBeNull();
    rerender(<Table me={null} />);
    expect(document.querySelector("[data-mat]")).toBeNull();
    expect(document.querySelector(".profileName")).toBeNull();
  });
});

describe("the pockets", () => {
  it("take the picked tile into the first of them, whichever is touched", () => {
    render(<Table />);
    const [first, second] = screen.getAllByRole<HTMLButtonElement>("button", { name: "Empty pocket" });
    expect([first!.disabled, second!.disabled]).toEqual([true, true]);

    press("1-5, 6 points");
    expect(sum().textContent).toBe("6 + 6 = 12No free 6. Park it?");
    expect([first!.hasAttribute("data-ready"), second!.hasAttribute("data-ready")]).toEqual([true, false]);
    fireEvent.click(second!);

    const parked = button("1-5, 6 points, in a pocket");
    expect(parked.style.left).toBe(first!.style.left);
    expect(button("Pocket in use")).toBe(first);
    expect(figure("parks")).toBe("1");
  });

  it("are named in the plural only when there are more than one", () => {
    const { unmount } = render(<Table />);
    expect(screen.getByText("Pockets")).toBeTruthy();
    unmount();
    render(<Table initial={newTable(deal, 1)} />);
    expect(screen.getByText("Pocket")).toBeTruthy();
  });
});

describe("taking back", () => {
  it("is off while there is nothing to take back, one move at a time, or all", () => {
    render(<Table />);
    expect([button("Undo").disabled, button("Start over").disabled]).toEqual([true, true]);
    press("4-4, 8 points", "1-3, 4 points", "2-5, 7 points", "0-5, 5 points");
    expect(tiles()).toHaveLength(24);
    press("Undo");
    expect(tiles()).toHaveLength(26);
    press("Start over");
    expect(tiles()).toHaveLength(28);
    expect(button("Undo").disabled).toBe(true);
  });
});

describe("the end of the moves", () => {
  it("says at a dead end that no move is left, and shows the way back", () => {
    render(<Table initial={{ ...start, moves: DEAD_END }} />);
    expect(sum().textContent).toBe("No move is leftUndo, or start over.");
    expect(button("Undo").hasAttribute("data-now")).toBe(true);
    press("Undo");
    expect(button("Undo").hasAttribute("data-now")).toBe(false);
  });

  it("lights the emblem when all is cleared, and takes nothing back any more", () => {
    render(<Table initial={{ ...start, moves: TO_THE_END }} />);
    expect(tiles()).toHaveLength(0);
    expect(sum().textContent).toBe("");
    expect(document.querySelector(".pyrEmblem[data-shown]")).not.toBeNull();
    expect(button("Undo").disabled).toBe(true);
    expect(figure("parks")).toBe(String(par));
  });
});

describe("the side panel", () => {
  const row = (place: number, username: string, parks: number, timeMs: number): PyramidRow => ({ place, publicKey: keyOf(username), username, avatar: "avatar-04", parks, timeMs });

  it("lists the best of the day it is given and marks the player's own row", () => {
    const rows = [row(1, "Ozols", 4, 131_000), row(14, "Marta", 6, 64_931_000)];
    render(<Table panel={{ kind: "day", about: "24 December", rows, own: keyOf("Marta") }} />);
    const panel = within(screen.getByRole("complementary"));
    expect(panel.getByText("Daily Pyramid")).toBeTruthy();
    expect(panel.getByText("24 December")).toBeTruthy();
    expect(panel.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["1Ozols42:11", "14Marta618:02:11"]);
    expect(document.querySelector(".pyrList .me")!.textContent).toContain("Marta");
    expect(screen.queryByRole("button", { name: "New pyramid" })).toBeNull();
  });

  it("says so when nobody has cleared the day's pyramid yet", () => {
    render(<Table panel={{ kind: "day", about: "24 December", rows: [], own: null }} />);
    expect(screen.getByText("Nobody has cleared it yet.")).toBeTruthy();
  });

  it("offers in practice the three levels and a new pyramid of the same one", () => {
    const onNew = vi.fn();
    render(<Table panel={{ kind: "practice", level: "normal", onNew }} />);
    expect(button("Normal").getAttribute("aria-pressed")).toBe("true");
    press("Hard", "New pyramid");
    expect(onNew.mock.calls).toEqual([["hard"], ["normal"]]);
    expect(figure("par")).toBe(String(par));
  });

  it("runs the clock from the start it is given, and stands still at a time", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { rerender } = render(<Table clock={{ since: 1_000_000 - 129_500 }} />);
    expect(figure("time")).toBe("2:09");
    act(() => void vi.advanceTimersByTime(500));
    expect(figure("time")).toBe("2:10");
    act(() => void vi.advanceTimersByTime(3000));
    expect(figure("time")).toBe("2:13");
    rerender(<Table clock={{ ms: 61_000 }} />);
    expect(figure("time")).toBe("1:01");
  });
});

it("has the ways to the rules and out of the table in its corner", () => {
  const onHelp = vi.fn();
  const onLeave = vi.fn();
  render(<Table onHelp={onHelp} onLeave={onLeave} />);
  press("How to play", "Exit");
  expect([onHelp.mock.calls.length, onLeave.mock.calls.length]).toEqual([1, 1]);
});

describe("on an upright phone", () => {
  const day: PanelContent = { kind: "day", about: "24 December", rows: [], own: null };
  const phone = () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("portrait"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("visualViewport", null);
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
  };

  it("stands the tiles upright and leaves out what has no room: the seat, the list, the word under the pockets", () => {
    phone();
    render(<Table panel={day} />);
    expect(tiles()).toHaveLength(28);
    expect(button("2-5, 7 points").style).toMatchObject({ width: "50px", height: "100px" });
    expect(document.querySelectorAll('.classicTile[data-mat="walnut"]')).toHaveLength(28);
    expect(document.querySelector(".profileName, .classicPanel, .pyrPocketsName, .fixedStage")).toBeNull();
  });

  it("says which pyramid it is, its par, the parks and the time", () => {
    phone();
    render(<Table panel={day} clock={{ ms: 64_931_000 }} />);
    expect(document.querySelector(".pyrTitle")!.textContent).toBe("Daily Pyramid 24 December");
    expect([figure("par"), figure("parks"), figure("time")]).toEqual([String(par), "0", "18:02:11"]);
    press("1-5, 6 points");
    expect(sum().textContent).toBe("6 + 6 = 12No free 6. Park it?");
    fireEvent.click(screen.getAllByRole("button", { name: "Empty pocket" })[0]!);
    expect(figure("parks")).toBe("1");
  });

  it("offers a new pyramid only in practice, of the same level", () => {
    phone();
    const onNew = vi.fn();
    const { rerender } = render(<Table panel={day} />);
    expect(screen.queryByRole("button", { name: "New pyramid" })).toBeNull();
    rerender(<Table panel={{ kind: "practice", level: "hard", onNew }} />);
    expect(document.querySelector(".pyrTitle")!.textContent).toBe("Practice Hard");
    expect(screen.queryByRole("button", { name: "Normal" })).toBeNull();
    press("New pyramid");
    expect(onNew.mock.calls).toEqual([["hard"]]);
  });

  it("has the ways to the rules and out of the table, once each", () => {
    phone();
    const onHelp = vi.fn();
    const onLeave = vi.fn();
    render(<Table onHelp={onHelp} onLeave={onLeave} />);
    press("How to play", "Exit");
    expect([onHelp.mock.calls.length, onLeave.mock.calls.length]).toEqual([1, 1]);
  });
});
