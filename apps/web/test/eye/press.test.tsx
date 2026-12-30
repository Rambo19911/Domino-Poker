// @vitest-environment happy-dom
import type { DominoTile, RevealedTile } from "@domino-poker/core";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoTileView } from "../../components/DominoTileView";
import { EyeEffect } from "../../components/mp/EyeEffect";
import { EyedTile, EyedTilesOnPhone, OwnEyed } from "../../components/mp/EyeTiles";
import { OtherHand } from "../../components/mp/OtherHand";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { TableMoment } from "../../lib/audio/tableMoment";
import { flyOff } from "../../lib/eye/closing";
import { askForEye } from "../../lib/eye/pictures";
import { signPlace } from "../../lib/eye/place";
import { eyeAt, eyedAt, useShownEye } from "../../lib/eye/useShownEye";
import type { Eyed, EyeView, TouchedBack } from "../../lib/eye/view";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { HAND_ROWS, placeInRow } from "../../lib/mp/handRow";
import { TileDown } from "../../lib/slam/useLanding";
import { stubPen, wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "../teams/moving";

/** The parts of a table by themselves, as a table with a button for the Eye and a table against the computer put them together. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const FIRST: DominoTile = { side1: 6, side2: 5 };
const SECOND: DominoTile = { side1: 3, side2: 2 };
const FROZEN = { back: "reward.back.frozen-crest" };
const moment: TableMoment = { round: 1, tiles: 0, tricks: 0, over: null, countdown: null, fromStart: true };

interface Shown {
  readonly seat: VisualSeat;
  readonly view?: EyeView;
  readonly touched?: TouchedBack;
  readonly look?: typeof FROZEN;
  readonly revealed?: readonly RevealedTile[];
  readonly shown?: readonly RevealedTile[];
  /** The tile that seat has just played. */
  readonly plays?: DominoTile;
  /** It lies there; not while a slam still has it. */
  readonly isDown?: boolean;
}

/** One hand of a table, at the seat of the same number. */
function OneHand({ seat, view, touched, look, revealed = [], shown = revealed, plays, isDown = true }: Shown) {
  const eye = useShownEye({ eye: view, me: 0, revealed, shown, looks: [look], touched, localeCode: "en" });
  return (
    <TileDown.Provider value={isDown}>
      <div className="fixedStage">
        <OtherHand labels={{ localeCode: "en" }} name="Marta" seat={seat} count={7} open={shown.map(({ tile }) => tile)} {...eyeAt(eye, seat)} look={look} isTurn={false} />
        {plays === undefined ? null : (
          <span className="playedTileWithLabel">
            <DominoTileView tile={plays} isPlayable look={undefined} />
          </span>
        )}
      </div>
      <EyeEffect eye={eye} moment={{ ...moment, tiles: plays === undefined ? 0 : 1 }} lightning={{ revealed: shown, newest: plays === undefined ? null : { seat, tile: plays } }} live />
    </TileDown.Provider>
  );
}
const countAt = (seat: VisualSeat, count: number): EyeView["eyed"] => [0, 1, 2, 3].map((nth) => (nth === seat ? count : 0)) as unknown as EyeView["eyed"];
const knows = (seat: VisualSeat, ...tiles: readonly DominoTile[]): EyeView => ({ ownEye: "ready" as never, eyed: countAt(seat, tiles.length), eyeTiles: tiles.map((tile) => ({ seat, tile })) });

const settle = () => act(async () => void (await vi.dynamicImportSettled()));
async function shows(first: Shown) {
  const page = render(<OneHand {...first} />);
  await settle();
  return async (next: Shown) => (page.rerender(<OneHand {...next} />), await settle());
}
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const placeOf = ({ style: { left, top } }: HTMLElement) => ({ left: Number.parseFloat(left), top: Number.parseFloat(top) });
/** What comes from the place beside it, by its place. */
const slides = () => moving().flatMap(({ element, frames }) => (frames[0]!.translate === undefined ? [] : [{ ...placeOf(element as HTMLElement), from: frames[0]!.translate }]));
const sortsOf = (row: VisualSeat, places: readonly number[], by: string) => places.map((nth) => ({ ...placeInRow(HAND_ROWS[row], nth), from: by }));
const cameFrom = () => moving().filter(({ element }) => element.className === "eyedMove").map(({ frames }) => frames[0]!.transform);
const SIDES = [1, 2, 3] as const;

