// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { getAppStrings } from "../../lib/i18n";
import { LOGO_SRC } from "../../lib/site";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame } from "../cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const table = cupTableView(seatFrame(), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
const audio = { play: vi.fn() } as unknown as AudioSettings;

function stage(below?: React.ReactNode): HTMLElement {
  return render(
    <MpPlayStage
      audio={audio}
      labels={getAppStrings("en")}
      table={table}
      errorToast={null}
      infoPanelBelow={below}
      onSubmitBid={vi.fn()}
      onSubmitMove={vi.fn()}
      onShowRules={vi.fn()}
      onShowExit={vi.fn()}
    />
  ).container;
}

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe("what a table puts under the desktop score panel", () => {
  it("stands in one column with the score panel, right after it, so it starts where the panel ends", () => {
    const container = stage(<div data-below="chat" />);
    const column = container.querySelector(".mpInfoColumn")!;
    expect([...column.children].map((child) => child.className || child.getAttribute("data-below"))).toEqual(["infoPanel", "chat"]);
  });

  it("leaves the multiplayer table as it was when nothing goes under the panel", () => {
    const container = stage();
    expect(container.querySelector(".mpInfoColumn")).toBeNull();
    expect(container.querySelector(".infoPanel")).not.toBeNull();
  });

  it("is not drawn on the phone, which has no score panel column", () => {
    phone.portrait = true;
    expect(stage(<div data-below="chat" />).querySelector("[data-below]")).toBeNull();
  });
});

describe("the wait before a multiplayer game", () => {
  it("shows its countdown on the app's glass surface, on a desktop and on a phone", () => {
    const waiting = { ...table, preGameStartsAt: Date.now() + 8_000 };
    for (const portrait of [false, true]) {
      phone.portrait = portrait;
      render(
        <MpPlayStage
          audio={audio}
          labels={getAppStrings("en")}
          table={waiting}
          errorToast={null}
          onSubmitBid={vi.fn()}
          onSubmitMove={vi.fn()}
          onShowRules={vi.fn()}
          onShowExit={vi.fn()}
        />
      );
      expect(screen.getByText("Game starts in").closest(".glass")).not.toBeNull();
      cleanup();
    }
  });
});

describe("the picture in the table's centre", () => {
  it("is the game's logo at a multiplayer table, on a desktop and on a phone", () => {
    expect(stage().querySelector(".tableLogo")?.getAttribute("src")).toBe(LOGO_SRC);
    cleanup();
    phone.portrait = true;
    expect(stage().querySelector(".mpmTableLogo")?.getAttribute("src")).toBe(LOGO_SRC);
  });
});
