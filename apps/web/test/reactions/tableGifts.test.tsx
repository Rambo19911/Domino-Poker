// @vitest-environment happy-dom
import type { cup, GiftRequest, SeatGift } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import type { UseCup } from "../../lib/cup/useCup";
import { getAppStrings } from "../../lib/i18n";
import { FLIGHT_MS } from "../../lib/reactions/giftShelf";
import type { ReactionLine, ReactionNews } from "../../lib/reactions/news";
import { reactionsShown } from "../../lib/reactions/shown";
import { CoinsContext } from "../../lib/store/CoinsContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { KEY, ME, publicFrame, seatFrame, seatsOf } from "../cup/table/messages";
import { PUBLIC_KEY } from "../publicKey";
import { profileServer } from "../profile/profileServer";

/** The gifts at a table, as its players see and give them. The table is the cup's; the others have the same parts. */

type SeatPart = Partial<cup.SeatTableMessage["view"]["seats"][number]>;

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const noop = (): void => {};
const refresh = vi.fn();
const reduced = { on: false };
let tell: (news: ReactionNews) => void = noop;
let asked: GiftRequest[] = [];
const line: ReactionLine = { send: () => true, give: (request) => asked.push(request) > 0, subscribe: (listener) => ((tell = listener), noop) };

