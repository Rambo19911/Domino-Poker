// @vitest-environment happy-dom
import type { DominoTile, GameState, Player } from "@domino-poker/core";
import { STORE_CATALOG, type PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicHand } from "../../components/classic/ClassicMySeat";
import { ClassicBack, OtherSeat } from "../../components/classic/ClassicSeats";
import { DominoPokerGame } from "../../components/DominoPokerGame";
import { HiddenTile } from "../../components/DominoTileView";
import { OpenTile } from "../../components/mp/LightningTiles";
import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { OtherHand } from "../../components/mp/OtherHand";
import { PlayerSeat } from "../../components/PlayerSeat";
import { PyramidLayer } from "../../components/pyramid/PyramidLayer";
import { ItemPreview } from "../../components/shop/ItemPreview";
import { DESKTOP, phonePlaces } from "../../lib/classic/tableLayout";
import { flightFrames } from "../../lib/crystal/flight";
import { cupTableView } from "../../lib/cup/table/tableView";
import { getAppStrings } from "../../lib/i18n";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import type { PyramidToday } from "../../lib/pyramid/usePyramidDay";
import { tellDeal } from "../../lib/slam/dealt";
import { NO_LIGHTNING } from "../../lib/slam/strike";
import { TileDown } from "../../lib/slam/useLanding";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame, seatsOf } from "../cup/table/messages";
import { wantMotion } from "../slam/table";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));

const labels = getAppStrings("en");
const FROZEN = "reward.back.frozen-crest";
const OWLS = "3-7-12-4-11-2-v1";
const LOOK: PublicLoadout = { back: FROZEN, crest: { code: OWLS, setting: 20 } };
const CRIMSON: PublicLoadout = { back: "back.crimson-deco", crest: { code: OWLS, setting: 20 } };
const SHEET = "/assets/shop/back/frozen-crest.webp";
const WHOLE = [0, 1, 2, 3, 4, 5, 6];

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
const pieceOf = (tile: HTMLElement): number => Number(tile.dataset.piece);
/** The pieces of the stone on a hand's tiles, from the hand's first tile on the page to its last. */
const pieces = (root: ParentNode = document) => all(".frozenTile", root).map(pieceOf);
const html = (view: ReactElement): string => {
  const { container, unmount } = render(view);
  const drawn = container.innerHTML;
  unmount();
  return drawn;
};

/** What was set in motion, and has not been called off. */
interface Moved {
  readonly element: Element;
  readonly lasts: number;
  readonly endless: boolean;
  readonly frames: readonly Record<string, unknown>[];
  /** It has come to its end. */
  readonly end: () => void;
}
let moving: Moved[];
function letMove(): void {
  moving = [];
  Element.prototype.animate = function animate(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    let end = (): void => undefined;
    const finished = new Promise<void>((resolve) => void (end = resolve));
    const one: Moved = { element: this, end, lasts: Number(options.delay ?? 0) + Number(options.duration), endless: options.iterations === Infinity, frames: frames as Record<string, unknown>[] };
    moving.push(one);
    const stop = (): void => void (moving = moving.filter((each) => each !== one));
    return { cancel: stop, finish: stop, finished } as unknown as Animation;
  } as typeof Element.prototype.animate;
  Element.prototype.getAnimations = function getAnimations(this: Element) {
    return moving.filter(({ element }) => this.contains(element)).map((one) => ({ cancel: () => void (moving = moving.filter((each) => each !== one)), finish: () => undefined, effect: null })) as unknown as Animation[];
  };
}

