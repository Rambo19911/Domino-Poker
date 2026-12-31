// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { LeaderboardDialog } from "../../components/LeaderboardDialog";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import type { UseCup } from "../../lib/cup/useCup";
import { getAppStrings } from "../../lib/i18n";
import type { ReactionLine, ReactionNews } from "../../lib/reactions/news";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { KEY, ME, RESULT, seatFrame, seatsOf } from "../cup/table/messages";
import { keyOf, PUBLIC_KEY } from "../publicKey";
import { profileServer, type ProfileServer } from "./profileServer";

/**
 * The windows of players as they are opened from a table and a leaderboard. The table
 * is the cup's; a room of Domino Poker draws the same one.
 */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const noop = (): void => {};
const move = vi.fn();
const bid = vi.fn();

let server: ProfileServer;
beforeEach(() => {
  server = profileServer();
  // Less motion: a window closed is gone at once.
  vi.useFakeTimers({ toFake: ["Date"], now: 10_000 });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: noop, removeEventListener: noop }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  phone.portrait = false;
});

/** Aleks77 is the account whose card the server has. */
const seats = seatsOf({ 2: { publicKey: PUBLIC_KEY } as Partial<cup.SeatTableMessage["view"]["seats"][number]> });
const stateOf = (input: Parameters<typeof seatFrame>[0]): TableState =>
  reduceTables(EMPTY_TABLES, { type: "frame", message: seatFrame({ seats, ...input }), now: 5_000 });

function tableOf(state: TableState, reactions: ReactionLine | null = null) {
  const api: CupTableApi = {
    state,
    screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000),
    ownMatch: "playing", canGo: false,
    notice: null,
    reactions,
    link: "open",
    open: noop,
    leave: noop,
    watch: noop,
    bid,
    move,
    openEye: () => false,
    resume: noop,
    chat: noop,
    draft: noop,
    playHere: noop
  };
  return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={labels} viewerId={ME} />;
}

const playing = (player: number): TableState => stateOf({ game: { phase: "playing", currentPlayerIndex: player, turnId: `t-${player}`, deadlineAt: 1_020_000 }  });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const windowNow = () => screen.queryByRole("dialog");

describe.each([["computer", false], ["phone", true]])("at a table on a %s", (_name, portrait) => {
  beforeEach(() => {
    phone.portrait = portrait;
  });

  it("an account's avatar opens its card, a bot's a small window, and nothing is played", async () => {
    render(tableOf(playing(0)));
    await press("Profile of Aleks77");
    expect(within(windowNow()!).getByText("1,128")).toBeTruthy();
    expect(windowNow()!.textContent).toContain(`${labels.yourTurn}15s`);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(windowNow()).toBeNull();
    await press("Profile of Bot");
    expect(windowNow()!.className).toContain("playerNoteDialog");
    expect([move, bid].flatMap((each) => each.mock.calls)).toEqual([]);
  });

  it("shows the name at once, and says so when the card cannot be had", async () => {
    server.read = "unreachable";
    render(tableOf(playing(2)));
    fireEvent.click(screen.getByRole("button", { name: "Profile of Aleks77" }));
    expect(within(windowNow()!).getByRole("heading", { name: "Aleks77" })).toBeTruthy();
    await act(async () => {});
    expect(within(windowNow()!).getByRole("heading", { name: "Aleks77" })).toBeTruthy();
    server.read = "answers";
    await act(async () => void fireEvent.click(within(windowNow()!).getByRole("button", { name: "Try again" })));
    expect(within(windowNow()!).getByText("1,128")).toBeTruthy();
  });

  it("gives way to the viewer's turn, to the round's end and to the match's", async () => {
    for (const next of [playing(0), stateOf({ moment: { kind: "round_result", round: 1, until: 1_030_000 }, game: { phase: "roundEnd" } }), stateOf({ v: 11, result: RESULT, moment: { kind: "over" } })]) {
      const view = render(tableOf(playing(2)));
      await press("Profile of Aleks77");
      expect(windowNow()?.className).toContain("playerCardDialog");
      view.rerender(tableOf(next));
      expect(document.querySelector(".playerCardDialog")).toBeNull();
      cleanup();
    }
  });

  it("mutes the player whose card it is, for this browser alone, and there is no such button for a bot or oneself", async () => {
    let tell: (news: ReactionNews) => void = noop;
    const line: ReactionLine = { send: () => true, give: () => true, subscribe: (listener) => ((tell = listener), noop) };
    const react = () => act(() => tell({ kind: "shown", seat: 2, reactionId: "😂" }));
    const bubble = () => document.querySelector('.reactionBubble[data-at="2"]');
    render(tableOf(playing(0), line));
    react();
    expect(bubble()?.textContent).toBe("😂");
    await press("Profile of Aleks77");
    await press("Mute");
    expect(bubble()).toBeNull();
    react();
    expect(bubble()).toBeNull();
    await press("Unmute");
    expect(bubble()).not.toBeNull();
    for (const other of ["Bot", "Marta"]) {
      fireEvent.keyDown(document, { key: "Escape" });
      await press(`Profile of ${other}`);
      expect(within(windowNow()!).queryByRole("button", { name: "Mute" }), other).toBeNull();
    }
  });

  it("stays through the turn it was opened in", async () => {
    const view = render(tableOf(playing(0)));
    await press("Profile of Aleks77");
    view.rerender(tableOf(playing(1)));
    view.rerender(tableOf(playing(2)));
    expect(windowNow()?.className).toContain("playerCardDialog");
  });
});

describe("in the leaderboard", () => {
  it("a player's card takes the list's place and gives it back, with the focus where it was", async () => {
    const entry = { rank: 1, publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-02", wins: 9, losses: 1, gamesPlayed: 10, winRate: 0.9, language: "en" };
    const others = [{ ...entry, rank: 2, username: "Old", publicKey: "u-77" }, { ...entry, rank: 3, username: "Ben", publicKey: keyOf("ben") }];
    const card = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).includes("/leaderboard") ? Response.json({ entries: [entry, ...others], me: { status: "anonymous" }, minGames: 10 }) : card(url, init)
    );
    render(<StrictMode><LeaderboardDialog audio={audio} labels={labels} getToken={() => undefined} onClose={noop} /></StrictMode>);
    await screen.findByText("Marta");
    // What is not a key is never asked for, nor shown as a button.
    expect(screen.getAllByRole("button", { name: /^Profile of/ }).map((button) => button.getAttribute("aria-label"))).toEqual(["Profile of Marta", "Profile of Ben"]);

    await press("Profile of Marta");
    expect(screen.queryByText("Ben")).toBeNull();
    expect(within(windowNow()!).getByText("1,128")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByText("Ben")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Profile of Marta");
    // And as well the second time.
    await press("Profile of Marta");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Profile of Marta");
  });
});

it("an avatar with nothing to open is a picture, in every game against the computer", () => {
  const { container } = render(<><PlayerAvatar place="table" src="/a.webp" loadout={undefined} /><PlayerAvatar place="leaderboard" src="/a.webp" loadout={undefined} /></>);
  expect(container.querySelector("button")).toBeNull();
});
