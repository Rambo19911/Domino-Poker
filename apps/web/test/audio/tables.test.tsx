// @vitest-environment happy-dom
import type { GameState } from "@domino-poker/core";
import { legalPlays } from "@domino-poker/core/classic";
import { mulberry32 } from "@domino-poker/engine";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode, useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { ClassicTable } from "../../components/classic/ClassicTable";
import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { DominoPokerGame } from "../../components/DominoPokerGame";
import { MpGameTable } from "../../components/mp/MpGameTable";
import { CATCH_UP_MS } from "../../lib/audio/useTableSounds";
import { safetyMove } from "../../lib/bot/liveness";
import { botTurn, HUMAN, pauseOf, spStep, startSpMatch, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { classicTexts } from "../../lib/classic/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import type { LinkState } from "../../lib/live/sharedConnection";
import { initialClientView, type ConnectionStatus } from "../../lib/mp/clientView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { LONGEST_FLIGHT_MS } from "../../lib/slam/throw";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { goingOut, tile } from "../classic/fixtures";
import { bot, eventFrame, human, matchOverTable, playingTable, roomFrame, roundOverTable, stateFrame } from "../classic/rooms/frames";
import { KEY, NEXT_KEY, OTHER_KEY, publicFrame, RESULT, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";
import { fakeConnection } from "../live/fakeServer";

/**
 * What each of the five tables sounds through a match of two rounds, and what it
 * keeps silent about: a match joined half-way, a link that was lost, a page that slept.
 */

vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const t = getAppStrings("en");
const noop = (): void => undefined;
let heard: string[] = [];
/** The table's own sounds, in order; the clicks of its buttons are left out. */
const audio = { play: (name: string) => void (name.endsWith("Click") || heard.push(name)) } as unknown as AudioSettings;
/** What was heard since the last look. */
const since = (): string[] => heard.splice(0);

const TRICK = ["tilePlaced", "tilePlaced", "tilePlaced", "tilePlaced", "trickComplete"];
const ROUND = ["deal", ...Array.from({ length: 7 }, () => TRICK).flat()];
const MATCH = [...ROUND, "roundWin", ...ROUND, "matchWin"];

beforeEach(() => {
  heard = [];
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A step of a table and all its sounds are over: as long as a server holds a finished trick. */
const STEP_MS = 1_700;
/** Of a slammed tile, from the play to the strike. */
const FLIGHT_MS = 495;
/** How long the table itself holds a finished trick. */
const TRICK_ON_TABLE_MS = 1_500;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("Domino Poker against the computer", () => {
  it("sounds every deal, tile and trick, the points of a round, and at the end the winner instead", async () => {
    vi.spyOn(Math, "random").mockImplementation(mulberry32(20261218));
    render(
      <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={t} numberOfRounds={2} onExitToLobby={noop} />
    );
    const press = (selector: string, text?: string): boolean => {
      const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find(
        (one) => !one.disabled && one.closest("[inert]") === null && (text === undefined || one.textContent === text)
      );
      if (button !== undefined) act(() => button.click());
      return button !== undefined;
    };
    for (let ms = 0; ms < 400_000 && document.querySelector(".winnerBanner") === null; ms += 250) {
      void (press(".bidDialog .bidButton") || press(".numberDialog .numberChoices button") || press(".primaryButton", t.continueGame) || press(".humanTileButton"));
      await wait(250);
    }
    expect(heard).toEqual(MATCH);
  });
});

/** A match of two rounds as a server shows it, one move after another. */
function* serverMatch(): Generator<SeatFrameInput> {
  const play = (playerIndex: number) => ({ playerIndex, tile: { side1: 6, side2: 6 } });
  const trick = [0, 1, 2, 3].map(play);
  for (const currentRound of [1, 2]) {
    const game = { currentRound, totalRounds: 2 };
    yield { game };
    yield { game: { ...game, turnId: "bid", deadlineAt: 1_010_000 }, seats: seatsOf({ 1: { bid: 2 } }) };
    for (let done = 0; done < 7; done += 1) {
      const completedTricks = Array.from({ length: done }, () => trick);
      for (const count of [1, 2, 3]) yield { game: { ...game, phase: "playing", completedTricks, currentTrick: trick.slice(0, count) } };
      yield { game: { ...game, phase: done === 6 ? "roundEnd" : "playing", completedTricks: [...completedTricks, trick] } };
    }
    if (currentRound === 2) yield { game: { ...game, phase: "gameEnd", completedTricks: Array.from({ length: 7 }, () => trick) } };
  }
}
/** The frame in which `tiles` lie on the table of round 1. */
const withTiles = (tiles: number): SeatFrameInput => [...serverMatch()][1 + tiles]!;

const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
function roomTable(input: SeatFrameInput, connection: ConnectionStatus = "connected") {
  const table = cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
  return (
    <StrictMode>
      <MpGameTable audio={audio} labels={t} table={table} view={{ ...initialClientView, connection }} hint={hint} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} />
    </StrictMode>
  );
}

function cupScreen(state: TableState, link: LinkState = "open") {
  const api: CupTableApi = {
    state, link, screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000), ownMatch: "playing", canGo: false, notice: null, reactions: null,
    open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop
  };
  return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={t} viewerId={null} />;
}
const cupState = (state: TableState, message: Parameters<typeof cupFrame>[0]) => reduceTables(state, cupFrame(message));
const cupFrame = (message: ReturnType<typeof seatFrame> | ReturnType<typeof publicFrame>) => ({ type: "frame", message, now: 5_000 }) as const;

describe("a multiplayer room", () => {
  it("sounds the same as the game against the computer", async () => {
    const view = render(<></>);
    for (const moment of serverMatch()) {
      view.rerender(roomTable(moment));
      await wait(STEP_MS);
    }
    expect(heard).toEqual(MATCH);
  });

  /** The round's last tile, which also takes the trick and ends the round. */
  const lastTile = async (): Promise<ReturnType<typeof render>> => {
    const view = render(roomTable(withTiles(27)));
    view.rerender(roomTable(withTiles(28)));
    expect(since()).toEqual(["tilePlaced"]);
    return view;
  };

  it("sounds the last tile, its trick and the round's end one after another", async () => {
    await lastTile();
    await wait(349);
    expect(since()).toEqual([]);
    await wait(1);
    expect(since()).toEqual(["trickComplete"]);
    await wait(699);
    expect(since()).toEqual([]);
    await wait(1);
    expect(since()).toEqual(["roundWin"]);
  });

  it("does not sound what still waits once the table has left the screen", async () => {
    (await lastTile()).unmount();
    await wait(5_000);
    expect(since()).toEqual([]);
  });

  it("does not sound what still waits once the page is hidden", async () => {
    await lastTile();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await wait(5_000);
    hidden.mockRestore();
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await wait(5_000);
    expect(since()).toEqual([]);
  });

  it("does not sound what still waits once the next round is dealt", async () => {
    const view = await lastTile();
    await wait(400);
    view.rerender(roomTable({ game: { currentRound: 2, totalRounds: 2 } }));
    await wait(5_000);
    expect(since()).toEqual(["trickComplete", "deal"]);
  });

  it("sounds a quick next tile as the table shows it, and not behind the trick that waits", async () => {
    const view = render(roomTable(withTiles(3)));
    view.rerender(roomTable(withTiles(4)));
    await wait(1_000);
    view.rerender(roomTable(withTiles(5)));
    // The table still holds the trick before.
    expect(since()).toEqual(["tilePlaced", "trickComplete"]);
    await wait(499);
    expect(since()).toEqual([]);
    await wait(1);
    await wait(20);
    expect(since()).toEqual(["tilePlaced"]);
  });

  /** The slam of the tile that seat 0 plays. */
  const wearing = seatsOf({ 0: { loadout: { slam: "slam.emerald-wave" } } });
  const slammed = (tiles: number): SeatFrameInput => ({ ...withTiles(tiles), seats: wearing });
  it("sounds a slammed tile as it strikes, once, however often the table is drawn meanwhile", async () => {
    const view = render(roomTable(slammed(4)));
    view.rerender(roomTable(slammed(5)));
    await wait(FLIGHT_MS - 5);
    view.rerender(roomTable({ ...slammed(5), v: 11 }));
    expect(since()).toEqual([]);
    await wait(5);
    expect(since()).toEqual(["tilePlaced"]);
    view.rerender(roomTable({ ...slammed(5), v: 12 }));
    await wait(5_000);
    expect(since()).toEqual([]);
  });

  it("sounds a plain tile played under a slam in the air behind its strike", async () => {
    const view = render(roomTable(slammed(4)));
    view.rerender(roomTable(slammed(5)));
    await wait(200);
    view.rerender(roomTable(slammed(6)));
    await wait(FLIGHT_MS - 205);
    expect([since(), document.querySelectorAll(".playedTileWithLabel").length]).toEqual([[], 2]);
    await wait(5);
    expect(since()).toEqual(["tilePlaced", "tilePlaced"]);
  });

  it("has nothing left of a slam once the table has left the screen in the middle of it", async () => {
    const view = render(roomTable(slammed(4)));
    view.rerender(roomTable(slammed(5)));
    await wait(200);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(since()).toEqual([]);
  });

  it("opens the window with the winner after the strike of the last tile, and holds nothing back for it", async () => {
    // Seat 0 plays the last tile of the match; the server closes the match 800 ms later.
    const last = withTiles(28);
    const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: 6 } }));
    const over = { ...last, seats: wearing, game: { ...last.game, currentRound: 2, completedTricks: Array.from({ length: 7 }, () => trick) } };
    const view = render(roomTable({ ...slammed(27), game: { ...withTiles(27).game, currentRound: 2 } }));
    view.rerender(roomTable(over));
    await wait(799);
    expect(since()).toEqual(["tilePlaced"]);
    view.rerender(roomTable({ ...over, game: { ...over.game, phase: "gameEnd" } }));
    expect(document.querySelector(".summaryDialog")).not.toBeNull();
    await wait(5_000);
    expect(since()).toEqual(["trickComplete", "matchWin"]);
  });

  it("opens no window with the winner while a slam that takes longer than the server waits is still in the air", async () => {
    const seats = seatsOf({ 0: { loadout: { slam: "slam.nebula" } } });
    const last = withTiles(28);
    const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: 6 } }));
    const over = { ...last, seats, game: { ...last.game, currentRound: 2, completedTricks: Array.from({ length: 7 }, () => trick) } };
    const view = render(roomTable({ ...withTiles(27), seats, game: { ...withTiles(27).game, currentRound: 2 } }));
    view.rerender(roomTable(over));
    await wait(800);
    view.rerender(roomTable({ ...over, game: { ...over.game, phase: "gameEnd" } }));
    expect([since(), document.querySelector(".summaryDialog")]).toEqual([[], null]);
    await wait(LONGEST_FLIGHT_MS - 800);
    expect([since(), document.querySelector(".summaryDialog") !== null]).toEqual([["tilePlaced"], true]);
  });

  it("is silent about what a player who joins or loads the page again finds there, and sounds the next tile", () => {
    const view = render(roomTable(withTiles(6)));
    expect(since()).toEqual([]);
    view.rerender(roomTable(withTiles(7)));
    expect(since()).toEqual(["tilePlaced"]);
  });

  it("is silent about what was missed while the link was down, and goes on after it", async () => {
    const view = render(roomTable(withTiles(6)));
    view.rerender(roomTable(withTiles(6), "reconnecting"));
    await wait(5_000);
    view.rerender(roomTable(withTiles(6)));
    view.rerender(roomTable(withTiles(8)));
    expect(since()).toEqual([]);
    // Until the trick that came in then is off the table: a tile sounds as it is seen.
    await wait(TRICK_ON_TABLE_MS);
    view.rerender(roomTable(withTiles(9)));
    expect(since()).toEqual(["tilePlaced"]);
  });

  it("does not play off what had gathered while the page slept", async () => {
    const view = render(roomTable(withTiles(4)));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    for (const tiles of [5, 6, 7]) view.rerender(roomTable(withTiles(tiles)));
    expect(since()).toEqual([]);
    await wait(CATCH_UP_MS);
    view.rerender(roomTable(withTiles(8)));
    await wait(STEP_MS);
    expect(since()).toEqual(["tilePlaced", "trickComplete"]);
  });

  it("sounds each tile of a quick run once", () => {
    const view = render(roomTable(withTiles(0)));
    for (const tiles of [1, 2, 3]) view.rerender(roomTable(withTiles(tiles)));
    expect(since()).toEqual(["tilePlaced", "tilePlaced", "tilePlaced"]);
  });
});

