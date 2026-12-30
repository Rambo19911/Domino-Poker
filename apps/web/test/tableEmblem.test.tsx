// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicTable } from "../components/classic/ClassicTable";
import { ClassicRoomsScreen } from "../components/classic/rooms/ClassicRoomsScreen";
import { DominoPokerGame } from "../components/DominoPokerGame";
import { MpGameTable } from "../components/mp/MpGameTable";
import { CLASSIC_EMBLEM_SRC } from "../lib/classic/brand";
import { classicTexts } from "../lib/classic/texts";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import { LiveConnectionProvider } from "../lib/live/LiveConnection";
import { initialClientView } from "../lib/mp/clientView";
import type { MpTableSeat } from "../lib/mp/gameTableView";
import { LOGO_SRC } from "../lib/site";
import { LoadoutContext } from "../lib/store/LoadoutContext";
import { tableEmblem } from "../lib/store/tableEmblem";
import type { AudioSettings } from "../lib/useAudioSettings";
import { humanToPlay } from "./classic/fixtures";
import { bot, free, human, leaverBot, playingTable, roomFrame, stateFrame } from "./classic/rooms/frames";
import { seatFrame, seatsOf } from "./cup/table/messages";
import { fakeConnection } from "./live/fakeServer";

/** The emblem in the middle of a table: the one its host wears, whoever looks at the table, or else the game's own mark. */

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
const noop = (): void => undefined;
const OWL: PublicLoadout = { medallion: "emblem.owl" };
const OWL_SRC = "/assets/shop/emblem/owl.webp";
const PHOENIX: PublicLoadout = { medallion: "emblem.phoenix" };

const pictures = () => [...document.querySelectorAll<HTMLImageElement>(".tableLogo, .mpmTableLogo, .classicEmblem")];
/** What is seen in the middle, but for a picture still waiting to be seen or already gone: `*` for an emblem somebody wears. */
const middle = () => pictures().filter((picture) => picture.style.opacity !== "0").map((picture) => `${picture.getAttribute("src")}${picture.hasAttribute("data-worn") ? "*" : ""}`);
const load = (src: string) => act(() => void fireEvent.load(pictures().find((picture) => picture.getAttribute("src") === src)!));
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** Longer than two emblems take to change places. */
const A_WHILE = 2_000;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: 10_000 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  phone.portrait = false;
});

describe("tableEmblem", () => {
  it("is the emblem the host wears, a cup's reward too", () => {
    expect(tableEmblem("/mark.webp", OWL)).toEqual({ src: OWL_SRC, worn: true, item: OWL.medallion });
    expect(tableEmblem("/mark.webp", { medallion: "reward.emblem.club-patron" })).toEqual({ src: "/assets/shop/emblem/club-patron.webp", worn: true, item: "reward.emblem.club-patron" });
  });

  it.each<[string, PublicLoadout | undefined]>([
    ["without a host, or with a guest for one", undefined],
    ["with a host who wears none", { frame: "frame.gold-casino" }],
    ["with one this version has no picture of", { medallion: "emblem.from-the-future" }]
  ])("is the game's own mark %s", (_, host) => {
    expect(tableEmblem("/mark.webp", host)).toEqual({ src: "/mark.webp", worn: false });
  });
});

