// @vitest-environment happy-dom
import type { GameState } from "@domino-poker/core";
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
import { roundSeen, seatedLoadouts, type MpGameTableView, type MpTableSeat } from "../lib/mp/gameTableView";
import { LOGO_SRC } from "../lib/site";
import { LoadoutContext } from "../lib/store/LoadoutContext";
import { spRoundSeen, tableEmblem, type RoundSeen } from "../lib/store/tableEmblem";
import type { AudioSettings } from "../lib/useAudioSettings";
import { humanToPlay } from "./classic/fixtures";
import { bot, free, human, leaverBot, playingTable, roomFrame, roundOverTable, stateFrame } from "./classic/rooms/frames";
import { seatFrame, seatsOf } from "./cup/table/messages";
import { fakeConnection } from "./live/fakeServer";

/** The emblem in the middle of a table: the one its host wears, whoever looks at the table, or else the game's own mark. */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
/** Here only which hologram stands there matters: what it is drawn with is tested by itself (teams/crestHologram.test.tsx). */
vi.mock("../components/crystal/CrestHologram", async () => {
  const { useLayoutEffect } = await import("react");
  return {
    CrestHologram: ({ crest, className, style, round, onHere }: { crest: string | null; className: string; style?: React.CSSProperties; round?: RoundSeen; onHere: () => void }) => {
      useLayoutEffect(() => onHere(), [onHere]);
      return <div className={`crestHologram ${className.replace(/\w+Logo|classicEmblem\w*/gu, "")}`} data-test={crest ?? undefined} data-round={JSON.stringify(round)} style={style} />;
    }
  };
});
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

const HOLO = "reward.emblem.crest-hologram";
const HOLO_SRC = "/assets/shop/emblem/crest-hologram.webp";
const [OWLS, WOLVES] = ["3-7-12-4-11-2-v1", "2-4-7-7-10-2-v1"];
const holoOf = (code: string): PublicLoadout => ({ medallion: HOLO, crest: { code, setting: 20 } });
/** The crests that stand in light in the middle, the one that is seen first; `null`: a hologram without one. */
const holograms = () => [...document.querySelectorAll<HTMLElement>(".crestHologram")].filter(({ style }) => style.opacity !== "0").map((one) => one.dataset.test ?? null);