describe("a Weekly Cup table", () => {
  const none = { handCount: 0 };
  const undealt = seatsOf({ 0: none, 1: none, 2: none, 3: none });

  it("sounds the deal when its tiles are dealt, not while it counts down, and and then as a room does", async () => {
    let v = 10;
    let state = cupState(EMPTY_TABLES, seatFrame({ v, moment: { kind: "countdown", startsAt: 1_057_000 }, seats: undealt, hand: [] }));
    const view = render(cupScreen(state));
    expect(heard).toEqual([]);
    for (const moment of serverMatch()) {
      state = cupState(state, seatFrame({ ...moment, v: (v += 1), ...(moment.game?.phase === "gameEnd" ? { result: RESULT, moment: { kind: "over" } } : {}) }));
      view.rerender(cupScreen(state));
      await wait(STEP_MS);
    }
    expect(heard).toEqual(MATCH);
  });

  it("is silent as someone comes to watch, and when the table on the screen becomes another", () => {
    const watching = reduceTables(EMPTY_TABLES, { type: "watch", key: { cupId: KEY.cupId, stage: 0, tableNo: 7 }, requestId: "r1" });
    const view = render(cupScreen(cupState(watching, publicFrame(withTiles(6)))));
    expect(since()).toEqual([]);
    view.rerender(cupScreen(cupState(EMPTY_TABLES, seatFrame({ ...withTiles(7), key: NEXT_KEY }))));
    expect(since()).toEqual([]);
  });

  it("has the next tile's slam for who came to watch in the middle of a round, and none of those before", async () => {
    const seats = seatsOf({ 0: { loadout: { slam: "slam.emerald-wave" } } });
    const watching = reduceTables(EMPTY_TABLES, { type: "watch", key: OTHER_KEY, requestId: "r1" });
    const state = cupState(watching, publicFrame({ ...withTiles(4), seats }));
    const view = render(cupScreen(state));
    await wait(5_000);
    expect(since()).toEqual([]);
    view.rerender(cupScreen(cupState(state, publicFrame({ ...withTiles(5), seats, v: 11 }))));
    await wait(FLIGHT_MS - 5);
    expect(since()).toEqual([]);
    await wait(5);
    expect(since()).toEqual(["tilePlaced"]);
  });

  it("is silent about what was missed while the link was down", () => {
    const state = cupState(EMPTY_TABLES, seatFrame(withTiles(6)));
    const view = render(cupScreen(state));
    view.rerender(cupScreen(state, "lost"));
    view.rerender(cupScreen(state));
    view.rerender(cupScreen(cupState(state, seatFrame({ ...withTiles(8), v: 11 }))));
    expect(since()).toEqual([]);
  });
});