beforeEach(() => {
  moving = [];
  wantMotion(true);
});
afterEach(() => {
  cleanup();
  phone.portrait = false;
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a tile face down whose player wears Frozen Crest", () => {
  it("shows the stone and the crest of their team in it, and nothing of the standard back", () => {
    render(<HiddenTile orientation="vertical" back={FROZEN} crest={OWLS} />);
    const [tile] = all(".hiddenTile");
    expect(tile!.querySelector<HTMLElement>(".frozenStone")!.style.backgroundImage).toContain(SHEET);
    expect(tile!.querySelector<HTMLElement>(".frozenCrest")!.style.backgroundImage).toMatch(new RegExp(`/teams/crest/${OWLS}\\?s=256`, "u"));
    expect(all(".hiddenTileSide, .hiddenDivider, img")).toEqual([]);
  });

  it("is the stone alone where there is no crest, and asks for no picture of one", () => {
    const drawn = html(<HiddenTile orientation="vertical" back={FROZEN} />);
    expect(drawn).toContain(SHEET);
    expect(drawn).not.toMatch(/crest\/|frozenCrest/u);
  });

  it("shows the middle piece of the stone when it is drawn alone", () => {
    render(<HiddenTile orientation="vertical" back={FROZEN} />);
    render(<OpenTile labels={labels} name="Janis" tile={{ side1: 1, side2: 1 }} look={LOOK} style={{}} />);
    render(<ClassicBack back={FROZEN} place={{ x: 0, y: 0, w: 80, h: 144 }} phone={false} />);
    expect([pieces(), all(".frozenCrest").length]).toEqual([[3, 3, 3], 1]);
  });
});

describe("a tile face down of anybody else", () => {
  const STANDARD = '<span class="hiddenTile hiddenVertical"><span class="hiddenTileSide"></span><span class="hiddenDivider"></span><span class="hiddenTileSide"></span></span>';

  it("is drawn as it always was, whatever team they are in", () => {
    expect(html(<HiddenTile orientation="vertical" />)).toBe(STANDARD);
    expect(html(<HiddenTile orientation="vertical" crest={OWLS} />)).toBe(STANDARD);
    for (const { id } of STORE_CATALOG.filter(({ kind }) => kind === "tile_back")) {
      expect(html(<HiddenTile orientation="vertical" back={id} crest={OWLS} />), id).toMatch(/^<span class="hiddenTile hiddenVertical hiddenWithBack" style="--back-color: #[0-9a-f]{6};"><img alt="" decoding="sync" draggable="false" src="\/assets\/shop\/back\/[a-z-]+\.svg"><\/span>$/u);
    }
  });

  it("lies in a hand that has nothing more in it, and in which nothing moves", () => {
    letMove();
    for (const look of [undefined, {}, CRIMSON]) {
      const { container } = render(<OtherHand labels={labels} name="Janis" seat={1} count={7} open={[]} look={look} isTurn />);
      act(tellDeal);
      expect(container.children).toHaveLength(7);
      expect(container.querySelectorAll('[class*="frozen"]')).toHaveLength(0);
    }
    expect(moving).toEqual([]);
    expect(document.body.innerHTML).not.toContain(SHEET);
  });
});

