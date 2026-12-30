// @vitest-environment happy-dom
import type { GameState } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { mulberry32 } from "@domino-poker/engine";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { ClassicTable } from "../../components/classic/ClassicTable";
import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { DominoPokerGame } from "../../components/DominoPokerGame";
import { MpGameTable } from "../../components/mp/MpGameTable";
import { soundEffects } from "../../lib/audio/soundEffects";
import { CATCH_UP_MS } from "../../lib/audio/useTableSounds";
import { safetyMove } from "../../lib/bot/liveness";
import { startSpMatch, spStep, type SpMatch } from "../../lib/classic/spMatch";
import { classicTexts } from "../../lib/classic/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables } from "../../lib/cup/table/tableState";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { slamFx } from "../../lib/slam/effects";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import type { VictoryFx } from "../../lib/victory/effects/victoryFx";
import { goingOut, tile } from "../classic/fixtures";
import { bot, eventFrame, human, matchOverTable, playingTable, roomFrame } from "../classic/rooms/frames";
import { KEY, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";
import { fakeConnection } from "../live/fakeServer";
import { stubPen, wantMotion } from "../slam/table";

/** That each of the five tables tells its sounds what its players wear, what lies in its middle and who has won. */

const HOLOGRAM = "reward.emblem.crest-hologram";
/** What there is of the bonuses before the game draws them, drawn. */
vi.mock("../../lib/store/shopArt", async (original) => {
  const real = await original<typeof import("../../lib/store/shopArt")>();
  return { ...real, stillOf: () => undefined, artPath: (id: string) => (id === "reward.emblem.crest-hologram" ? "/hologram.webp" : real.artPath(id)) };
});
/** Whoever wins is shown with sounds of their own. */
vi.mock("../../lib/victory/effects", async (original) => {
  const { victoryFx } = await original<typeof import("../../lib/victory/effects")>();
  const loud: VictoryFx = { ...victoryFx(undefined), sounds: [{ name: "crystalVictory", at: 0 }] };
  return { victoryFx: () => loud };
});
vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const t = getAppStrings("en");
const noop = (): void => undefined;
let heard: string[] = [];
let loaded: string[] = [];
const audio = { play: (name: string) => void (name.endsWith("Click") || heard.push(name)) } as unknown as AudioSettings;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  [heard, loaded] = [[], []];
  localStorage.clear();
  vi.useFakeTimers();
  wantMotion(true);
  stubPen();
  vi.spyOn(soundEffects, "openTable").mockReturnValue(noop);
  vi.spyOn(soundEffects, "loadSound").mockImplementation((name) => void loaded.push(name));
  vi.spyOn(soundEffects, "play").mockImplementation((name) => void heard.push(name));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WORN: PublicLoadout = { back: "reward.back.frozen-crest", medallion: HOLOGRAM };
const PLAIN: PublicLoadout = { back: "back.crimson-deco", slam: "slam.frost" };

const poker = (look: PublicLoadout) => (
  <LoadoutContext.Provider value={look}>
    <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={t} numberOfRounds={1} onExitToLobby={noop} />
  </LoadoutContext.Provider>
);
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
/** The player in seat 0 is the host. */
const hosted = (table: MpGameTableView): MpGameTableView => ({ ...table, seats: table.seats.map((seat) => ({ ...seat, isHost: seat.gameSeatIndex === 0 })) });
const room = (input: SeatFrameInput) => (
  <MpGameTable
    audio={audio}
    labels={t}
    table={hosted(cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }))}
    view={{ ...initialClientView, connection: "connected" }}
    hint={hint}
    ownsBot={false}
    onSubmitBid={noop}
    onSubmitMove={noop}
    onExitToLobby={noop}
    onLeaveFinishedGame={noop}
  />
);
const cupTable = (input: SeatFrameInput) => {
  const state = reduceTables(EMPTY_TABLES, { type: "frame", message: seatFrame(input), now: 5_000 });
  const api: CupTableApi = { state, link: "open", screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, 5_000), canGo: false, notice: null, reactions: null, open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop };
  return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={t} viewerId={null} />;
};
const classic = (match: SpMatch, loadout: PublicLoadout) => (
  <ClassicTable match={match} act={noop} me={{ name: "Marta", avatarUrl: null, title: null, loadout }} player={{ kind: "guest" }} t={classicTexts("en")} labels={t} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />
);

/** A room of Classic Domino from its countdown on; gives what sends it a message. */
async function classicRoom(loadout: PublicLoadout) {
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
  const seats = [human("Anna", { loadout }), human("Ben"), bot, bot] as const;
  emit(roomFrame({ state: "COUNTDOWN", seats, startsAt: 10_000 }, 0));
  await wait(CATCH_UP_MS);
  emit(roomFrame({ state: "PLAYING", seats }, 0));
  emit(eventFrame([], playingTable()));
  return { emit, seats };
}

