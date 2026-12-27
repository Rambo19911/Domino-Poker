// @vitest-environment happy-dom
import { dayDeal, makeDeal } from "@domino-poker/core/pyramid";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PyramidTable } from "../../components/pyramid/PyramidTable";
import { getAppStrings } from "../../lib/i18n";
import { newTable, step, type Action, type TableState } from "../../lib/pyramid/table";
import { computerPlaces } from "../../lib/pyramid/tableLayout";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { quietAudio } from "./audio";

/* The bottom row of this day, positions 21 to 27: 0-0, 4-4, 2-5, 1-3, 0-2, 1-5, 0-5. */
const { deal } = dayDeal("day-a");
const start = newTable(deal, 2);
const places = computerPlaces(2);

interface Running {
  readonly element: HTMLElement;
  readonly frames: Keyframe[];
  readonly options: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
}

/** What moves now; happy-dom has no animations of its own. */
let running: Running[] = [];
const wantMotion = (wanted: boolean): void => void vi.stubGlobal("matchMedia", (query: string) => ({ matches: !wanted && query.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
const finishAll = () => act(() => running.splice(0).forEach((one) => one.onfinish?.()));

beforeEach(() => {
  vi.useFakeTimers();
  running = [];
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    const one: Running & { cancel: () => void } = { element: this, frames, options, onfinish: null, cancel: () => void (running = running.filter((other) => other !== one)) };
    running.push(one);
    return one;
  } as never;
  wantMotion(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

let show: (state: TableState) => void;

function Table({ initial }: { readonly initial: TableState }) {
  const [state, dispatch] = useReducer((now: TableState, next: Action | TableState) => ("deal" in next ? next : step(now, next)), initial);
  show = dispatch;
  return (
    <PyramidTable
      state={state}
      act={dispatch}
      par={4}
      clock={{ ms: 0 }}
      panel={{ kind: "day", about: "24 December", rows: [], own: null }}
      me={null}
      audio={quietAudio}
      t={pyramidTexts("en")}
      labels={getAppStrings("en")}
      onHelp={() => undefined}
      onLeave={() => undefined}
    />
  );
}

/** The table once its deal lies. */
function open(initial = start) {
  render(<StrictMode><Table initial={initial} /></StrictMode>);
  finishAll();
}

const press = (...names: readonly string[]) => names.forEach((name) => fireEvent.click(screen.getByRole("button", { name })));
const onTable = () => document.querySelectorAll('.pyrTile:not([aria-hidden="true"])').length;
const leaving = () => [...document.querySelectorAll<HTMLElement>('.pyrTile[aria-hidden="true"]')];
const named = (name: string) => running.find(({ element }) => element.querySelector(`[data-tile="${name}"]`) !== null)!;
const sum = () => screen.getByRole("status");
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("a pair", () => {
  it("does not hold up the next one: two in a row are both taken while the first still goes", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points", "2-5, 7 points", "0-5, 5 points");
    expect(onTable()).toBe(24);
    expect(leaving()).toHaveLength(4);
    expect(leaving().flatMap((one) => [...one.querySelectorAll("button")])).toEqual([]);
    finishAll();
    expect(leaving()).toEqual([]);
    expect(onTable()).toBe(24);
  });

  it("goes together: each tile half the way to the other, in 0.28 s", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points");
    const half = (places.tiles[24]!.x - places.tiles[22]!.x) / 2;
    expect(named("4-4").frames).toMatchObject([{ translate: "0px 0px", scale: 1, opacity: 1 }, { opacity: 1, offset: 0.5 }, { translate: `${half}px 0px`, opacity: 0 }]);
    expect(named("1-3").frames.at(-1)).toMatchObject({ translate: `${-half}px 0px`, opacity: 0 });
    expect(running.map(({ options }) => options.duration)).toEqual([280, 280]);
    expect(named("4-4").element.style.left).toBe(`${places.tiles[22]!.x}px`);
  });

  it("is seen until each of its tiles has gone", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points");
    act(() => named("4-4").onfinish!());
    expect(leaving().map((one) => one.firstElementChild!.getAttribute("data-tile"))).toEqual(["1-3"]);
  });

  it("goes from the pyramid if it came back and went again before the table was drawn", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points");
    finishAll();
    const pair: readonly Action[] = [{ kind: "touch", at: 22 }, { kind: "touch", at: 24 }];
    act(() => show([...pair, { kind: "undo" } as const, ...pair].reduce(step, start)));
    expect(leaving()).toHaveLength(2);
    expect(onTable()).toBe(26);
  });

  it("comes back at once when it is taken back while it still goes", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points", "Undo");
    expect(leaving()).toEqual([]);
    expect(onTable()).toBe(28);
    expect(running.map(({ frames }) => frames[0]!.opacity)).toEqual([0, 0]);
    // Nothing is left of the first time.
    press("4-4, 8 points", "1-3, 4 points");
    expect(leaving()).toHaveLength(2);
  });
});

it("lifts a tile that goes alone, and says so", () => {
  open();
  press("0-0, 0 points");
  expect(named("0-0").frames.at(-1)).toMatchObject({ translate: "0px -48px", opacity: 0 });
  expect(sum().textContent).toBe("0-0 goes alone");
  wait(650);
  expect(sum().textContent).toBe("Find two that make 12");
});