describe("a hand", () => {
  const hand = (seat: VisualSeat, count: number, more: { readonly open?: readonly DominoTile[]; readonly look?: PublicLoadout; readonly isTurn?: boolean } = {}) => (
    <OtherHand labels={labels} name="Janis" seat={seat} count={count} open={more.open ?? []} look={more.look ?? LOOK} isTurn={more.isTurn ?? false} />
  );
  /** Along the hand as its player sees it, from their left. */
  const fromLeft = (seat: VisualSeat) =>
    all(".frozenTile")
      .map((tile) => ({ piece: pieceOf(tile), at: { 0: parseFloat(tile.style.left), 1: parseFloat(tile.style.top), 2: parseFloat(tile.style.left), 3: -parseFloat(tile.style.top) }[seat] }))
      .sort((a, b) => a.at - b.at)
      .map(({ piece }) => piece);

  it.each([1, 2, 3] as const)("of seven at seat %i is one stone: beside each tile lies the piece that was beside it", (seat) => {
    render(hand(seat, 7));
    expect(fromLeft(seat)).toEqual(WHOLE);
  });

  it("of fewer is a part of the stone that hangs together", () => {
    render(hand(1, 2));
    expect(fromLeft(1)).toEqual([2, 3]);
  });

  it.each([1, 2, 3] as const)("at seat %i lies where the tiles of everybody lie", (seat) => {
    const placesOf = (look: PublicLoadout | undefined, open: readonly DominoTile[] = []) => {
      render(hand(seat, 5, { look: look ?? {}, open }));
      const at = all(".hiddenTile").filter((tile) => tile.closest(".revealedTile") === null).map(({ style, className }) => `${style.left} ${style.top} ${/hidden(?:Vert|Horiz)\w+/u.exec(className)![0]}`).sort();
      cleanup();
      return at;
    };
    expect(placesOf(LOOK)).toEqual(placesOf({}));
    const open = [{ side1: 1, side2: 1 }, { side1: 5, side2: 2 }] as const;
    expect(placesOf(LOOK, open)).toEqual(placesOf({}, open));
    expect(placesOf(LOOK, open)).toHaveLength(3);
  });

  it("gives away a tile from any place, by a roll of the dice, and the others stay the tiles they were", () => {
    const dice = vi.spyOn(Math, "random");
    for (const [roll, gone] of [[0, 0], [0.5, 3], [0.999, 6]] as const) {
      dice.mockReturnValue(roll);
      const { rerender } = render(hand(1, 7));
      const before = new Map(all(".frozenTile").map((tile) => [pieceOf(tile), tile]));
      rerender(hand(1, 6));
      expect(fromLeft(1)).toEqual(WHOLE.filter((piece) => piece !== gone));
      expect(all(".frozenTile").every((tile) => before.get(pieceOf(tile)) === tile)).toBe(true);
      expect(before.get(gone)!.isConnected).toBe(false);
      // Thrown once: whatever else is news at the table later, no other tile goes for it.
      dice.mockReturnValue(roll === 0.5 ? 0 : 0.5);
      rerender(hand(1, 6, { isTurn: true }));
      expect(fromLeft(1)).toEqual(WHOLE.filter((piece) => piece !== gone));
      cleanup();
    }
  });

  it("is a whole stone again with the next deal", () => {
    const { rerender } = render(hand(2, 7));
    for (const count of [6, 4, 0, 7]) rerender(hand(2, count));
    expect(fromLeft(2)).toEqual(WHOLE);
  });

  it("knows of its player's tiles only how many there are", () => {
    const HANDS: readonly (readonly DominoTile[])[] = [[{ side1: 0, side2: 0 }, { side1: 1, side2: 1 }, { side1: 6, side2: 6 }], [{ side1: 5, side2: 2 }, { side1: 4, side2: 3 }, { side1: 5, side2: 4 }]];
    const drawn = HANDS.map((tiles) =>
      html(<PlayerSeat gameState={{ currentPlayerIndex: 0, dealerIndex: 0 } as GameState} isWinnerGlow={false} labels={labels} loadout={LOOK} lightning={NO_LIGHTNING} player={{ name: "AI 1", hand: tiles, bid: 2, tricksWon: 0 } as unknown as Player} seatIndex={1} />)
    );
    expect(drawn[0]).toContain(SHEET);
    expect(drawn[1]).toBe(drawn[0]);
  });

  it("draws no crest while Teams is switched off, and the stone all the same", () => {
    const off: Switches = { isSettled: true, isOn: (key) => key !== "teams" };
    render(<SwitchesContext.Provider value={{ get: () => off, subscribe: () => () => undefined }}>{hand(1, 7)}</SwitchesContext.Provider>);
    expect([pieces(), all(".frozenCrest").length]).toEqual([WHOLE, 0]);
    cleanup();
    render(<SwitchesContext.Provider value={{ get: () => ALL_ON, subscribe: () => () => undefined }}>{hand(1, 7)}</SwitchesContext.Provider>);
    expect(all(".frozenTile .frozenCrest")).toHaveLength(7);
  });

  it("has one light that goes over all of it without end, and none once it has left the page", () => {
    letMove();
    const { unmount } = render(hand(1, 7));
    expect(new Set(moving.map(({ endless, lasts }) => `${endless} ${lasts}`))).toEqual(new Set(["true 6000"]));
    expect(moving).toHaveLength(2);
    unmount();
    expect(moving).toEqual([]);
  });

  it("lights up behind the crests as its player gets the turn, and glows while they have it", async () => {
    letMove();
    const glow = () => moving.filter(({ element }) => element.matches(".frozenTile .frozenCore"));
    const glowing = () => glow().length;
    const { rerender } = render(hand(3, 5));
    expect(glowing()).toBe(0);
    rerender(hand(3, 5, { isTurn: true }));
    // The other motion only follows it: two of one stone at a time would have the page work in every frame.
    expect(glow().map(({ endless }) => endless)).toEqual(Array(5).fill(false));
    await act(async () => glow().forEach(({ end }) => end()));
    expect(glow().filter(({ endless }) => endless)).toHaveLength(5);
    rerender(hand(3, 5));
    expect(glowing()).toBe(0);
  });

  it("closes over the place of a tile that is gone: only what lies elsewhere now moves there", () => {
    letMove();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { rerender } = render(hand(1, 7));
    rerender(hand(1, 6));
    const slid = moving.filter(({ element }) => element.matches(".frozenTile"));
    // Piece 3 is gone, and those farther from the avatar come up: a tile is 88 pixels from the next.
    expect(slid.map(({ element, frames }) => [pieceOf(element as HTMLElement), frames[0]!.transform])).toEqual([[4, "translate(0px, 88px)"], [5, "translate(0px, 88px)"], [6, "translate(0px, 88px)"]]);
    expect(all(".frozenGap")).toHaveLength(1);
  });

  it("gets rime on it with a deal, tile after tile", () => {
    letMove();
    render(hand(1, 7));
    expect(all(".frozenRime")).toHaveLength(0);
    act(tellDeal);
    expect(all(".frozenRime")).toHaveLength(7);
    const grown = moving.filter(({ element }) => element.closest(".frozenRime") !== null && !element.matches(".frozenRime")).map(({ lasts }) => lasts);
    // As it is heard: on the seventh tile 360 ms after the first.
    expect([Math.min(...grown), Math.max(...grown)]).toEqual([300, 660]);
  });

  it("only lies there for who wants less motion", () => {
    letMove();
    wantMotion(false);
    const { rerender } = render(hand(1, 7, { isTurn: true }));
    act(tellDeal);
    rerender(hand(1, 6));
    expect([moving, all(".frozenRime, .frozenGap, .frozenLight")]).toEqual([[], []]);
    expect(pieces()).toHaveLength(6);
  });
});