/** What the hologram is told of the round. */
const told = (): RoundSeen => JSON.parse(document.querySelector<HTMLElement>(".crestHologram")!.dataset.round!) as RoundSeen;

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

  it("is a team's hologram with the crest of who wears it, the host's before all others", () => {
    expect(tableEmblem("/mark.webp", holoOf(OWLS), [holoOf(WOLVES)])).toEqual({ src: HOLO_SRC, worn: true, item: HOLO, crest: { code: OWLS, setting: 20 } });
    expect(tableEmblem("/mark.webp", { medallion: HOLO })).toEqual({ src: HOLO_SRC, worn: true, item: HOLO });
    // An emblem of the Store shows nobody's crest, whatever team its host is in.
    expect(tableEmblem("/mark.webp", { ...holoOf(OWLS), ...OWL }, [holoOf(WOLVES)])).toEqual({ src: OWL_SRC, worn: true, item: OWL.medallion });
  });

  it("is the hologram of the first of those seated who wears one, where the host wears no emblem: of them no other emblem", () => {
    for (const host of [undefined, {}, { medallion: "emblem.from-the-future" }]) {
      expect(tableEmblem("/mark.webp", host, [undefined, PHOENIX, holoOf(WOLVES), holoOf(OWLS)])).toMatchObject({ item: HOLO, crest: { code: WOLVES } });
      expect(tableEmblem("/mark.webp", host, [undefined, PHOENIX])).toEqual({ src: "/mark.webp", worn: false });
    }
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
  const room = (seats: Partial<Record<number, Partial<MpTableSeat>>>, id = "r1", more: Partial<MpGameTableView> = {}) => (
    <MpGameTable
      room={id}
      audio={audio}
      labels={labels}
      table={{ ...view, ...more, seats: view.seats.map((seat) => ({ ...seat, ...seats[seat.gameSeatIndex] })) }}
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

  it.each([["computer", false], ["phone", true]])("has the crest of the first who wears the hologram, from the room's first seat on, where the host wears no emblem: not a bot's (%s)", (_, portrait) => {
    phone.portrait = portrait;
    render(room({ 0: { isHost: true }, 1: { loadout: holoOf("1-1-1-1-1-1-v1") }, 2: { loadout: holoOf(OWLS) }, 3: { loadout: holoOf(WOLVES) } }));
    expect(holograms()).toEqual([OWLS]);
    expect(middle()).toEqual([]);
  });

  it("keeps the crest that stands there to the end of the match, whoever leaves, becomes the host or changes their team", () => {
    const { rerender } = render(room({ 2: { isHost: true, loadout: holoOf(OWLS) }, 3: { loadout: holoOf(WOLVES) } }));
    for (const seats of [{ 2: { isHost: true, loadout: holoOf(WOLVES) } }, { 2: { isAI: true }, 3: { isHost: true, loadout: holoOf(WOLVES) } }, { 2: { isAI: true }, 3: { isHost: true, loadout: OWL } }]) {
      rerender(room(seats));
      pass(A_WHILE);
      expect(holograms()).toEqual([OWLS]);
      expect(pictures()).toEqual([]);
    }
  });

  it.each([["computer", false], ["phone", true]])("tells the hologram that the start is still counted, of each trick and of the round's end (%s)", (_, portrait) => {
    phone.portrait = portrait;
    const seats = { 2: { isHost: true, loadout: holoOf(OWLS), bid: -1 }, 0: { bid: -1 }, 1: { bid: -1 }, 3: { bid: -1 } };
    const { rerender } = render(room(seats, "r1", { deadlineAt: undefined }));
    expect(told()).toEqual({ isToOpen: true, tricks: 0, isOver: false });
    rerender(room(seats, "r1", { deadlineAt: 40_000, completedTrickCount: 3 }));
    expect(told()).toEqual({ isToOpen: false, tricks: 3, isOver: false });
    rerender(room(seats, "r1", { completedTrickCount: 7, phase: "roundEnd" }));
    expect(told()).toMatchObject({ tricks: 7, isOver: true });
  });

  it("counts those seated from the room's first seat on, whoever looks at the table, and no bots", () => {
    const seats = view.seats.map((seat) => ({ ...seat, loadout: { title: `title.${seat.gameSeatIndex}` } }));
    const inOrder = [{ title: "title.0" }, { title: "title.2" }, { title: "title.3" }];
    expect(seatedLoadouts({ seats })).toEqual(inOrder);
    expect(seatedLoadouts({ seats: [...seats.slice(2), ...seats.slice(0, 2)] })).toEqual(inOrder);
  });

  it("is over for the hologram once the last trick is off the table, and another round has not to open", () => {
    const seen = (more: Partial<MpGameTableView>, hasTrick = false) => roundSeen({ ...view, deadlineAt: undefined, seats: view.seats.map((seat) => ({ ...seat, bid: -1 })), ...more }, hasTrick);
    expect([seen({ phase: "roundEnd" }, true).isOver, seen({ phase: "roundEnd" }).isOver, seen({ phase: "gameEnd" }).isOver, seen({}).isOver]).toEqual([false, true, true, false]);
    expect([seen({}), seen({ currentRound: 2 }), seen({ completedTrickCount: 1 }), seen({ deadlineAt: 1 })].map(({ isToOpen }) => isToOpen)).toEqual([true, false, false, false]);
  });

  it("shows the crest of the next match in the next room", () => {
    const { rerender } = render(room({ 2: { isHost: true, loadout: holoOf(OWLS) } }, "r1"));
    rerender(room({ 2: { isHost: true, loadout: holoOf(WOLVES) } }, "r2"));
    pass(A_WHILE);
    expect(holograms()).toEqual([WOLVES]);
  });

  it("fades from an emblem to a hologram that takes its place, once that is here", () => {
    const { rerender } = render(room({ 2: { isHost: true, loadout: OWL }, 3: { loadout: holoOf(WOLVES) } }));
    rerender(room({ 2: { isAI: true }, 3: { isHost: true, loadout: holoOf(WOLVES) } }));
    expect([middle(), holograms()]).toEqual([[], [WOLVES]]);
    pass(A_WHILE);
    expect([pictures(), holograms()]).toEqual([[], [WOLVES]]);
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

  it("tells the hologram that the match is still to begin, and when its round is over", () => {
    const emit = mount();
    const seats = [ANNA, human("Ben", { loadout: holoOf(OWLS) }), bot, bot] as const;
    emit(roomFrame({ ownerSeat: 1, seats }, 0));
    expect(told()).toEqual({ isToOpen: true, isOver: false });
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: 1, seats }, 0));
    emit(stateFrame(playingTable(), 0));
    expect(told()).toEqual({ isOver: false });
    emit(stateFrame(roundOverTable(), 0));
    pass(A_WHILE);
    expect(told()).toEqual({ isOver: true });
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

  it("keeps the crest that stands there in its match when its owner leaves, and before one shows that of who wears it now", () => {
    const emit = mount();
    const [ben, bella] = [human("Ben", { loadout: holoOf(OWLS) }), human("Bella", { loadout: holoOf(WOLVES) })];
    emit(roomFrame({ ownerSeat: 1, seats: [ANNA, ben, bella, free] }, 0));
    expect(holograms()).toEqual([OWLS]);
    emit(roomFrame({ ownerSeat: 2, seats: [ANNA, ben, bella, free] }, 0));
    pass(A_WHILE);
    expect(holograms()).toEqual([WOLVES]);
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: 1, seats: [human("Anna"), ben, bella, bot] }, 0));
    emit(stateFrame(playingTable(), 0));
    emit(roomFrame({ state: "PLAYING", pot: 0, ownerSeat: null, seats: [human("Anna"), leaverBot, bella, bot] }, 0));
    pass(A_WHILE);
    expect(holograms()).toEqual([OWLS]);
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

  it.each([["computer", false], ["phone", true]])("has the player's own crest in light, and keeps it when they change their team meanwhile (%s)", (_, portrait) => {
    phone.portrait = portrait;
    for (const table of [(look: PublicLoadout) => <LoadoutContext.Provider value={look}>{poker}</LoadoutContext.Provider>, classic]) {
      const { rerender } = render(table(holoOf(OWLS)));
      expect(told().isOver).toBe(false);
      rerender(table(holoOf(WOLVES)));
      pass(A_WHILE);
      expect([holograms(), pictures()]).toEqual([[OWLS], []]);
      cleanup();
    }
  });

  it("counts the tricks for the hologram, and knows when a round is over", () => {
    const seen = (phase: GameState["phase"], tricks = 0) => spRoundSeen({ phase, completedTricks: Array.from({ length: tricks }, () => []) as never });
    expect([seen("bidding"), seen("playing", 3), seen("roundEnd", 7), seen("gameEnd", 7)]).toEqual([{ tricks: 0, isOver: false }, { tricks: 3, isOver: false }, { tricks: 7, isOver: true }, { tricks: 7, isOver: true }]);
  });

  it("and in Classic Domino", () => {
    render(classic(OWL));
    expect(middle()).toEqual([`${OWL_SRC}*`]);
    cleanup();
    render(classic());
    expect(middle()).toEqual([CLASSIC_EMBLEM_SRC]);
  });
});