beforeEach(async () => {
  wantMotion(true);
  stubPen();
  letMove();
  vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
  await askForEye();
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the page that has pressed a back", () => {
  it.each(SIDES)("sees it open where it was pressed, and come beside the avatar at %s", async (seat) => {
    const goesOn = await shows({ seat, view: { ownEye: "ready" as never } });
    await goesOn({ seat, view: knows(seat, FIRST), touched: { seat, back: 3 } });
    const { right, down } = HAND_ROWS[seat];
    expect(cameFrom()).toEqual([`translate(${3 * right}px, ${3 * down}px)`]);
    expect(placeOf(all(".eyedTile")[0]!)).toEqual(placeInRow(HAND_ROWS[seat], 0));
    // Those nearer to the avatar make room for it, and those behind it lie where they lay.
    const byPlace = (one: { readonly left: number; readonly top: number }, two: typeof one) => one.left - two.left || one.top - two.top;
    expect(slides().sort(byPlace)).toEqual(sortsOf(seat, [1, 2, 3], `${-right}px ${-down}px`).sort(byPlace));
  });

  it("counts from behind the tiles that are open already", async () => {
    const goesOn = await shows({ seat: 2, view: knows(2, SECOND) });
    await goesOn({ seat: 2, view: knows(2, SECOND, FIRST), touched: { seat: 2, back: 2 } });
    expect(slides().map(({ left }) => left).sort()).toEqual([2, 3].map((nth) => placeInRow(HAND_ROWS[2], nth).left).sort());
  });

  it("of the first back sees nothing slide, as on every other page", async () => {
    for (const touched of [{ seat: 2, back: 0 }, { seat: 1, back: 4 }, undefined]) {
      const goesOn = await shows({ seat: 2, view: { ownEye: "ready" as never } });
      await goesOn({ seat: 2, view: knows(2, FIRST), ...(touched === undefined ? {} : { touched }) });
      expect([all("[data-opens]").length, slides(), cameFrom()]).toEqual([1, [], []]);
      cleanup();
      moveNothing();
      letMove();
    }
  });

  it("sees that very piece leave a stone, and a mate's page the one beside the avatar", async () => {
    const pieces = () => all(".frozenTile").filter((tile) => tile.closest(".eyedTile") === null).map(({ dataset }) => Number(dataset.piece));
    for (const [seat, touched, left] of [
      [2, { seat: 2, back: 2 }, [0, 1, 2, 3, 5, 6]],
      [2, undefined, [0, 1, 2, 3, 4, 5]],
      [1, { seat: 1, back: 2 }, [0, 1, 3, 4, 5, 6]]
    ] as const) {
      const goesOn = await shows({ seat, view: { ownEye: "ready" as never }, look: FROZEN });
      await goesOn({ seat, view: knows(seat, FIRST), look: FROZEN, ...(touched === undefined ? {} : { touched }) });
      expect([seat, [...pieces()].sort()]).toEqual([seat, left]);
      cleanup();
    }
  });
});

describe("an opened tile that Lightning strikes", () => {
  it("stays as it was until the strike lands, and then its eye closes where it was", async () => {
    const struck = [{ seat: 2, tile: FIRST }] as const;
    const blind: EyeView = { eyed: countAt(2, 1) };
    const goesOn = await shows({ seat: 2 });
    await goesOn({ seat: 2, view: blind });
    for (const one of moving()) one.end();
    await settle();
    await goesOn({ seat: 2, view: { eyed: countAt(2, 0) }, revealed: struck, shown: [] });
    expect([all(".eyedTile").length, all(".eyeScene").length]).toEqual([1, 0]);
    await goesOn({ seat: 2, view: { eyed: countAt(2, 0) }, revealed: struck });
    expect([all(".eyedTile").length, all(".eyeSignFlash").length, all(".eyeFlight").length]).toEqual([0, 1, 0]);
  });
});