describe("a tile that is played out of it", () => {
  /** A table with the hand of the player on the left, and `trick` tiles in the middle; `isDown`: the newest of them has hit the table. */
  const table = (count: number, trick: number, { isDown = true, look = LOOK }: { readonly isDown?: boolean; readonly look?: PublicLoadout } = {}) => (
    <TileDown value={isDown}>
      <div className="fixedStage">
        <OtherHand labels={labels} name="Janis" seat={1} count={count} open={[]} look={look} isTurn={false} />
        {Array.from({ length: trick }, (_, nth) => (
          <div key={nth} className="playedTileWithLabel">
            <span className="dominoTile" />
          </div>
        ))}
      </div>
    </TileDown>
  );
  const inAir = () => [all(".frozenFlying").length, all(".crystalSplinter").length];
  const faces = () => moving.filter(({ element }) => element.matches(".dominoTile")).map(({ element }) => all(".dominoTile").indexOf(element as HTMLElement));

  it("flies there as the piece that has left, turns over halfway, and ten splinters break off it", () => {
    letMove();
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    const { rerender } = render(table(7, 1));
    expect(inAir()).toEqual([0, 0]);
    rerender(table(6, 2));
    expect(inAir()).toEqual([1, 10]);
    expect(Number(all(".frozenFlying .frozenSlab")[0]!.dataset.piece)).toBe(6);
    expect(faces()).toEqual([1]);
    const [face] = moving.filter(({ element }) => element.matches(".dominoTile"));
    // Not seen until the back has turned away, and it lies at last as the table lays it.
    expect(face!.frames[0]!.transform).toMatch(/scale\(0, /u);
    expect(face!.frames.at(-1)!.transform).toBe("none");
  });

  it("is left to the slam that throws it, and closes the stone all the same", async () => {
    letMove();
    const { rerender } = render(table(7, 1));
    rerender(table(6, 2, { isDown: false }));
    await act(async () => undefined);
    rerender(table(6, 2));
    expect([inAir(), faces(), all(".frozenGap").length]).toEqual([[0, 0], [], 1]);
  });

  it("flies as the table tells of it in the same moment, before the page is seen", () => {
    letMove();
    const { rerender } = render(table(7, 1));
    act(() => {
      flushSync(() => rerender(table(6, 2, { isDown: false })));
      flushSync(() => rerender(table(6, 2)));
    });
    expect(inAir()).toEqual([1, 10]);
  });

  it("is only laid down where the table's effects are off, where the page has missed a tile, and from the hand of anybody else", () => {
    letMove();
    tableEffects.set(false);
    const off = render(table(7, 1));
    off.rerender(table(6, 2));
    expect([inAir(), faces()]).toEqual([[0, 0], []]);
    off.unmount();
    tableEffects.set(true);
    const missed = render(table(7, 1));
    missed.rerender(table(5, 3));
    expect([inAir(), faces(), all(".frozenGap").length]).toEqual([[0, 0], [], 0]);
    missed.unmount();
    const plain = render(table(7, 1, { look: CRIMSON }));
    plain.rerender(table(6, 2, { look: CRIMSON }));
    expect(moving).toEqual([]);
  });

  it.each([
    ["from the left", 90, { x: 152, y: 400 }],
    ["from across the table", 0, { x: 600, y: 190 }],
    ["from the right", -90, { x: 1190, y: 500 }]
  ] as const)("%s begins as it lies in the hand, and its back and its face meet where it turns over", (_, turn, centre) => {
    for (const to of [{ centre: { x: 670, y: 540 }, width: 80, height: 144 }, { centre: { x: 700, y: 500 }, width: 104, height: 52 }]) {
      const { back, face, crest } = flightFrames({ from: { centre, turn }, to });
      const numbers = (frame: Keyframe): number[] => [...String(frame.transform).matchAll(/-?[\d.]+(?=px|deg|,|\))/gu)].map(Number);
      const [first, turns, seen] = [numbers(back[0]!), numbers(back[2]!), numbers(face[0]!)];
      expect(first).toEqual([centre.x - to.centre.x, centre.y - to.centre.y, turn, 1, 1]);
      expect(crest.map(({ rotate }) => Number.parseFloat(String(rotate)))[0]).toBe(-turn === 0 ? 0 : -turn);
      const isLying = to.width > to.height;
      expect(seen.slice(0, 2)).toEqual(turns.slice(0, 2));
      // A lying face is drawn lying: what is a quarter of a turn for its back is none for it.
      expect(Math.abs(Math.abs(turns[2]! - seen[2]!) - (isLying ? 90 : 0))).toBeLessThan(1e-9);
      // Edge on, and as large as each other.
      expect([turns[3], seen[isLying ? 4 : 3]]).toEqual([0, 0]);
      expect(seen[isLying ? 3 : 4]! * Math.min(to.width, to.height)).toBeCloseTo(turns[4]! * 80, 6);
    }
  });
});

