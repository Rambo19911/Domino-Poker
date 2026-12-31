// @vitest-environment happy-dom
import type { GameState } from "@domino-poker/core";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { mulberry32 } from "@domino-poker/engine";
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { ClassicTable } from "../../components/classic/ClassicTable";
import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { DominoPokerGame } from "../../components/DominoPokerGame";
import { MpGameTable } from "../../components/mp/MpGameTable";
import { CATCH_UP_MS } from "../../lib/audio/useTableSounds";
import { BOSS_FACES, BOSS_LOOKS, bossNames } from "../../lib/boss/bosses";
import { safetyMove } from "../../lib/bot/liveness";
import { spStep, type SpMatch } from "../../lib/classic/spMatch";
import { classicTexts } from "../../lib/classic/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { initialClientView, type ConnectionStatus } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { SlamPlayer } from "../../lib/slam/player";
import { SlamShow } from "../../lib/slam/show";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { SHOWN_MS } from "../../lib/victory/effects/victoryFx";
import { visits } from "../../lib/visits/countVisits";
import { goingOut, tile } from "../classic/fixtures";
import { bot, closedFrame, eventFrame, human, listFrame, matchOverTable, playingTable, roomFrame, summary } from "../classic/rooms/frames";
import { KEY, RESULT, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";
import { fakeConnection } from "../live/fakeServer";
import { stubPen, wantMotion } from "../slam/table";
import { moveNothing } from "../teams/moving";
import { CRYSTAL_WINNER, frostAndCrest, OWLS, spreadPlayers } from "./frost";

/** The end of a match at each table: the winner is shown first, with the winner's own effect, and then the window with the result. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));
/** On an upright phone a table of Domino Poker draws the player first. */
const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));

vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const t = getAppStrings("en");
const noop = (): void => undefined;
let heard: string[] = [];
/** The games counted as begun and as finished (`useCountedGame`). */
let counted: string[] = [];
const audio = { play: (name: string) => void (name.endsWith("Click") || heard.push(name)) } as unknown as AudioSettings;

beforeEach(() => {
  heard = [];
  counted = [];
  phone.portrait = false;
  vi.spyOn(visits, "game").mockImplementation((step, game) => void counted.push(`${step} ${game}`));
  localStorage.clear();
  vi.useFakeTimers();
  wantMotion(true);
  stubPen();
});

afterEach(() => {
  cleanup();
  moveNothing();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** Lets time pass as a page does: it is drawn anew in between. */
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 50) await wait(Math.min(50, left));
}
/** The winner on the screen: whose effect, what is said, and whose picture. */
const shown = () => {
  const victory = document.querySelector<HTMLElement>(".victory:not([data-state='closing'])");
  return victory === null
    ? null
    : { effect: victory.dataset.effect, title: victory.querySelector(".victoryTitle")?.textContent, name: victory.querySelector(".victoryName")?.textContent, face: victory.querySelector(".profileAvatarImage")?.getAttribute("src") ?? null };
};
const result = () => document.querySelector(".winnerBanner")?.closest(".summaryDialog") ?? null;
const skip = () => [...document.querySelectorAll<HTMLButtonElement>(".victory button")].find(({ textContent }) => textContent === "Skip")!;
const press = (key: string) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key }));

const TILE = { side1: 6, side2: 6 };
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
type Looks = Partial<Record<0 | 1 | 2 | 3, PublicLoadout>>;

/** The last trick of a match: `tiles` of it lie on the table; `over`: the server has ended the match. */
function frame(tiles: 3 | 4, looks: Looks, over = false): SeatFrameInput {
  const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: TILE }));
  const done = Array.from({ length: tiles === 4 ? 7 : 6 }, () => trick);
  const seats = seatsOf(Object.fromEntries(Object.entries(looks).map(([seat, loadout]) => [seat, { loadout }])));
  return { seats, game: { phase: over ? "gameEnd" : tiles === 4 ? "roundEnd" : "playing", currentRound: 2, totalRounds: 2, completedTricks: done, currentTrick: tiles === 4 ? [] : trick.slice(0, 3) } };
}