describe("Classic Domino against the computer", () => {
  it("sounds every deal and tile, the points of a round, and at the end the places instead", async () => {
    let match: SpMatch = startSpMatch({ level: "easy", target: 50, seed: "sounds-2" });
    let send: (action: SpAction) => void = noop;
    function Table() {
      const [shown, dispatch] = useReducer(spStep, match);
      match = shown;
      send = dispatch;
      return <ClassicTable match={shown} act={dispatch} me={{ name: "Marta", avatarUrl: null, title: null }} player={{ kind: "guest" }} t={classicTexts("en")} labels={t} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />;
    }
    render(<Table />);
    const expected = ["deal"];
    expect(since()).toEqual(expected);
    for (let step = 0; step < 500 && !(match.beat.kind === "matchEnd" && match.beat.places); step += 1) {
      const { game } = match;
      const request = botTurn(match);
      const pause = pauseOf(match);
      if (request !== null && game.phase.kind === "playing") {
        const play = legalPlays(game.phase.hands[request.seat], game.phase.line)[0]!;
        act(() => send({ type: "bot", turnId: request.turnId, play }));
      } else if (pause !== null) {
        act(() => send(pause.action));
      } else if (game.phase.kind === "playing") {
        const play = legalPlays(game.phase.hands[HUMAN], game.phase.line)[0]!;
        act(() => send({ type: "tap", tile: play.tile }));
        if (match.beat.kind === "turn" && match.beat.picked !== null) act(() => send({ type: "end", end: play.end }));
      }
      if (match.game.round > game.round) expected.push("deal");
      if (pause === null) expected.push("tilePlaced");
      if (match.beat.kind === "roundEnd") expected.push("roundWin");
      await wait(STEP_MS);
    }
    expected.push("matchWin");
    expect(["deal", ...since()]).toEqual(expected);
    // The match is one with a round before its last.
    expect(expected.filter((sound) => sound === "deal").length).toBeGreaterThan(1);
  });
});