beforeEach(() => {
  profileServer();
  asked = [];
  reduced.on = false;
  vi.useFakeTimers({ now: 10_000, toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduced.on && query.includes("reduce"), media: query, addEventListener: noop, removeEventListener: noop }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  reactionsShown.set(true);
});

const stateOf = (gifts: Readonly<Record<number, SeatGift>> = {}, watched = false): TableState => {
  const parts: Record<number, SeatPart> = { 2: { publicKey: PUBLIC_KEY } as SeatPart };
  for (const [seat, gift] of Object.entries(gifts)) parts[Number(seat)] = { ...parts[Number(seat)], gift } as SeatPart;
  const seats = seatsOf(parts);
  const game = { phase: "playing", currentPlayerIndex: 0, turnId: "t-0", deadlineAt: 1_020_000 } as const;
  if (!watched) return reduceTables(EMPTY_TABLES, { type: "frame", message: seatFrame({ seats, game }), now: 5_000 });
  return reduceTables(reduceTables(EMPTY_TABLES, { type: "watch", key: KEY, requestId: "w" }), { type: "frame", message: publicFrame({ key: KEY, seats, game }), now: 5_000 });
};

function table(state: TableState, { balance = 50_000 as number | null, signedIn = true } = {}) {
  const watched = state.watch !== null;
  const api: CupTableApi = {
    state,
    screen: tableScreen(state, { cancelled: null, seatedAt: watched ? null : KEY }, 5_000),
    ownMatch: "playing", canGo: false, notice: null, reactions: line, link: "open",
    open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop
  };
  return (
    <CoinsContext.Provider value={{ signedIn, balance, refresh }}>
      <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={labels} viewerId={watched ? "nobody" : ME} />
    </CoinsContext.Provider>
  );
}

const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const hear = (news: ReactionNews) => act(async () => tell(news));
const windowNow = () => screen.queryByRole("dialog");
const icon = (at: number) => document.querySelector(`.giftIcon[data-at="${at}"]`);
const iconText = (at: number) => icon(at) && `${icon(at)!.querySelector("img")!.getAttribute("src")!.split("/").at(-1)} ${icon(at)!.textContent}`.trim();

async function openGifts(of = "Aleks77"): Promise<HTMLElement> {
  await press(`Profile of ${of}`);
  await press("Send a gift");
  return windowNow()!;
}

describe("the window of gifts", () => {
  it("gives one with two presses, says what it costs and what one has, and closes once it is paid", async () => {
    render(table(stateOf()));
    const window = await openGifts();
    expect(within(window).getByRole("heading").textContent).toBe("Gift for Aleks77");
    expect(window.textContent).toContain("50,000");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(window.querySelectorAll("[data-gift]")).toHaveLength(16);
    expect(within(window).getByRole("button", { name: "Rose, 1,500" })).toBeTruthy();
    await press("Rose, 1,500");
    await press(/^Send Rose · 1,500/);
    await press(/^Sending/);
    expect(asked).toEqual([{ toSeat: 2, giftId: "gift.rose", uuid: expect.any(String) }]);
    await hear({ kind: "giftTaken" });
    await pass(400);
    expect(windowNow()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(2);

    await openGifts();
    await press("Rose, 1,500");
    await press(/^Wait \d+ s/);
    expect(asked).toHaveLength(1);
  });

  it("asks once more only about the first gift over 5,000", async () => {
    render(table(stateOf()));
    await openGifts();
    await press("Whiskey, 5,000");
    await press(/^Send Whiskey/);
    expect(asked).toHaveLength(1);
    await hear({ kind: "giftTaken" });
    await pass(11_000);

    await openGifts();
    await press("Champagne, 6,000");
    await press(/^Send Champagne · 6,000/);
    expect(asked).toHaveLength(1);
    expect(windowNow()!.textContent).toContain("Spend 6,000?");
    await press("Cancel");
    await press(/^Send Champagne/);
    // Another gift is another question.
    await press("Mushroom, 7,000");
    await press(/^Send Mushroom/);
    await press(/^Confirm · 7,000/);
    expect(asked).toHaveLength(2);
    await hear({ kind: "giftTaken" });
    await pass(11_000);

    await openGifts();
    await press("Crown, 15,000");
    await press(/^Send Crown/);
    expect(asked).toHaveLength(3);
  });

  it("sends nothing one has too few coins for, and invites a guest to sign in", async () => {
    const view = render(table(stateOf(), { balance: 1_000 }));
    await openGifts();
    await press("Rose, 1,500");
    expect(windowNow()!.textContent).toContain("You need 500 more");
    await press(/^Send Rose/);
    expect(asked).toEqual([]);
    view.rerender(table(stateOf(), { balance: null, signedIn: false }));
    expect(windowNow()!.textContent).toContain("Sign in to send gifts");
    expect(within(windowNow()!).queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("says why it was not sent, there or over the table once it is closed", async () => {
    render(table(stateOf()));
    await openGifts();
    await press("Rose, 1,500");
    await press(/^Send Rose/);
    await hear({ kind: "giftRefused", reason: "short" });
    expect(within(windowNow()!).getByRole("status").textContent).toContain("You don't have enough coins for this gift.");
    await press(/^Send Rose/);
    fireEvent.keyDown(document, { key: "Escape" });
    await pass(400);
    await hear({ kind: "giftRefused", reason: "notPlaying" });
    expect(document.querySelector(".reactionNotice")?.textContent).toBe("You can send gifts only while the game is on.");
  });

  it("is there for a bot too, and gives to the one that was pressed; not for oneself, a watcher or who has hidden the gifts", async () => {
    render(table(stateOf()));
    await openGifts("Bot");
    await press("Clover, 750");
    await press(/^Send Clover/);
    expect(asked[0]!.toSeat).toBe(1);
    cleanup();
    const hasButton = async (state: TableState, of: string) => {
      render(table(state));
      await press(`Profile of ${of}`);
      const has = screen.queryByRole("button", { name: "Send a gift" }) !== null;
      cleanup();
      return has;
    };
    expect(await hasButton(stateOf(), "Aleks77")).toBe(true);
    expect(await hasButton(stateOf(), "Marta")).toBe(false);
    expect(await hasButton(stateOf({}, true), "Aleks77")).toBe(false);
    reactionsShown.set(false);
    expect(await hasButton(stateOf(), "Aleks77")).toBe(false);
  });
});

describe("the gifts by the players", () => {
  const rose = { kind: "given", gift: { fromSeat: 2, toSeat: 0, giftId: "gift.rose" } } as const;

  it("fly there and stay, the last one with how many they are, until the round ends", async () => {
    const view = render(table(stateOf()));
    await hear(rose);
    view.rerender(table(stateOf({ 0: { giftId: "gift.rose", count: 1 } })));
    expect(document.querySelectorAll(".giftFlight")).toHaveLength(1);
    expect(icon(0)).toBeNull();
    await pass(FLIGHT_MS);
    expect(document.querySelector(".giftFlight")).toBeNull();
    expect(iconText(0)).toBe("rose.webp");
    await hear({ ...rose, gift: { ...rose.gift, giftId: "gift.crown" } });
    view.rerender(table(stateOf({ 0: { giftId: "gift.crown", count: 2 } })));
    await pass(FLIGHT_MS);
    expect(iconText(0)).toBe("crown.webp ×2");
    expect(screen.getByText("Marta: Crown ×2")).toBeTruthy();
    view.rerender(table(stateOf()));
    expect(icon(0)).toBeNull();
  });

  it("are there at once for who comes in the middle, and for a watcher", () => {
    render(table(stateOf({ 1: { giftId: "gift.bell", count: 1 } })));
    expect(iconText(1)).toBe("bell.webp");
    cleanup();
    render(table(stateOf({ 1: { giftId: "gift.bell", count: 3 } }, true)));
    expect([0, 1, 2, 3].map(iconText).filter(Boolean)).toEqual(["bell.webp ×3"]);
    expect(document.querySelector(".giftFlight")).toBeNull();
  });

  it("are hidden with the switch, and those of a muted player with their stickers", async () => {
    const view = render(table(stateOf()));
    await hear(rose);
    view.rerender(table(stateOf({ 0: { giftId: "gift.rose", count: 1 } })));
    await pass(FLIGHT_MS);
    act(() => reactionsShown.set(false));
    expect(icon(0)).toBeNull();
    act(() => reactionsShown.set(true));
    expect(icon(0)).not.toBeNull();
    await press("Profile of Aleks77");
    await press("Mute");
    expect(icon(0)).toBeNull();
    await press("Unmute");
    expect(icon(0)).not.toBeNull();
  });

  it("only appear for who wants less motion", async () => {
    reduced.on = true;
    const view = render(table(stateOf()));
    await hear(rose);
    view.rerender(table(stateOf({ 0: { giftId: "gift.rose", count: 1 } })));
    expect(document.querySelector(".giftFlight")).toBeNull();
    expect(iconText(0)).toBe("rose.webp");
  });
});