describe("every table draws it", () => {
  it("and has it glow for whose turn it is", () => {
    const lit = () => all(".frozenHand").map(({ dataset }) => dataset.lit === "true");
    const seven = Array.from({ length: 7 }, (_, side1) => ({ side1, side2: 0 }));
    for (const turn of [1, 2]) {
      render(<PlayerSeat gameState={{ currentPlayerIndex: turn, dealerIndex: 0 } as GameState} isWinnerGlow={false} labels={labels} loadout={LOOK} lightning={NO_LIGHTNING} player={{ name: "AI 1", hand: seven, bid: 2, tricksWon: 0 } as unknown as Player} seatIndex={1} />);
      expect(lit(), "against the computer").toEqual([turn === 1]);
      cleanup();
      const seats = seatsOf({ 2: { loadout: LOOK }, 3: { loadout: LOOK } });
      const view = cupTableView(seatFrame({ seats, game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: turn } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
      render(<MpPlayStage audio={{ play: vi.fn() } as unknown as AudioSettings} labels={labels} table={view} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />);
      expect(lit().sort(), "in a room").toEqual([false, turn === 2]);
      cleanup();
      render(<OtherSeat seat={turn as 1 | 2} look={{ person: { name: "Aleks77", avatarUrl: null, title: null, loadout: LOOK }, auto: false, isBot: false }} places={DESKTOP} hand={7} opened={[]} open={false} active={turn === 1} phone={false} chip={null} locale="en" />);
      expect(lit(), "at Classic").toEqual([turn === 1]);
      cleanup();
    }
  });

  it("Classic Domino and All Fives on a computer; on a phone its colour alone", () => {
    const seat = (small: boolean) => (
      <OtherSeat seat={3} look={{ person: { name: "Aleks77", avatarUrl: null, title: null, loadout: LOOK }, auto: false, isBot: false }} places={small ? phonePlaces(390, 844) : DESKTOP} hand={7} opened={[]} open={false} active={false} phone={small} chip={null} locale="en" />
    );
    render(seat(false));
    // The places are from the top down, and its player's left is at the bottom.
    expect(all(".frozenTile").sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top)).map(pieceOf)).toEqual(WHOLE);
    cleanup();
    render(seat(true));
    expect([all(".frozenTile").length, new Set(all(".classicBack").map(({ style }) => style.backgroundColor)).size, all(".classicBack")[0]!.style.backgroundColor]).toEqual([0, 1, expect.stringMatching(/^#[0-9a-f]{6}$/u)]);
    expect(document.body.innerHTML).not.toMatch(/frozen-crest|\/teams\/crest\//u);
  });

  it("the tiles of the day's pyramid, each row a part of the stone", () => {
    const today = { data: { status: "loading" }, serverNow: () => 0, refresh: async () => undefined } as unknown as PyramidToday;
    render(
      <LoadoutContext.Provider value={LOOK}>
        <PyramidLayer locale="en" viewer="account" own={null} day={today} origin={{ branch: null, wheel: null }} onClose={() => undefined} />
      </LoadoutContext.Provider>
    );
    const rows = all(".pyrFaceDown > div").map((row) => pieces(row));
    expect(rows).toEqual([[3], [2, 3], [2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], WHOLE]);
    expect(all(".pyrFaceDown .frozenCrest")).toHaveLength(28);
  });

  it("the store's preview: two tiles beside each other, with the crest of who looks at them", () => {
    const item = { id: FROZEN, kind: "tile_back", name: "Frozen Crest", price: 0 } as never;
    render(
      <LoadoutContext.Provider value={{ crest: LOOK.crest }}>
        <ItemPreview kind="tile_back" item={item} player={{ name: "Marta", avatarSrc: "/a.svg" }} again={0} locale="en" />
      </LoadoutContext.Provider>
    );
    expect([pieces(), all(".frozenTile .frozenCrest").length]).toEqual([[2, 3], 2]);
  });
});

describe("the player's own hand as it is dealt", () => {
  const HAND = [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]].map(([side1, side2]) => ({ side1: side1!, side2: side2! }));
  const table = (look: PublicLoadout | undefined, hand: readonly DominoTile[] = HAND) => {
    const seats = seatsOf({ 0: look === undefined ? {} : { loadout: look } });
    const view = cupTableView(seatFrame({ seats, hand, game: { phase: "playing", dealerIndex: 1, currentPlayerIndex: 0, turnId: "t1", deadlineAt: 1_024_000 } as never }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
    return <MpPlayStage audio={{ play: vi.fn() } as unknown as AudioSettings} labels={labels} table={view} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />;
  };
  const OWN = { computer: ".humanTileButton", phone: ".mpmHandTile" } as const;
  const SCREENS = ["computer", "phone"] as const;
  const canPress = (screen: (typeof SCREENS)[number]) => all(OWN[screen]).filter((button) => !(button as HTMLButtonElement).disabled).length;

  it.each(SCREENS)("on a %s lies as backs first, and turns over within 600 ms: seven pieces side by side, and then nothing of them", (screen) => {
    phone.portrait = screen === "phone";
    vi.useFakeTimers();
    letMove();
    render(table(LOOK));
    expect(all(".frozenDeal .frozenSlab")).toHaveLength(0);
    act(tellDeal);
    expect(all(".frozenDeal .frozenSlab").map((slab) => Number(slab.dataset.piece))).toEqual(WHOLE);
    expect(all(".frozenDeal .frozenCrest")).toHaveLength(7);
    const faces = moving.filter(({ element }) => element.matches(`${OWN[screen]} .dominoTile`));
    expect([faces.length, Math.max(...faces.map(({ lasts }) => lasts))]).toEqual([7, 600]);
    expect(canPress(screen)).toBeGreaterThan(0);
    act(() => void vi.advanceTimersByTime(700));
    expect(all(".frozenDeal .frozenSlab")).toHaveLength(0);
    expect(moving.filter(({ element }) => element.matches(".dominoTile"))).toEqual([]);
  });

  it.each(SCREENS)("on a %s can be read and pressed at once by who wants less motion", (screen) => {
    phone.portrait = screen === "phone";
    letMove();
    wantMotion(false);
    render(table(LOOK));
    act(tellDeal);
    expect([all(".frozenDeal .frozenSlab").length, moving.length]).toEqual([0, 0]);
    expect(canPress(screen)).toBeGreaterThan(0);
  });

  it.each(SCREENS)("on a %s is the plain deal of everybody without it", (screen) => {
    phone.portrait = screen === "phone";
    letMove();
    render(table(CRIMSON));
    act(tellDeal);
    expect([all('[class*="frozen"]').length, moving.length]).toEqual([0, 0]);
  });

  it("is seen in Classic Domino and All Fives as well", () => {
    letMove();
    render(
      <div className="classicTable fixedStage">
        <ClassicHand hand={HAND as never} places={DESKTOP} playable={[]} myTurn={false} picked={null} lightning={NO_LIGHTNING} look={LOOK} onTap={vi.fn()} t={((key: string) => key) as never} locale="en" />
      </div>
    );
    act(tellDeal);
    expect(all(".frozenDeal .frozenSlab").map(pieceOf)).toEqual(WHOLE);
  });

  it.each(SCREENS)("begins with the sound of the deal, at the table of a game against the computer, on a %s", (screen) => {
    phone.portrait = screen === "phone";
    letMove();
    render(
      <LoadoutContext.Provider value={LOOK}>
        <DominoPokerGame audio={{ play: vi.fn() } as unknown as AudioSettings} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={labels} numberOfRounds={1} onExitToLobby={vi.fn()} />
      </LoadoutContext.Provider>
    );
    expect(all(".frozenDeal .frozenSlab").map(pieceOf)).toEqual(WHOLE);
  });

  it("is over as the page is hidden, and as one of its tiles is played", () => {
    letMove();
    const view = render(table(LOOK));
    act(tellDeal);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(all(".frozenDeal .frozenSlab")).toHaveLength(0);
    act(tellDeal);
    expect(all(".frozenDeal .frozenSlab")).toHaveLength(7);
    view.rerender(table(LOOK, HAND.slice(1)));
    expect(all(".frozenDeal .frozenSlab")).toHaveLength(0);
    expect(moving.filter(({ element }) => element.matches(".dominoTile"))).toEqual([]);
  });

  it("is seen whole at once where the table goes in the middle of it", () => {
    letMove();
    const { unmount } = render(table(LOOK));
    act(tellDeal);
    expect(moving.length).toBeGreaterThan(0);
    unmount();
    expect(moving).toEqual([]);
  });
});