/** A multiplayer room: Aleks77, in seat 2, has won, and Marta, in seat 0, looks at it. */
function room(input: SeatFrameInput, connection: ConnectionStatus = "connected", more: Partial<MpGameTableView> = {}) {
  const over = input.game?.phase === "gameEnd";
  const table = { ...cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }), ...(over ? { winnerSeatIndex: 2, standingsSeatOrder: [2, 0, 1, 3] } : {}), ...more };
  return <MpGameTable audio={audio} labels={t} table={table} view={{ ...initialClientView, connection }} hint={hint} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} />;
}

const LOOKS: Looks = { 0: { victory: "victory.coin-rain" }, 2: { victory: "victory.fireworks", frame: "frame.clockwork", plate: "plate.gold" } };
/** How long the last tile is seen before the winner is shown, and how soon after it the server ends the match. */
const SEEN_MS = 1_050;
const SERVER_MS = 800;
/** The result is there by now, whatever happens: the longest slam and the longest victory take as long. */
const IN_TIME_MS = SHOWN_MS + 1_400;

/** Plays the last tile, and waits until the winner is due. */
async function endOfRoom(looks: Looks = LOOKS, more: Partial<MpGameTableView> = {}) {
  const view = render(room(frame(3, looks)));
  view.rerender(room(frame(4, looks)));
  await wait(SERVER_MS);
  view.rerender(room(frame(4, looks, true), "connected", more));
  await wait(SEEN_MS - SERVER_MS);
  return view;
}