describe("an opened tile that is played", () => {
  const seenOf = () => [all(".eyeSignFlash").length, all(".eyeFlight").length];

  it("flies there by itself, and with a slam it is the slam's all the way", async () => {
    for (const [isDown, seen] of [[true, [1, 1]], [false, [1, 0]]] as const) {
      const goesOn = await shows({ seat: 2, view: knows(2, FIRST) });
      await goesOn({ seat: 2, view: {}, plays: FIRST, isDown });
      expect(seenOf()).toEqual(seen);
      await goesOn({ seat: 2, view: {}, plays: FIRST, isDown: true });
      expect(seenOf()).toEqual(seen);
      cleanup();
    }
  });
});

describe("the way to the table", () => {
  const FROM = { centre: { x: 100, y: 50 }, scale: 0.5 };
  const TO = { centre: { x: 300, y: 250 }, width: 160, height: 288 };

  function flight(one: Eyed, isLying: boolean): readonly Record<string, unknown>[] {
    render(
      <div>
        <EyedTile one={one} name="Marta" say={null} look={undefined} isLying={isLying} style={{}} />
        <span className="face">
          <DominoTileView tile={FIRST} isPlayable look={undefined} />
        </span>
      </div>
    );
    flyOff(document.body, { ...FROM, tile: all(".eyedTile")[0]! }, all(".face .dominoTile")[0]!, TO);
    return moving().find(({ element }) => element.className === "eyeFlight")!.frames;
  }

  it("begins as the tile lay, as large as it was there, and ends in its place in the trick", () => {
    const way = flight({ name: "2:5-6", seat: 2, tile: FIRST }, true).map(({ transform }) => transform);
    expect([way[0], way.at(-1)]).toEqual(["translate(-200px, -200px) rotate(-90deg) scale(0.25, 0.25)", "translate(0px, 0px) rotate(0deg) scale(1, 1)"]);
  });

  it("turns a back over, and never glass", () => {
    const narrow = (one: Eyed) => {
      const at = flight(one, false).filter(({ transform }) => /scale\(0\.02/u.test(String(transform))).length;
      cleanup();
      moveNothing();
      letMove();
      return at;
    };
    expect([narrow({ name: "2:0", seat: 2, tile: null }), narrow({ name: "2:5-6", seat: 2, tile: FIRST })]).toEqual([1, 0]);
  });
});

describe("the places of the sign", () => {
  it("are the middle of a back, and the upper edge of a tile whose value is seen", () => {
    expect([signPlace("back"), signPlace("back", { isLying: true })]).toEqual([[40, 72], [72, 40]]);
    expect([signPlace("open"), signPlace("open", { isLying: true })]).toEqual([[40, -3], [-3, 40]]);
  });

  it("leaves the mark of a charged tile its corner", () => {
    const leftOf = (isCharged: boolean) => {
      render(<OwnEyed one={{ name: "0:5-6", seat: 0, tile: FIRST }} isCharged={isCharged} />);
      const { left } = all(".eyeSign")[0]!.style;
      cleanup();
      return left;
    };
    expect([leftOf(false), leftOf(true)].map((left) => Number.parseFloat(left))).toEqual([40, 20]);
  });

  it("on a phone a tile lies behind those Lightning has turned up, and a lower one over the one above it", () => {
    const tiles = eyedAt({ eyed: [{ name: "a", seat: 1, tile: FIRST }, { name: "b", seat: 1, tile: null }], say: null, mayCome: true }, 1);
    render(<EyedTilesOnPhone tiles={tiles} seat={1} from={2} name="Marta" say={null} look={undefined} />);
    const [above, below] = all(".eyedTile");
    expect([above!.dataset.eyed, below!.dataset.eyed]).toEqual(["b", "a"]);
    expect(placeOf(above!).top).toBeLessThan(placeOf(below!).top);
  });
});
