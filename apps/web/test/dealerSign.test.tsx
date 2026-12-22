// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import type { AudioSettings } from "../lib/useAudioSettings";
import { seatFrame, seatsOf } from "./cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
// The bots think forever: the table stays as it was dealt.
vi.mock("../lib/bot/botBridge", () => ({
  decideBid: () => new Promise(() => undefined),
  decideMove: () => new Promise(() => undefined)
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;

function singlePlayer(): HTMLElement {
  return render(
    <DominoPokerGame
      audio={audio}
      difficulty="medium"
      humanProfile={{ avatarUrl: null, displayName: "Tester", title: null }}
      labels={labels}
      numberOfRounds={2}
      onGameEnd={vi.fn()}
      onExitToLobby={vi.fn()}
    />
  ).container;
}

/** A table where the seat that deals bid 4, and `turn` has 30 seconds left. */
function multiplayer({ dealer, turn }: { readonly dealer: 0 | 1 | 2 | 3; readonly turn: 0 | 1 | 2 | 3 }): HTMLElement {
  const view = cupTableView(
    seatFrame({ seats: seatsOf({ [dealer]: { bid: 4 } }), game: { phase: "playing", dealerIndex: dealer, currentPlayerIndex: turn } }),
    { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }
  );
  const table = { ...view, deadlineAt: Date.now() + 30_000 };
  return render(
    <MpPlayStage audio={audio} labels={labels} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
  ).container;
}

const all = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const signsIn = (container: HTMLElement) => all(container, "*").filter((element) => element.children.length === 0 && element.textContent === labels.dealer);

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe("the Dealer sign stands beside the numbers of the seat that deals", () => {
  it("single player: in the dealer's numbers, not on the circle", () => {
    const container = singlePlayer();
    const signs = signsIn(container);
    expect(signs).toHaveLength(1);
    expect(signs[0]!.closest(".playerProfile")).toBeNull();
    const dealerSeat = all(container, ".playerProfile").findIndex((circle) => circle.classList.contains("dealer"));
    expect(all(container, ".playerStats").findIndex((stats) => stats.contains(signs[0]!))).toBe(dealerSeat);
  });

  it("multiplayer: in the dealer's numbers, not on the circle, which still glows", () => {
    const container = multiplayer({ dealer: 2, turn: 0 });
    const signs = signsIn(container);
    expect(signs).toHaveLength(1);
    expect(signs[0]!.closest(".playerProfile")).toBeNull();
    expect(signs[0]!.closest(".playerStats")!.textContent).toBe("Tricks Bid: 4Tricks Won: 0Dealer");
    expect(all(container, ".playerProfile.dealer").map((circle) => circle.textContent)).toEqual(["Aleks77"]);
  });

  it("the dealer's clock is in the sign's own row, after it", () => {
    const container = multiplayer({ dealer: 2, turn: 2 });
    expect(signsIn(container)[0]!.parentElement!.textContent).toBe("Dealer30s");
  });

  it("a seat has a third row only for a sign or a clock", () => {
    const container = multiplayer({ dealer: 2, turn: 1 });
    expect(all(container, ".playerStats").map((stats) => [...stats.children].map((row) => row.textContent).slice(2)).sort()).toEqual([[], [], ["30s"], ["Dealer"]]);
  });

  it.each([
    ["single player", singlePlayer],
    ["multiplayer", () => multiplayer({ dealer: 2, turn: 2 })]
  ])("phone, %s: the dealer is the D in the summary, and no pill", (_, table) => {
    phone.portrait = true;
    const container = table();
    expect(all(container, `[aria-label="${labels.dealer}"]`).map((mark) => mark.textContent)).toEqual(["D"]);
    expect(signsIn(container)).toHaveLength(0);
  });
});
