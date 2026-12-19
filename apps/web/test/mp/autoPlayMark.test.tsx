// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { getAppStrings } from "../../lib/i18n";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame, seatsOf } from "../cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;

/** A table where the person in game seat 2 is played by the autopilot; seat 1 is a bot. */
function autopilotTable(): MpGameTableView {
  return cupTableView(seatFrame({ seats: seatsOf({ 2: { control: "autopilot" } }) }), {
    words: { bot: "Bot", autopilot: "Autopilot" },
    moving: null,
    offset: 0,
    here: "live"
  });
}

function stage(table: MpGameTableView): HTMLElement {
  return render(
    <MpPlayStage audio={audio} labels={labels} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
  ).container;
}

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe("(A) on the circle of a seat the autopilot plays: one mark for the multiplayer table and the cup", () => {
  it("desktop: only the autopilot's seat has it, on its circle, and the seat still says the words", () => {
    const container = stage(autopilotTable());
    const marks = [...container.querySelectorAll(".autoPlayMark")];
    expect(marks).toHaveLength(1);
    const wrap = marks[0]!.closest(".playerProfileWrap")!;
    expect(wrap.textContent).toContain("Aleks77");
    expect(wrap.textContent).toContain("Autopilot");
    expect(marks[0]!.textContent).toBe("A");
  });

  it("phone: the autopilot's seat has it too, and its circle tells the words to assistive technology", () => {
    phone.portrait = true;
    const container = stage(autopilotTable());
    const marks = [...container.querySelectorAll(".autoPlayMark")];
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest(".mpmProfileWrap")!.querySelector(".mpmProfile")!.getAttribute("aria-label")).toBe("Aleks77, Autopilot");
  });

  it("no seat has it while nobody is on autopilot", () => {
    const table = autopilotTable();
    const nobody: MpGameTableView = { ...table, seats: table.seats.map((seat) => (seat.status === "auto_play" ? { ...seat, status: "active", note: undefined } : seat)) };
    expect(stage(nobody).querySelectorAll(".autoPlayMark")).toHaveLength(0);
    cleanup();
    phone.portrait = true;
    expect(stage(nobody).querySelectorAll(".autoPlayMark")).toHaveLength(0);
  });
});