describe("a room of Domino Poker", () => {
  const view = cupTableView(seatFrame({ seats: seatsOf(), game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: 2 } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
  /** Seat 0 is the viewer, seat 1 a bot; the other two are people. */
  const room = (seats: Partial<Record<number, Partial<MpTableSeat>>>) => (
    <MpGameTable
      audio={audio}
      labels={labels}
      table={{ ...view, seats: view.seats.map((seat) => ({ ...seat, ...seats[seat.gameSeatIndex] })) }}
      view={{ ...initialClientView, connection: "connected" }}
      hint={{} as never}
      ownsBot={false}
      onSubmitBid={noop}
      onSubmitMove={noop}
      onExitToLobby={noop}
      onLeaveFinishedGame={noop}
    />
  );

  it.each([["computer", false], ["phone", true]])("has its host's emblem, and nobody else's (%s)", (_, portrait) => {
    phone.portrait = portrait;
    render(room({ 0: { loadout: PHOENIX }, 2: { isHost: true, loadout: OWL } }));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
  });

  it("has the game's own mark with a guest for a host, and with a bot in the host's seat", () => {
    render(room({ 0: { loadout: PHOENIX }, 2: { isHost: true } }));
    expect(middle()).toEqual([LOGO_SRC]);
    cleanup();
    render(room({ 2: { isHost: true, isAI: true, loadout: OWL } }));
    expect(middle()).toEqual([LOGO_SRC]);
  });

  it("goes over to the game's own mark when the host leaves in the middle of the game: once that is loaded, and never with nothing there", () => {
    const { rerender } = render(room({ 2: { isHost: true, loadout: OWL } }));
    rerender(room({ 0: { isHost: true }, 2: { isAI: true } }));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    pass(A_WHILE);
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    load(LOGO_SRC);
    expect(middle()).toEqual([LOGO_SRC]);
    expect(pictures()).toHaveLength(2);
    pass(A_WHILE);
    expect(pictures()).toHaveLength(1);
    expect(middle()).toEqual([LOGO_SRC]);
  });

  it("keeps the emblem when the host puts it on again before it is gone", () => {
    const { rerender } = render(room({ 2: { isHost: true, loadout: OWL } }));
    rerender(room({ 2: { isHost: true } }));
    load(LOGO_SRC);
    rerender(room({ 2: { isHost: true, loadout: OWL } }));
    pass(A_WHILE);
    expect(pictures()).toHaveLength(1);
    expect(middle()).toEqual([`${OWL_SRC}*`]);
  });
});

describe("a room of Classic Domino", () => {
  function mount() {
    const world = fakeConnection();
    render(
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <ClassicRoomsScreen account={{ identity: "u-anna", guest: false, player: { kind: "guest" }, balance: 500, refresh: noop }} labels={labels} locale="en" audio={audio} onExit={noop} onSeated={noop} />
      </LiveConnectionProvider>
    );
    const socket = world.last();
    act(() => void socket.up());
    return (frame: object) => act(() => void socket.emit(frame));
  }
  const BEN = human("Ben", { loadout: OWL });
  const ANNA = human("Anna", { loadout: PHOENIX });

  it("has its owner's emblem, before the match and in it, whoever looks", () => {
    const emit = mount();
    emit(roomFrame({ ownerSeat: 1, seats: [ANNA, BEN, free, free] }, 0));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: 1, seats: [ANNA, BEN, bot, bot] }, 0));
    emit(stateFrame(playingTable(), 0));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
  });

  it("goes over to the game's own mark when the owner leaves in the middle of the match", () => {
    const emit = mount();
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: 1, seats: [ANNA, BEN, bot, bot] }, 0));
    emit(stateFrame(playingTable(), 0));
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: null, seats: [ANNA, leaverBot, bot, bot] }, 0));
    load(CLASSIC_EMBLEM_SRC);
    pass(A_WHILE);
    expect(pictures()).toHaveLength(1);
    expect(middle()).toEqual([CLASSIC_EMBLEM_SRC]);
  });

  it("has the game's own mark with a guest for an owner", () => {
    const emit = mount();
    emit(roomFrame({ ownerSeat: 1, seats: [ANNA, human("Guest"), free, free] }, 0));
    expect(middle()).toEqual([CLASSIC_EMBLEM_SRC]);
  });
});

describe("a game against bots", () => {
  const poker = <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: "/me.svg", displayName: "Tester", title: "King" }} labels={labels} numberOfRounds={2} onGameEnd={noop} onExitToLobby={noop} />;
  const classic = (loadout?: PublicLoadout) => <ClassicTable match={humanToPlay()} act={noop} me={{ name: "Marta", avatarUrl: null, title: null, loadout }} player={{ kind: "guest" }} t={classicTexts("en")} labels={labels} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />;

  it.each([["computer", false], ["phone", true]])("has the player's own emblem, or the game's mark, in Domino Poker (%s)", (_, portrait) => {
    phone.portrait = portrait;
    render(<LoadoutContext.Provider value={OWL}>{poker}</LoadoutContext.Provider>);
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    cleanup();
    render(poker);
    expect(middle()).toEqual([LOGO_SRC]);
  });

  it("and in Classic Domino", () => {
    render(classic(OWL));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    cleanup();
    render(classic());
    expect(middle()).toEqual([CLASSIC_EMBLEM_SRC]);
  });
});
