// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { getAppStrings } from "../../lib/i18n";
import { cupTableView } from "../../lib/cup/table/tableView";
import { MP_MOBILE_POS } from "../../lib/mp/mobileLayout";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame } from "../cup/table/messages";

declare global {
  interface Window {
    /** happy-dom's own controls of the test window. */
    readonly happyDOM?: { setViewport(size: { readonly width: number; readonly height: number }): void };
  }
}

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

/** The viewer's seat is asked for a bid: the round has just been dealt. */
const bidding = cupTableView(seatFrame({ game: { turnId: "t-1" } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
const audio = { play: vi.fn() } as unknown as AudioSettings;

function windowOf(width: number, height: number): void {
  window.happyDOM?.setViewport({ width, height });
}

/** Where the bid dialog is drawn: its centre and scale, in window pixels. */
function bidPlace(): { readonly x: number; readonly y: number; readonly scale: number } {
  render(
    <MpPlayStage
      audio={audio}
      labels={getAppStrings("en")}
      table={bidding}
      errorToast={null}
      onSubmitBid={vi.fn()}
      onSubmitMove={vi.fn()}
      onShowRules={vi.fn()}
      onShowExit={vi.fn()}
    />
  );
  const box = screen.getByRole("dialog", { name: "How many tricks will you take?" }).parentElement!;
  const scale = /scale\(([\d.]+)\)/u.exec(box.style.transform)?.[1];
  return { x: parseFloat(box.style.left), y: parseFloat(box.style.top), scale: Number(scale) };
}

/** The bid dialog's height in window pixels at scale 1 (`.bidDialog` in dialogs.css). */
const BID_HEIGHT = 260;
/** A hand tile's height on the phone stage (`.mpmHandTile` in mp-mobile-table.css). */
const PHONE_TILE = 234;

afterEach(() => {
  cleanup();
  phone.portrait = false;
  windowOf(1024, 768);
});

describe("the bid dialog", () => {
  it("stands over the centre of the table on a desktop, not the window's, at its own size", () => {
    windowOf(1280, 720);
    const place = bidPlace();
    // The 1920×1080 stage fills a 1280×720 window at 2/3; the table's circle is centred at (673, 545) on it.
    expect(place.x).toBeCloseTo((673 * 2) / 3, 1);
    expect(place.y).toBeCloseTo((545 * 2) / 3, 1);
    expect(place.scale).toBe(1);
  });

  it("follows the table when the stage is letterboxed in a wide window", () => {
    windowOf(1920, 800);
    const scale = 800 / 1080;
    const left = (1920 - 1920 * scale) / 2;
    const place = bidPlace();
    expect(place.x).toBeCloseTo(left + 673 * scale, 1);
    expect(place.y).toBeCloseTo(545 * scale, 1);
  });

  it("stands over the centre of the table on a phone", () => {
    phone.portrait = true;
    windowOf(390, 844);
    const stage = Math.min(390 / 1080, 844 / 2340);
    const place = bidPlace();
    expect(place.x).toBeCloseTo((390 - 1080 * stage) / 2 + MP_MOBILE_POS.table.cx * 1080 * stage, 1);
    expect(place.y).toBeCloseTo((844 - 2340 * stage) / 2 + MP_MOBILE_POS.table.cy * 2340 * stage, 1);
  });

  it.each([
    [360, 780],
    [390, 844],
    [430, 932],
    [412, 915],
    [768, 1024]
  ])("keeps clear of the player's hand on a %i×%i phone", (width, height) => {
    phone.portrait = true;
    windowOf(width, height);
    const stage = Math.min(width / 1080, height / 2340);
    const top = (height - 2340 * stage) / 2;
    const handTop = top + (Math.min(...MP_MOBILE_POS.hand.map((pos) => pos.cy)) * 2340 - PHONE_TILE / 2) * stage;
    const place = bidPlace();
    expect(place.y + (BID_HEIGHT * place.scale) / 2).toBeLessThan(handTop);
    expect(place.scale).toBeGreaterThan(0.6);
  });
});
