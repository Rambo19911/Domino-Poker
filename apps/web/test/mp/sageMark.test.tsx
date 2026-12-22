// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame } from "../cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const cupTable = cupTableView(seatFrame(), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });

/** The table with the hints used at the seats, by their place around it: 0 is the viewer. */
function tableWith(hintsUsed: Readonly<Record<number, number>>): MpGameTableView {
  return { ...cupTable, seats: cupTable.seats.map((seat) => ({ ...seat, hintsUsed: hintsUsed[seat.visualSeat] })) };
}

function stage(table: MpGameTableView, locale: Locale = "en") {
  return (
    <MpPlayStage audio={audio} labels={getAppStrings(locale)} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
  );
}

const marks = (container: HTMLElement): HTMLElement[] => [...container.querySelectorAll<HTMLElement>(".sageMark")];
const glints = (container: HTMLElement): boolean[] => marks(container).map((mark) => mark.classList.contains("glint"));

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe.each([
  ["desktop", false, ".playerProfileWrap"],
  ["phone", true, ".mpmProfileWrap"]
])("the bulb of The Sage at a seat that used hints this round: %s", (_name, portrait, circle) => {
  it("shows the count at that seat's circle and says it in words", () => {
    phone.portrait = portrait;
    const { container } = render(stage(tableWith({ 1: 1, 2: 3 })));
    expect(marks(container).map((mark) => mark.textContent).sort()).toEqual(["1", "3"]);
    expect(marks(container).every((mark) => mark.closest(circle) !== null)).toBe(true);
    expect(marks(container).map((mark) => mark.getAttribute("aria-label")).sort()).toEqual([
      "Used The Sage 1 time this round",
      "Used The Sage 3 times this round"
    ]);
    expect(marks(container).every((mark) => mark.getAttribute("role") === "img")).toBe(true);
  });

  it("is not at the player's own seat: the hint button there tells how many are left", () => {
    phone.portrait = portrait;
    expect(marks(render(stage(tableWith({ 0: 2 }))).container)).toEqual([]);
  });

  it("is not there while nobody has used one, nor at a table that does not say", () => {
    phone.portrait = portrait;
    expect(marks(render(stage(tableWith({}))).container)).toEqual([]);
    cleanup();
    expect(marks(render(stage(cupTable)).container)).toEqual([]);
  });

  it("glints when a hint is used, and not for the hints that were there when the player came", () => {
    phone.portrait = portrait;
    const { container, rerender } = render(stage(tableWith({ 1: 1 })));
    expect(glints(container)).toEqual([false]);

    rerender(stage(tableWith({ 1: 1, 3: 1 })));
    expect(glints(container).filter(Boolean)).toHaveLength(1);

    const before = marks(container).find((mark) => mark.classList.contains("glint"));
    rerender(stage(tableWith({ 1: 1, 3: 2 })));
    const after = marks(container).find((mark) => mark.classList.contains("glint"));
    // A new element, so that the animation runs again.
    expect(after).not.toBe(before);
    expect(after?.textContent).toBe("2");
  });

  it("goes with the round and glints again for the first hint of the next", () => {
    phone.portrait = portrait;
    const { container, rerender } = render(stage(tableWith({ 1: 2 })));
    rerender(stage(tableWith({})));
    expect(marks(container)).toEqual([]);
    rerender(stage(tableWith({ 1: 1 })));
    expect(glints(container)).toEqual([true]);
  });
});

it("says the count in the player's language", () => {
  const { container } = render(stage(tableWith({ 1: 2 }), "lv"));
  const words = marks(container)[0]?.getAttribute("aria-label") ?? "";
  expect(words).toContain("The Sage");
  expect(words).toContain("2");
  expect(words).not.toContain("Used");
});