describe("the last tile of a Classic Domino round, slammed", () => {
  const show = (match: SpMatch, slam: string | undefined) => (
    <ClassicTable match={match} act={noop} me={{ name: "Marta", avatarUrl: null, title: null, loadout: { slam } }} player={{ kind: "guest" }} t={classicTexts("en")} labels={t} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />
  );
  const before = goingOut([10, 0, 0, 0]);
  const after = spStep(before, { type: "tap", tile: tile(5, 6) });
  const told = () => [document.querySelector(".classicVerdict") !== null, document.querySelector(".classicOpen") !== null];

  it("is on the table before the round's result is, and sounds with it", async () => {
    const view = render(show(before, "slam.emerald-wave"));
    since();
    view.rerender(show(after, "slam.emerald-wave"));
    await wait(FLIGHT_MS - 5);
    expect([told(), since(), document.querySelectorAll(".classicLineTile").length]).toEqual([[false, false], [], 3]);
    await wait(5);
    await wait(20);
    expect([told(), since()]).toEqual([[true, true], ["tilePlaced"]]);
    await wait(STEP_MS);
    expect(since()).toEqual(["roundWin"]);
  });

  it("keeps nobody waiting who wears no slam", () => {
    const view = render(show(before, undefined));
    since();
    view.rerender(show(after, undefined));
    expect([told(), since()]).toEqual([[true, true], ["tilePlaced"]]);
  });
});