describe("a multiplayer room", () => {
  it("shows the winner in what the winner wears, whoever looks, and then the result", async () => {
    const view = render(room(frame(3, LOOKS)));
    view.rerender(room(frame(4, LOOKS)));
    await wait(SERVER_MS);
    view.rerender(room(frame(4, LOOKS, true)));
    // The last tile is still looked at.
    await wait(SEEN_MS - SERVER_MS - 5);
    expect([shown(), result(), heard]).toEqual([null, null, ["tilePlaced", "trickComplete"]]);
    await wait(5);
    expect([shown(), result(), heard]).toEqual([
      { effect: "victory.fireworks", title: "Winner", name: "Aleks77", face: "/assets/avatars/avatar-07.svg" },
      null,
      ["tilePlaced", "trickComplete", "matchWin"]
    ]);
    expect(document.querySelector(".victory .frameImg")?.getAttribute("src")).toContain("clockwork");
    expect(document.querySelector(".victoryName")?.getAttribute("data-plate")).toBe("gold");
    await wait(SHOWN_MS - 10);
    expect(result()).toBeNull();
    await wait(210);
    expect([shown(), result()?.querySelector(".winnerBanner")?.textContent]).toEqual([null, "Winner: Aleks77"]);
    expect(counted).toEqual(["start online", "finish online"]);
    await wait(5_000);
    expect([document.querySelector(".victory"), heard.filter((sound) => sound === "matchWin")]).toEqual([null, ["matchWin"]]);
  });

  it("waits for the strike of a slammed last tile, and lets its effect be seen", async () => {
    const looks: Looks = { ...LOOKS, 0: { slam: "slam.nebula" } };
    const view = render(room(frame(3, looks)));
    view.rerender(room(frame(4, looks)));
    await wait(SERVER_MS);
    view.rerender(room(frame(4, looks, true)));
    await wait(400);
    expect([heard, shown(), result()]).toEqual([["tilePlaced"], null, null]);
    await wait(500);
    expect([shown(), document.querySelector<HTMLCanvasElement>(".slamCanvas")?.dataset.on]).toEqual([null, ""]);
    await wait(600);
    expect(shown()?.name).toBe("Aleks77");
  });

  it.each([
    ["nothing", {}],
    ["an effect this version does not know", { victory: "victory.of-tomorrow" }],
    // It is earned in a cup's final, and worn by nobody.
    ["the wreath of a cup's final", { victory: "victory.royal-laurel" }]
  ])("has a plain light for a winner who wears %s", async (_, loadout) => {
    await endOfRoom({ 0: LOOKS[0]!, 2: loadout });
    expect(shown()).toMatchObject({ effect: "plain", name: "Aleks77" });
    await wait(SHOWN_MS - 10);
    expect(result()).toBeNull();
    await wait(120);
    expect([shown(), result() !== null]).toEqual([null, true]);
  });

  it("shows a bot as a bot", async () => {
    await endOfRoom({}, { winnerSeatIndex: 1, standingsSeatOrder: [1, 0, 2, 3] });
    expect(shown()).toMatchObject({ effect: "plain", name: "Bot", face: null });
    expect(document.querySelector(".victory .cupSeatBot")).not.toBeNull();
  });

  it.each([
    ["the button", () => act(() => skip().click())],
    ["a click anywhere", () => act(() => void fireEvent.click(document.querySelector(".victory")!))],
    ["Escape", () => press("Escape")],
    ["Enter", () => press("Enter")]
  ])("goes on to the result at once by %s, and the focus is in it", async (_, act) => {
    await endOfRoom();
    expect(document.activeElement).toBe(skip());
    await wait(300);
    act();
    expect([shown(), result()?.contains(document.activeElement)]).toEqual([null, true]);
    await wait(5_000);
    expect([document.querySelector(".victory"), result() !== null, heard.filter((sound) => sound === "matchWin").length]).toEqual([null, true, 1]);
  });

  it("does not hurry on who only looks: the way out is said to a screen reader, and seen by nobody", async () => {
    await endOfRoom();
    expect(skip().querySelector(".srOnly")?.textContent).toBe("Skip");
    expect(skip().className).not.toContain("uiButton");
  });

  it("tells a screen reader of the winner once", async () => {
    await endOfRoom();
    const victory = document.querySelector(".victory")!;
    expect(victory.getAttribute("role")).toBe("dialog");
    expect(victory.getAttribute("aria-labelledby")!.split(" ").map((id) => document.getElementById(id)?.textContent)).toEqual(["Winner", "Aleks77"]);
    expect(victory.querySelectorAll("[aria-live], [role='status'], [role='alert']")).toHaveLength(0);
  });

  it("shows only the result to who loads the page again, or was away as it ended", async () => {
    const view = render(room(frame(4, LOOKS, true)));
    expect([shown(), result() !== null, counted]).toEqual([null, true, []]);
    view.unmount();
    const other = render(room(frame(3, LOOKS)));
    other.rerender(room(frame(3, LOOKS), "reconnecting"));
    await wait(3_000);
    other.rerender(room(frame(3, LOOKS)));
    other.rerender(room(frame(4, LOOKS, true)));
    await wait(20);
    expect([shown(), result() !== null, heard]).toEqual([null, true, []]);
  });

  it("shows only the result to who does not look at the page", async () => {
    const hidden = vi.spyOn(document, "hidden", "get");
    const view = render(room(frame(3, LOOKS)));
    view.rerender(room(frame(4, LOOKS)));
    await wait(SERVER_MS);
    view.rerender(room(frame(4, LOOKS, true)));
    hidden.mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await wait(2_000);
    expect([shown(), result() !== null, heard]).toEqual([null, true, ["tilePlaced", "trickComplete"]]);
  });

  it("shows only the result, and at once, where the effects are turned off", async () => {
    tableEffects.set(false);
    const view = render(room(frame(3, LOOKS)));
    view.rerender(room(frame(4, LOOKS)));
    await wait(SERVER_MS);
    view.rerender(room(frame(4, LOOKS, true)));
    expect([document.querySelector(".victory"), result() !== null]).toEqual([null, true]);
    await wait(2_000);
    expect(heard).toEqual(["tilePlaced", "trickComplete", "matchWin"]);
  });

  /** The link is lost between the last tile and the end, and is back later or never. */
  const drop = (back: boolean) => async (view: ReturnType<typeof render>) => {
    view.rerender(room(frame(4, LOOKS, true), "reconnecting"));
    await pass(500);
    if (back) view.rerender(room(frame(4, LOOKS, true)));
  };
  const look = (isHidden: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(isHidden);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };
  const SLAM = { 0: { slam: "slam.nebula" }, 2: LOOKS[2]! } satisfies Looks;

  describe.each([["a plain last tile", LOOKS], ["a slammed last tile", SLAM]] as const)("brings the result in time, after %s,", (_, looks) => {
    it.each<[string, (view: ReturnType<typeof render>) => Promise<void> | void]>([
      ["when the link drops as the match ends", drop(false)],
      ["when the link drops as the match ends, and is back", drop(true)],
      ["when the page is hidden, and is looked at again", async () => (look(true), await pass(1_500), look(false))],
      ["when the page is hidden, and is not looked at again", () => look(true)],
      ["when the effects are turned off in between", () => act(() => tableEffects.set(false))],
      ["when the window changes its size", () => act(() => void window.dispatchEvent(new Event("resize")))]
    ])("%s", async (_what, happens) => {
      const view = render(room(frame(3, looks)));
      view.rerender(room(frame(4, looks)));
      await pass(SERVER_MS);
      view.rerender(room(frame(4, looks, true)));
      const from = performance.now();
      await happens(view);
      await pass(IN_TIME_MS - (performance.now() - from));
      expect([shown(), result() !== null]).toEqual([null, true]);
    });

    it.each([
      ["with motion", true],
      ["with less motion", false]
    ])("when nothing can be drawn: %s", async (_what, moves) => {
      wantMotion(moves);
      vi.spyOn(console, "error").mockImplementation(noop);
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
      const view = render(room(frame(3, looks)));
      view.rerender(room(frame(4, looks)));
      await pass(SERVER_MS);
      view.rerender(room(frame(4, looks, true)));
      await pass(IN_TIME_MS);
      expect([shown(), result() !== null]).toEqual([null, true]);
    });

    it.each([
      ["with motion", true],
      ["with less motion", false]
    ])("when the effects fail as they are drawn: %s", async (_what, moves) => {
      wantMotion(moves);
      vi.spyOn(console, "error").mockImplementation(noop);
      vi.spyOn(SlamShow.prototype, "strike").mockImplementation(() => {
        throw new Error("no effect");
      });
      const view = render(room(frame(3, looks)));
      view.rerender(room(frame(4, looks)));
      await pass(SERVER_MS);
      view.rerender(room(frame(4, looks, true)));
      await pass(IN_TIME_MS);
      expect([shown(), result() !== null]).toEqual([null, true]);
    });
  });

  it("brings the result even if it is never told that the winner is due", async () => {
    vi.spyOn(SlamPlayer.prototype, "send").mockImplementation(noop);
    const view = render(room(frame(3, LOOKS)));
    view.rerender(room(frame(4, LOOKS)));
    await pass(200);
    view.rerender(room(frame(4, LOOKS, true)));
    await pass(IN_TIME_MS);
    expect([shown(), result() !== null]).toEqual([null, true]);
  });

  it("forgets the winner where a new match begins before the winner is shown", async () => {
    const view = render(room(frame(3, LOOKS)));
    view.rerender(room(frame(4, LOOKS)));
    await pass(200);
    view.rerender(room(frame(4, LOOKS, true)));
    await pass(200);
    const next = frame(3, LOOKS);
    view.rerender(room({ ...next, game: { ...next.game, currentRound: 1, completedTricks: [], currentTrick: [] } }));
    await pass(6_000);
    expect([shown(), result(), heard.includes("matchWin")]).toEqual([null, null, false]);
  });

  it("stands still, and for a shorter time, for who wants less motion", async () => {
    wantMotion(false);
    await endOfRoom();
    expect(shown()?.effect).toBe("victory.fireworks");
    const pictures = vi.spyOn(window, "requestAnimationFrame");
    await wait(1_190);
    expect([pictures.mock.calls.length, result()]).toEqual([0, null]);
    await wait(20);
    expect([shown(), result() !== null]).toEqual([null, true]);
  });

  it("leaves nothing behind once the table has left the screen in the middle of it", async () => {
    const view = await endOfRoom();
    await wait(500);
    view.unmount();
    await wait(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("a Weekly Cup's table opens its window behind the winner", async () => {
  const cup = (state: TableState) => {
    const api: CupTableApi = { state, link: "open", screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000), ownMatch: "playing", canGo: false, notice: null, reactions: null, open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop };
    return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={t} viewerId={null} />;
  };
  const next = (state: TableState, input: SeatFrameInput, v: number) => reduceTables(state, { type: "frame", message: seatFrame({ ...input, v }), now: 5_000 });
  const before = next(EMPTY_TABLES, frame(4, LOOKS), 10);
  const view = render(cup(before));
  await wait(3_000);
  view.rerender(cup(next(before, { ...frame(4, LOOKS, true), result: RESULT, moment: { kind: "over" } }, 11)));
  await pass(IN_TIME_MS);
  expect([document.querySelector(".victory"), document.querySelector("section[role='dialog']") !== null, heard]).toEqual([null, true, ["matchWin"]]);
  expect(counted).toEqual(["start online", "finish online"]);
});

describe("Domino Poker against the computer", () => {
  /** A match played until its winner is shown. `look`: is told of the table four times a second. */
  async function playToTheEnd(numberOfRounds = 1, look = noop) {
    vi.spyOn(Math, "random").mockImplementation(mulberry32(20261218));
    render(<DominoPokerGame audio={audio} difficulty="medium" bossMatch={{ kind: "weekly" }} humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={t} numberOfRounds={numberOfRounds} spAward={150} onExitToLobby={noop} />);
    const choose = (selector: string): boolean => {
      const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find((one) => !one.disabled && one.closest("[inert]") === null);
      if (button !== undefined) act(() => button.click());
      return button !== undefined;
    };
    for (let ms = 0; ms < 200_000 && shown() === null; ms += 250) {
      void (choose(".bidDialog .bidButton") || choose(".numberDialog .numberChoices button") || choose(".humanTileButton, .mpmHandTile") || choose(".summaryDialog .primaryButton"));
      await wait(250);
      look();
    }
  }

  it.each([["on a computer", false], ["on an upright phone", true]])("shows the winner over the last trick, which has not left the table since: %s", async (_, isPhone) => {
    phone.portrait = isPhone;
    /** How many tiles lay on the table as each window with a round's points was there. */
    const underSummary: number[] = [];
    let last: readonly Element[] = [];
    const trick = () => [...document.querySelectorAll(isPhone ? ".mpmTrickTile" : ".playedTileWithLabel")];
    await playToTheEnd(2, () => {
      if (document.querySelector(".summaryDialog") !== null) underSummary.push(trick().length);
      else if (trick().length === 4) last = trick();
    });
    expect([[...new Set(underSummary)], shown() !== null]).toEqual([[0, 4], true]);
    expect(last).toHaveLength(4);
    for (const [nth, tile] of trick().entries()) expect(tile).toBe(last[nth]);
  });

  it("shows the one that the result calls the winner, a boss in its own effect", async () => {
    await playToTheEnd();
    expect(result()).toBeNull();
    const winner = shown()!;
    const names = bossNames("en");
    const boss = names.indexOf(winner.name!);
    expect(winner).toMatchObject(boss < 0 ? { effect: "plain", name: "Marta" } : { effect: BOSS_LOOKS[boss]!.victory, face: BOSS_FACES[boss] });
    await wait(SHOWN_MS + 100);
    expect(result()?.querySelector(".winnerBanner")?.textContent).toBe(`Winner: ${winner.name}`);
    expect(result()?.querySelector(".gameEndRewardValue")?.textContent).toBe("+150");
    expect(heard.filter((sound) => sound === "matchWin")).toHaveLength(1);
    expect(counted).toEqual(["start poker", "finish poker"]);
  });

  it.each([["on a computer", false], ["on an upright phone", true]])("lets the frost of Crystal Victory begin at the winner's place: %s", async (_, isPhone) => {
    phone.portrait = isPhone;
    await spreadPlayers();
    for (let seat = 0; seat < BOSS_LOOKS.length; seat++) vi.spyOn(BOSS_LOOKS as unknown as PublicLoadout[], seat as never, "get").mockReturnValue(CRYSTAL_WINNER as never);
    await playToTheEnd();
    await wait(0);
    expect(frostAndCrest()).toEqual({ from: shown()!.name, crest: OWLS });
  });
});

describe("Classic Domino against the computer", () => {
  const show = (match: SpMatch, loadout: PublicLoadout = { victory: "victory.coin-rain" }) => (
    <ClassicTable match={match} act={noop} me={{ name: "Marta", avatarUrl: null, title: null, loadout }} player={{ kind: "guest" }} t={classicTexts("en")} labels={t} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />
  );

  it("shows the winner once the player asks for the result", async () => {
    const view = render(show(goingOut([95, 0, 0, 0])));
    const last = spStep(goingOut([95, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    view.rerender(show(last));
    await wait(5_000);
    expect([shown(), result()]).toEqual([null, null]);
    view.rerender(show(spStep(last, { type: "next" })));
    await wait(0);
    // A guest has the picture that every guest has.
    expect([shown(), result(), heard.at(-1)]).toEqual([{ effect: "victory.coin-rain", title: "Winner", name: "Marta", face: "/assets/avatars/avatar-01.svg" }, null, "matchWin"]);
    await wait(SHOWN_MS);
    expect([shown(), [...document.querySelectorAll(".summaryDialog button")].map(({ textContent }) => textContent)]).toEqual([null, ["Back to lobby", "Play again"]]);
  });

  it("lets the frost of Crystal Victory begin at the winner's place", async () => {
    await spreadPlayers();
    const view = render(show(goingOut([95, 0, 0, 0]), CRYSTAL_WINNER));
    const last = spStep(goingOut([95, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    view.rerender(show(last, CRYSTAL_WINNER));
    await wait(5_000);
    view.rerender(show(spStep(last, { type: "next" }), CRYSTAL_WINNER));
    await wait(0);
    expect(frostAndCrest()).toEqual({ from: "Marta", crest: OWLS });
  });
});

describe("a Classic Domino room", () => {
  const PLAYED = [{ type: "PLAYED", seat: 0, tile: { side1: 6, side2: 3 }, end: "right", source: "player" }] as const;

  async function end(you: 0 | null, untilShown = true, ben: PublicLoadout = { victory: "victory.coin-rain" }) {
    const seats = [human("Anna", { loadout: { victory: "victory.fireworks" } }), human("Ben", { avatar: "avatar-07", loadout: ben }), bot, bot] as const;
    vi.setSystemTime(10_000);
    const world = fakeConnection();
    render(
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <ClassicRoomsScreen account={{ identity: "u-anna", guest: false, player: { kind: "guest" }, balance: 0, refresh: noop }} labels={t} locale="en" audio={audio} onExit={noop} />
      </LiveConnectionProvider>
    );
    const socket = world.last();
    act(() => void socket.up());
    const emit = (message: object) => act(() => socket.emit(message));
    if (you === null) {
      emit(listFrame([summary({ state: "PLAYING", seats: [...seats] })]));
      act(() => [...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Watch")!.click());
    }
    emit(roomFrame({ state: "PLAYING", seats }, you));
    emit(eventFrame([], playingTable(), you));
    await wait(CATCH_UP_MS);
    emit(eventFrame(PLAYED, matchOverTable({ round: 1 }), you));
    emit(roomFrame({ state: "RESULT", seats, decideBy: 40_000 }, you));
    for (let ms = 0; untilShown && ms < 20_000 && shown() === null; ms += 100) await wait(100);
    return emit;
  }

  it("shows the winner to a player, and the owner's time to choose runs on under it", async () => {
    await end(0);
    expect([shown(), result(), heard.at(-1)]).toEqual([{ effect: "victory.coin-rain", title: "Winner", name: "Ben", face: "/assets/avatars/avatar-07.svg" }, null, "matchWin"]);
    const from = Date.now();
    await wait(1_000);
    act(() => skip().click());
    const seconds = Number(/\d+/.exec(document.querySelector(".classicResultHint")!.textContent!)![0]);
    expect(Math.abs(seconds - (40_000 - from - 1_000) / 1_000)).toBeLessThanOrEqual(1);
    expect(counted).toEqual(["start online", "finish online"]);
  });

  it.each([["a player", 0], ["one who watches", null]] as const)("lets the frost of Crystal Victory begin at the winner's place, for %s", async (_, you) => {
    await spreadPlayers();
    await end(you, true, CRYSTAL_WINNER);
    expect(frostAndCrest()).toEqual({ from: "Ben", crest: OWLS });
  });

  it("shows the same to who only watches", async () => {
    await end(null);
    expect(shown()).toMatchObject({ effect: "victory.coin-rain", name: "Ben" });
    expect(counted).toEqual([]);
  });

  it("is gone with its winner when it closes before the winner is shown", async () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const emit = await end(0, false);
    emit(closedFrame("owner_left"));
    await pass(6_000);
    expect([shown(), result(), document.querySelector(".classicTable")]).toEqual([null, null, null]);
    expect(heard).not.toContain("matchWin");
  });

  it("brings the result even if it is never told that the winner is due", async () => {
    vi.spyOn(SlamPlayer.prototype, "send").mockImplementation(noop);
    await end(0, false);
    // The last round is looked at first, as ever.
    await pass(CLASSIC_CONFIG.roundPauseMs + IN_TIME_MS);
    expect([shown(), result() !== null]).toEqual([null, true]);
  });

  it("does not keep the winner on the screen once the room goes on", async () => {
    const emit = await end(0);
    await wait(500);
    emit(roomFrame({ state: "REMATCH", seats: [human("Anna"), human("Ben"), bot, bot], startsAt: 60_000 }, 0));
    await wait(400);
    expect([document.querySelector(".victory"), result()]).toEqual([null, null]);
  });
});