describe("a parked tile", () => {
  it("glides in 0.24 s from where it lay, over the others, and back when that is taken back", () => {
    open();
    press("1-5, 6 points");
    fireEvent.click(screen.getAllByRole("button", { name: "Empty pocket" })[0]!);
    const [from, to] = [places.tiles[26]!, places.pockets[0]!];
    expect(running).toHaveLength(1);
    expect(named("1-5")).toMatchObject({ options: { duration: 240 }, frames: [{ translate: `${from.x - to.x}px ${from.y - to.y}px`, zIndex: 2 }, { translate: "0px 0px", zIndex: 2 }] });
    finishAll();
    press("Undo");
    expect(named("1-5").frames[0]).toMatchObject({ translate: `${to.x - from.x}px ${to.y - from.y}px` });
  });

  it("goes from its pocket when it goes with another", () => {
    open({ ...start, moves: ["p24"] });
    press("1-3, 4 points, in a pocket", "4-4, 8 points");
    const [parked, other] = [places.pockets[0]!, places.tiles[22]!];
    expect(named("1-3").frames.at(-1)).toMatchObject({ translate: `${(other.x - parked.x) / 2}px ${(other.y - parked.y) / 2}px` });
    expect(named("4-4").frames.at(-1)).toMatchObject({ translate: `${(parked.x - other.x) / 2}px ${(parked.y - other.y) / 2}px` });
    expect(leaving().map(({ style }) => style.left).sort()).toEqual([parked, other].map(({ x }) => `${x}px`).sort());
  });
});

describe("a new deal", () => {
  /** When each tile starts, in the order of the pyramid. */
  const starts = () => running.map(({ options }) => options.delay);

  it("comes row by row in 0.7 s and is played at once", () => {
    render(<StrictMode><Table initial={start} /></StrictMode>);
    expect(starts()).toEqual([0, 1, 2, 3, 4, 5, 6].flatMap((row) => Array(row + 1).fill(row * 60)));
    expect(Math.max(...running.map(({ options }) => Number(options.delay) + Number(options.duration)))).toBeLessThanOrEqual(700);
    // Not seen before its turn.
    expect(running.every(({ frames, options }) => frames[0]!.opacity === 0 && frames[1]!.opacity === 1 && options.fill === "backwards")).toBe(true);
    press("4-4, 8 points", "1-3, 4 points");
    expect(onTable()).toBe(26);
  });

  it("comes again for the next pyramid, which has nothing of the last one", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points");
    act(() => show(newTable(makeDeal("another", 2).deal, 2)));
    expect(leaving()).toEqual([]);
    expect(starts()).toHaveLength(28);
    expect(sum().textContent).toBe("Find two that make 12");
  });

  it("is not seen where a game goes on, nor when all is taken back", () => {
    render(<Table initial={{ ...start, moves: ["t21"] }} />);
    expect(running).toEqual([]);
    press("Start over");
    expect(running).toHaveLength(1);
  });
});

it("moves nothing when only the window changes", () => {
  open();
  vi.stubGlobal("innerWidth", 1920);
  act(() => void window.dispatchEvent(new Event("resize")));
  expect(running).toEqual([]);
});

describe("what is shown for a moment", () => {
  it("is the sum of a pair, for 0.65 s or until the next touch", () => {
    open();
    press("4-4, 8 points", "1-3, 4 points");
    expect(sum().textContent).toBe("8 + 4 = 12");
    expect(sum().dataset.kind).toBe("pair");
    wait(649);
    expect(sum().dataset.kind).toBe("pair");
    wait(1);
    expect(sum().dataset.kind).toBe("idle");

    press("2-5, 7 points", "0-5, 5 points", "1-5, 6 points");
    expect(sum().textContent).toBe("6 + 6 = 12No free 6. Park it?");
  });

  it("is what lies on a covered tile, for 0.55 s from the last touch", () => {
    open();
    const covered = screen.getByRole("img", { name: "0-4, 4 points, covered" });
    const edges = () => document.querySelectorAll("[data-blocks]").length;
    fireEvent.click(covered);
    wait(400);
    fireEvent.click(covered);
    wait(549);
    expect(edges()).toBe(2);
    wait(1);
    expect(edges()).toBe(0);
  });

  it("is nothing that happened before the table opened", () => {
    open(step(step(start, { kind: "touch", at: 22 }), { kind: "touch", at: 24 }));
    expect(sum().dataset.kind).toBe("idle");
  });
});

describe("with reduced motion", () => {
  it("nothing moves or fades, and the table is the same", () => {
    wantMotion(false);
    render(<Table initial={start} />);
    press("4-4, 8 points", "1-3, 4 points", "1-5, 6 points");
    fireEvent.click(screen.getAllByRole("button", { name: "Empty pocket" })[0]!);
    press("0-0, 0 points", "Undo", "Start over");
    expect(running).toEqual([]);
    expect(leaving()).toEqual([]);
    expect(onTable()).toBe(28);
  });
});