describe("a Classic Domino room", () => {
  const seats = [human("Anna"), bot, bot, bot] as const;
  const TILES = [{ left: 6, right: 6 }, { left: 6, right: 3 }, { left: 3, right: 2 }, { left: 2, right: 1 }] as const;
  const line = (count: number) => ({ line: { tiles: TILES.slice(0, count), first: 0 } });
  const PLAYED = [{ type: "PLAYED", seat: 0, tile: { side1: 6, side2: 3 }, end: "right", source: "player" }] as const;

  function mount() {
    vi.setSystemTime(10_000);
    const world = fakeConnection();
    render(
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <ClassicRoomsScreen account={{ identity: "u-anna", guest: false, player: { kind: "guest" }, balance: 0, refresh: noop }} labels={t} locale="en" audio={audio} onExit={noop} />
      </LiveConnectionProvider>
    );
    const socket = world.last();
    act(() => void socket.up());
    return (frame: object) => act(() => socket.emit(frame));
  }

  it("sounds the deal, each tile, the points of a round, and at the end the places instead", async () => {
    const emit = mount();
    emit(roomFrame({ state: "COUNTDOWN", seats, startsAt: 10_000 }, 0));
    await wait(CATCH_UP_MS);
    emit(roomFrame({ state: "PLAYING", seats }, 0));
    expect(since()).toEqual([]);
    emit(eventFrame([], playingTable()));
    expect(since()).toEqual(["deal"]);
    emit(eventFrame(PLAYED, playingTable({}, line(2))));
    expect(since()).toEqual(["tilePlaced"]);
    await wait(STEP_MS);
    emit(stateFrame(roundOverTable()));
    expect(since()).toEqual(["roundWin"]);
    emit(eventFrame([], playingTable({ round: 2 }, line(0))));
    expect(since()).toEqual(["deal"]);
    emit(eventFrame(PLAYED, playingTable({ round: 2 }, line(1))));
    emit(eventFrame(PLAYED, matchOverTable({ round: 2 })));
    expect(since()).toEqual(["tilePlaced", "tilePlaced"]);
    emit(roomFrame({ state: "RESULT", seats, decideBy: 60_000 }, 0));
    await wait(20_000);
    expect(since()).toEqual(["matchWin"]);
  });

  it("is silent about the match found by a page loaded again", async () => {
    const emit = mount();
    await wait(CATCH_UP_MS);
    emit(roomFrame({ state: "PLAYING", seats }, 0));
    emit(stateFrame(playingTable({ round: 2 }, line(3))));
    expect(since()).toEqual([]);
    emit(eventFrame(PLAYED, playingTable({ round: 2 }, line(4))));
    expect(since()).toEqual(["tilePlaced"]);
  });
});