describe("the bonuses worn at a table are loaded with it and heard over its deal", () => {
  const begin: readonly [string, (look: PublicLoadout) => unknown][] = [
    ["against the computer", (look) => render(poker(look))],
    ["in Classic Domino against the computer", (look) => render(classic(startSpMatch({ seed: "a", level: "easy", target: 50 }), look))],
    ["in a room of Classic Domino", classicRoom]
  ];

  it.each(begin)("%s", async (_, open) => {
    await open(WORN);
    expect(loaded).toEqual(["frozenCrest", "crestHologram"]);
    expect(heard).toEqual(["deal", "frozenCrest", "crestHologram"]);
  });

  it.each(begin)("%s nothing is loaded or heard where nobody wears one", async (_, open) => {
    await open(PLAIN);
    expect([loaded, heard]).toEqual([[], ["deal"]]);
  });

  it.each(begin)("%s the pictures of a slam that is worn come with it, but not where slams are not seen", async (_, open) => {
    const asked = vi.spyOn(slamFx("reward.slam.crystal")!, "load").mockResolvedValue();
    await open({ slam: "reward.slam.crystal" });
    expect(asked).toHaveBeenCalled();
    for (const isSeen of [() => tableEffects.set(false), () => (tableEffects.set(true), wantMotion(false))]) {
      cleanup();
      asked.mockClear();
      isSeen();
      await open({ slam: "reward.slam.crystal" });
      expect(asked).not.toHaveBeenCalled();
    }
  });

  it("in a room of Domino Poker, and at a cup's table, whose emblem is its own", () => {
    const seats = seatsOf({ 0: { loadout: WORN } });
    render(cupTable({ seats }));
    expect([loaded, heard]).toEqual([["frozenCrest", "crestHologram"], ["deal", "frozenCrest"]]);
    cleanup();
    [heard, loaded] = [[], []];
    // Its middle lies under the window that counts to the start: the hologram is switched on as that is gone.
    const { rerender } = render(room({ seats }));
    expect([loaded, heard]).toEqual([["frozenCrest", "crestHologram"], ["deal", "frozenCrest"]]);
    rerender(room({ seats, game: { turnId: "t1", deadlineAt: 1_024_000 } }));
    expect(heard).toEqual(["deal", "frozenCrest", "crestHologram"]);
    cleanup();
    [heard, loaded] = [[], []];
    render(room({ seats: seatsOf({ 0: { loadout: PLAIN } }) }));
    expect([loaded, heard]).toEqual([[], ["deal"]]);
  });
});

describe("a winner whose victory has a sound of its own is told of to the table's sounds", () => {
  const wins = () => heard.filter((sound) => sound === "matchWin" || sound === "crystalVictory");

  it("against the computer", async () => {
    vi.spyOn(Math, "random").mockImplementation(mulberry32(20261218));
    render(poker({}));
    const press = (selector: string): boolean => {
      const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find((one) => !one.disabled && one.closest("[inert]") === null);
      if (button !== undefined) act(() => button.click());
      return button !== undefined;
    };
    for (let ms = 0; ms < 200_000 && document.querySelector(".winnerBanner") === null; ms += 250) {
      void (press(".bidDialog .bidButton") || press(".numberDialog .numberChoices button") || press(".humanTileButton") || press(".summaryDialog .primaryButton"));
      await wait(250);
    }
    expect(wins()).toEqual(["crystalVictory"]);
  });

  it("in Classic Domino against the computer", async () => {
    const before = goingOut([95, 0, 0, 0]);
    const last = spStep(before, { type: "tap", tile: tile(5, 6) });
    const view = render(classic(before, {}));
    view.rerender(classic(last, {}));
    await wait(5_000);
    view.rerender(classic(spStep(last, { type: "next" }), {}));
    await wait(5_000);
    expect(wins()).toEqual(["crystalVictory"]);
  });

  it("in a room of Classic Domino", async () => {
    const { emit, seats } = await classicRoom({});
    await wait(CATCH_UP_MS);
    emit(eventFrame([{ type: "PLAYED", seat: 0, tile: { side1: 6, side2: 3 }, end: "right", source: "player" }], matchOverTable({ round: 1 }), 0));
    emit(roomFrame({ state: "RESULT", seats, decideBy: 40_000 }, 0));
    await wait(10_000);
    expect(wins()).toEqual(["crystalVictory"]);
  });
});
