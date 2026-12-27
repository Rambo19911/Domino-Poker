// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Parcel, type ParcelProps } from "../../components/parcels/Parcel";
import { soundEffects } from "../../lib/audio/soundEffects";
import { loadParcelArt } from "../../lib/parcels/art";
import { holdClock, stubPen, wantMotion } from "../slam/table";

/** A parcel in the lobby, with a clock, a pen and pictures that are the test's. */

const picture = { width: 640, height: 640 } as HTMLCanvasElement;
const parts = { body: picture, lid: picture, top: picture };
vi.mock("../../lib/parcels/art", () => ({ loadParcelArt: vi.fn(async () => ({ large: parts, little: parts, coins: picture })), lookOf: () => ({ bright: [94, 255, 216], deep: [12, 90, 73] }) }));

const TASK: ParcelProps["reward"] = { coins: 40_000, why: "Weekly task", note: "20 online games finished" };
const CREST: ParcelProps["reward"] = { item: { name: "Frozen Crest", picture: "/crest.webp" }, why: "Your crystal reached level 21" };
/** From the press until the lid jumps, how long it stays open, and until it is gone after that. */
const CLUB = { burst: 1_040, hold: 2_700, leaves: 640 + 26 * 14 + 200 };

let pen: ReturnType<typeof stubPen>;
let play: ReturnType<typeof vi.spyOn>;
const told = { onOpened: vi.fn(), onArrived: vi.fn(), onSettled: vi.fn(), onGone: vi.fn() };
const purse = createRef<HTMLElement>();

const button = (): HTMLElement => screen.getByRole("button", { name: "Open your reward: Weekly task", hidden: true });
const state = (): string | undefined => button().dataset.state;
const layer = (): HTMLElement => document.querySelector<HTMLElement>(".parcelLayer")!;
const words = (): string => document.querySelector(".parcelWords")?.textContent ?? "";
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
/** How many pictures are drawn in this time. */
const pictures = (ms: number): number => {
  const asked = vi.spyOn(globalThis, "requestAnimationFrame");
  pass(ms);
  const count = asked.mock.calls.length;
  asked.mockRestore();
  return count;
};
const hide = (hidden: boolean): void => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const sounds = (): readonly unknown[] => play.mock.calls.map(([name]: readonly unknown[]) => name);

function page(props: Partial<ParcelProps> = {}) {
  return (
    <main>
      <b ref={purse as never} style={{ color: "gold" }}>5,000</b>
      <Parcel kind="club" reward={TASK} label="Open your reward: Weekly task" localeCode="en" purse={purse} {...told} {...props} />
    </main>
  );
}

/** Stands in its place, its pictures there. */
async function stand(props: Partial<ParcelProps> = {}) {
  const view = render(page(props));
  await act(async () => undefined);
  return view;
}

beforeEach(() => {
  holdClock();
  wantMotion(true);
  pen = stubPen();
  play = vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.values(told).forEach((one) => one.mockReset());
  vi.mocked(loadParcelArt).mockClear();
});

describe("a parcel that waits", () => {
  it("is a button with a name, and can be pressed once its pictures are there", async () => {
    vi.mocked(loadParcelArt).mockReturnValueOnce(new Promise(() => undefined));
    await stand();
    expect([state(), (button() as HTMLButtonElement).disabled]).toEqual(["coming", true]);
    cleanup();
    await stand();
    expect([state(), (button() as HTMLButtonElement).disabled]).toEqual(["arriving", false]);
    expect(soundEffects.loadPlace).toHaveBeenCalledWith("parcel");
    // What it draws over the window lies in the screen, for the screen's colours.
    expect(layer().parentElement!.tagName).toBe("MAIN");
  });

  it("stirs after 2.2, 3.4, 5, 8 and then every 14 seconds, and between two stirs draws no picture at all", async () => {
    await stand();
    pass(700);
    const pauses: number[] = [];
    for (let nth = 0; nth < 6; nth++) {
      expect(state()).toBe("waiting");
      let waited = 0;
      while (state() === "waiting") {
        // Up to the last tenth of a second, in which it begins to move.
        const drawn = pictures(100);
        if (state() === "waiting") expect(drawn).toBe(0);
        waited += 100;
      }
      pauses.push(waited);
      expect(state()).toBe("stirring");
      expect(pictures(500)).toBeGreaterThan(20);
      while (state() === "stirring") pass(10);
    }
    const seconds = [2.2, 3.4, 5, 8, 14, 14];
    pauses.forEach((ms, nth) => expect(Math.abs(ms - seconds[nth]! * 1_000), `pause ${nth}`).toBeLessThanOrEqual(120));
    expect(sounds()).toEqual([]);
  });

  it("does not stir under an open window or in a hidden tab, and draws nothing there", async () => {
    const view = await stand();
    pass(700);
    view.rerender(page({ covered: true }));
    expect(pictures(60_000)).toBe(0);
    // The tab was left and is seen again: the window still lies over it.
    hide(true);
    hide(false);
    expect(pictures(60_000)).toBe(0);
    view.rerender(page({ covered: false }));
    pass(2_300);
    expect(state()).toBe("stirring");
    hide(true);
    expect(state()).toBe("waiting");
    expect(pictures(60_000)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    hide(false);
    pass(3_500);
    expect(state()).toBe("stirring");
  });

  it("lifts its lid while the pointer is near, and a finger does not count as one", async () => {
    await stand();
    pass(700);
    fireEvent.pointerEnter(button(), { pointerType: "touch" });
    expect(pictures(100)).toBe(0);
    fireEvent.pointerEnter(button(), { pointerType: "mouse" });
    expect(pictures(3_000)).toBeGreaterThan(100);
    expect(state()).toBe("waiting");
    fireEvent.pointerLeave(button(), { pointerType: "mouse" });
    pass(500);
    expect(pictures(1_000)).toBe(0);
  });

  it("lifts its lid for the keyboard too", async () => {
    await stand();
    pass(700);
    // happy-dom does not know which focus the keyboard gave.
    const place = button();
    const matches = place.matches.bind(place);
    vi.spyOn(place, "matches").mockImplementation((selector) => selector === ":focus-visible" || matches(selector));
    fireEvent.focus(place);
    expect(pictures(500)).toBeGreaterThan(20);
    fireEvent.blur(button());
    pass(500);
    expect(pictures(1_000)).toBe(0);
  });

  it("says how many wait behind it, and nothing when it is the last", async () => {
    const view = await stand({ more: 3 });
    expect(button().textContent).toBe("+3");
    view.rerender(page());
    expect(button().textContent).toBe("");
  });
});

describe("a parcel that is pressed", () => {
  it("knocks, opens, says what came and why, lets the coins into the purse one by one, and is gone", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    expect(state()).toBe("opening");
    expect([told.onOpened.mock.calls.length, words()]).toEqual([0, ""]);
    pass(CLUB.burst + 20);
    expect([state(), told.onOpened.mock.calls.length, told.onGone.mock.calls.length]).toEqual(["open", 1, 0]);
    expect(sounds()).toEqual(["parcelCharge", "parcelClub"]);
    expect(words()).toContain("+0");
    pass(1_300);
    expect(words()).toBe("+40,000Weekly task20 online games finished");
    expect(told.onArrived).not.toHaveBeenCalled();
    pass(CLUB.hold - 1_300 + 20);
    expect(state()).toBe("leaving");
    pass(CLUB.leaves + 20);
    const arrived = told.onArrived.mock.calls.map(([coins]: readonly number[]) => coins!);
    expect(arrived.length).toBeGreaterThan(15);
    expect(arrived).toEqual([...new Set(arrived)].sort((a, b) => a - b));
    expect(arrived.at(-1)).toBe(40_000);
    expect([state(), told.onGone.mock.calls.length, sounds().at(-1)]).toEqual(["gone", 1, "coinClaim"]);
  });

  it("leaves nothing behind: no picture, no timer, no style on the purse, and the memory of its canvas is given back", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1366);
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(CLUB.burst + CLUB.hold + 900);
    expect([purse.current!.style.getPropertyValue("scale"), layer().querySelector("canvas")!.width]).toEqual([expect.stringMatching(/^1\.\d+$/), 1366]);
    pass(2_000);
    expect([vi.getTimerCount(), purse.current!.getAttribute("style"), layer().querySelector("canvas")!.width, words()]).toEqual([0, "color: gold;", 0, ""]);
    expect(pictures(20_000)).toBe(0);
  });

  it("opens once, however often it is pressed", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    fireEvent.click(button());
    pass(400);
    fireEvent.click(button());
    pass(10_000);
    expect([told.onOpened.mock.calls.length, told.onGone.mock.calls.length]).toEqual([1, 1]);
    expect(sounds()).toEqual(["parcelCharge", "parcelClub", "coinClaim"]);
    fireEvent.click(button());
    pass(10_000);
    expect(told.onOpened).toHaveBeenCalledTimes(1);
  });

  it("goes on at once by a press anywhere, but not by the one that comes with the opening", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(CLUB.burst + 100);
    fireEvent.click(document.body);
    expect(state()).toBe("open");
    pass(600);
    fireEvent.click(document.body);
    expect(state()).toBe("leaving");
    expect(words()).toContain("+40,000");
  });

  it("hidden in the middle of the opening it ends in the last state: open, all words, the whole sum, no sound", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(500);
    play.mockClear();
    hide(true);
    expect([state(), words(), told.onOpened.mock.calls.length]).toEqual(["open", "+40,000Weekly task20 online games finished", 1]);
    expect(pictures(60_000)).toBe(0);
    expect([state(), sounds()]).toEqual(["open", []]);
    // It is looked at, and goes on by itself.
    hide(false);
    pass(CLUB.hold - 100);
    expect(state()).toBe("open");
    pass(CLUB.leaves + 200);
    expect([state(), told.onOpened.mock.calls.length, told.onArrived.mock.lastCall, told.onGone.mock.calls.length]).toEqual(["gone", 1, [40_000], 1]);
  });

  it("hidden before it knocks it stays silent", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(100);
    hide(true);
    pass(5_000);
    expect(sounds()).toEqual([]);
  });

  it("on a page that hangs for seconds it opens late, and is then seen as long as ever", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(500);
    const now = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => now() + 5_000);
    pass(50);
    expect([state(), told.onOpened.mock.calls.length]).toEqual(["open", 1]);
    pass(CLUB.hold - 200);
    expect(state()).toBe("open");
    pass(CLUB.leaves + 300);
    expect(state()).toBe("gone");
  });

  it("hidden while its coins fly, they are all in the purse and it is gone", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    pass(CLUB.burst + CLUB.hold + 700);
    expect(state()).toBe("leaving");
    hide(true);
    expect([state(), told.onArrived.mock.lastCall, told.onGone.mock.calls.length, vi.getTimerCount(), purse.current!.getAttribute("style")]).toEqual(["gone", [40_000], 1, 0, "color: gold;"]);
  });

  it("a window that opens over it ends the opening in the same way", async () => {
    const view = await stand();
    pass(700);
    fireEvent.click(button());
    pass(300);
    view.rerender(page({ covered: true }));
    expect([state(), words()]).toEqual(["open", "+40,000Weekly task20 online games finished"]);
    expect(pictures(10_000)).toBe(0);
    // A press in that window is not meant for the parcel under it.
    fireEvent.click(document.body);
    expect(state()).toBe("open");
  });

  it("opens and pays although it cannot be drawn", async () => {
    await stand();
    pass(700);
    fireEvent.click(button());
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    pen.pen.clip = () => {
      throw new Error("no more memory");
    };
    pass(CLUB.burst + CLUB.hold + CLUB.leaves + 50);
    expect(said).toHaveBeenCalledTimes(1);
    expect([state(), told.onOpened.mock.calls.length, told.onArrived.mock.lastCall, told.onGone.mock.calls.length]).toEqual(["gone", 1, [40_000], 1]);
  });

  it("without its pictures there is nothing to press, and nothing fails", async () => {
    vi.mocked(loadParcelArt).mockRejectedValueOnce(new Error("no network"));
    await stand();
    expect([state(), (button() as HTMLButtonElement).disabled]).toEqual(["coming", true]);
  });

  it("wears other colours in another look, and goes on with what it does", async () => {
    await stand();
    pass(700);
    pen.reset();
    document.documentElement.dataset.theme = "winter";
    await act(async () => undefined);
    delete document.documentElement.dataset.theme;
    expect(loadParcelArt).toHaveBeenCalledTimes(2);
    expect([state(), pen.drawn() > 0]).toEqual(["waiting", true]);
  });

  it("wears the look of now, although the colours of the one before come later", async () => {
    let comeLate = (): void => undefined;
    const bare = { body: null, lid: null, top: null };
    vi.mocked(loadParcelArt).mockReturnValueOnce(new Promise((resolve) => (comeLate = () => resolve({ large: bare, little: bare, coins: picture } as never))));
    await stand();
    document.documentElement.dataset.theme = "winter";
    await act(async () => undefined);
    delete document.documentElement.dataset.theme;
    const drawn = vi.fn();
    pen.pen.drawImage = drawn;
    comeLate();
    await act(async () => undefined);
    pass(700);
    expect(drawn).toHaveBeenCalled();
    expect(drawn.mock.calls.map(([image]) => image)).not.toContain(null);
  });

  it("is read aloud once and whole, and not while it counts", async () => {
    await stand();
    pass(700);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    fireEvent.click(button());
    pass(CLUB.burst + 20);
    expect(status.textContent).toBe("+40,000. Weekly task. 20 online games finished");
    expect(document.querySelector(".parcelWords")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("taken off the page in the middle it stops, and tells nothing more", async () => {
    const view = await stand();
    pass(700);
    fireEvent.click(button());
    pass(300);
    view.unmount();
    pass(20_000);
    expect([vi.getTimerCount(), told.onOpened.mock.calls.length, told.onGone.mock.calls.length, sounds()]).toEqual([0, 0, 0, []]);
  });
});

describe("a parcel whose press is a question", () => {
  type Answer = ParcelProps["reward"] | null;
  let answer: (what: Answer) => Promise<void>;
  let fails: () => Promise<void>;
  const onPress = vi.fn();

  beforeEach(() => {
    onPress.mockReset().mockImplementation(
      () =>
        new Promise<Answer>((resolve, reject) => {
          answer = (what) => act(async () => resolve(what));
          fails = () => act(async () => reject(new Error("cut off")));
        })
    );
  });

  /** It has been pressed, and waits for the answer. */
  async function pressed(props: Partial<ParcelProps> = {}) {
    const view = await stand({ onPress, ...props });
    pass(700);
    fireEvent.click(button());
    return view;
  }

  it("asks once however often it is pressed, and an answer in time costs no time", async () => {
    await pressed();
    fireEvent.click(button());
    pass(300);
    fireEvent.click(button());
    await answer(TASK);
    expect([onPress.mock.calls.length, state()]).toEqual([1, "opening"]);
    pass(CLUB.burst - 300 - 20);
    expect(state()).toBe("opening");
    pass(40);
    expect(state()).toBe("open");
    pass(10_000);
    expect([onPress.mock.calls.length, told.onOpened.mock.calls.length, told.onSettled.mock.calls.length, told.onGone.mock.calls.length]).toEqual([1, 1, 0, 1]);
  });

  it("knocks as long as the answer takes, and opens with what that says, not with what it was thought to hold", async () => {
    await pressed();
    pass(8_000);
    expect([state(), words(), told.onOpened.mock.calls.length]).toEqual(["opening", "", 0]);
    expect(pictures(500)).toBeGreaterThan(20);
    await answer({ coins: 15_000, why: "2 daily tasks" });
    // It draws itself together first.
    pass(100);
    expect(state()).toBe("opening");
    pass(50);
    expect(state()).toBe("open");
    pass(1_500);
    expect(words()).toBe("+15,0002 daily tasks");
    expect(screen.getByRole("status").textContent).toBe("+15,000. 2 daily tasks");
    pass(5_000);
    expect(told.onArrived.mock.lastCall).toEqual([15_000]);
  });

  it.each(["nothing", "an error"] as const)("goes back to its place when %s comes, dark no more, and can be pressed again", async (what) => {
    await pressed();
    button().blur();
    pass(3_000);
    expect(layer().dataset.on).toBe("");
    await (what === "nothing" ? answer(null) : fails());
    expect(state()).toBe("settling");
    pass(480);
    expect([state(), layer().dataset.on, layer().querySelector("canvas")!.width, words()]).toEqual(["waiting", undefined, 0, ""]);
    expect([told.onSettled.mock.calls.length, told.onOpened.mock.calls.length, told.onArrived.mock.calls.length, told.onGone.mock.calls.length]).toEqual([1, 0, 0, 0]);
    expect(purse.current!.getAttribute("style")).toBe("color: gold;");
    // The button was hidden meanwhile, and the keyboard goes on at it.
    expect(document.activeElement).toBe(button());
    // It does not stir under the keyboard's focus.
    button().blur();
    pass(2_300);
    expect(state()).toBe("stirring");
    fireEvent.click(button());
    await answer(TASK);
    pass(CLUB.burst + 20);
    expect([onPress.mock.calls.length, state()]).toEqual([2, "open"]);
  });

  it.each([true, false])("gives the keyboard back to the button when nothing came (motion: %s)", async (moves) => {
    wantMotion(moves);
    await pressed();
    // As a browser does when what has the focus is hidden.
    button().blur();
    await answer(null);
    pass(2_000);
    expect([state(), document.activeElement]).toEqual(["waiting", button()]);
  });

  it("draws itself together before it opens, when the answer has come", async () => {
    // The large ones are measured by the window, which has no size here.
    await pressed({ kind: "small" });
    pass(5_000);
    /** How low it is pressed in so many ms: the least share of its height. */
    const lowest = (ms: number): number => {
      const scale = vi.fn();
      Object.assign(pen.pen, { scale });
      pass(ms);
      return Math.min(...scale.mock.calls.map(([across, tall]) => (tall as number) / (across as number)));
    };
    const knocking = lowest(1_000);
    await answer(TASK);
    expect(lowest(120)).toBeLessThan(knocking - 0.1);
    expect(state()).toBe("opening");
  });

  it("takes the focus from nobody as it settles", async () => {
    await pressed();
    const other = document.body.appendChild(document.createElement("button"));
    other.focus();
    await answer(null);
    pass(2_000);
    expect([state(), document.activeElement]).toEqual(["waiting", other]);
    other.remove();
  });

  it("knocks a while also when the refusal comes at once: the press was heard", async () => {
    await pressed();
    await answer(null);
    pass(800);
    expect(state()).toBe("opening");
    pass(700);
    expect(state()).toBe("waiting");
  });

  it("in a hidden tab it does not open before the answer, and draws nothing; with it, it is open at once and still", async () => {
    await pressed();
    hide(true);
    expect(pictures(30_000)).toBe(0);
    expect(state()).toBe("opening");
    await answer(TASK);
    expect([state(), words()]).toEqual(["open", "+40,000Weekly task20 online games finished"]);
    expect(pictures(30_000)).toBe(0);
    hide(false);
    pass(CLUB.hold + CLUB.leaves + 100);
    expect([state(), told.onArrived.mock.lastCall]).toEqual(["gone", [40_000]]);
  });

  it("refused in a hidden tab it stands in its place again", async () => {
    await pressed();
    hide(true);
    await answer(null);
    expect([state(), told.onSettled.mock.calls.length]).toEqual(["waiting", 1]);
    expect(pictures(30_000)).toBe(0);
  });

  it("taken off the page before the answer it tells nothing more", async () => {
    const view = await pressed();
    view.unmount();
    await answer(TASK);
    pass(20_000);
    expect([vi.getTimerCount(), told.onOpened.mock.calls.length, told.onSettled.mock.calls.length, told.onGone.mock.calls.length]).toEqual([0, 0, 0, 0]);
  });

  it("with less motion it stands open the moment the answer comes, and in its place when none does", async () => {
    wantMotion(false);
    await pressed();
    expect(pictures(5_000)).toBe(0);
    expect(state()).toBe("opening");
    await answer(null);
    expect(state()).toBe("waiting");
    fireEvent.click(button());
    await answer({ coins: 15_000, why: "2 daily tasks" });
    expect([state(), words()]).toEqual(["open", "+15,0002 daily tasks"]);
  });

  it("is as large as its place once that is seen again: it may have changed under what lay over it", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(0);
    const view = await stand({ covered: true });
    const small = button().querySelector("canvas")!;
    expect(small.width).toBe(0);
    tall.mockReturnValue(52);
    view.rerender(page({ covered: false }));
    expect(small.width).toBeGreaterThan(50);
  });
});

describe("a thing in a parcel", () => {
  it("stays open until one of its buttons is pressed, and a press beside them does nothing", async () => {
    const onChoose = vi.fn();
    await stand({ kind: "egg", reward: CREST, choices: [{ label: "Wear", onChoose }, { label: "Later" }] });
    pass(700);
    fireEvent.click(button());
    pass(1_400);
    expect(words()).toBe("Frozen CrestYour crystal reached level 21");
    // What came is seen first; then the keyboard goes on at the first button.
    expect(screen.queryByRole("button", { name: "Wear" })).toBeNull();
    pass(60_000);
    expect(document.activeElement?.textContent).toBe("Wear");
    fireEvent.click(document.body);
    expect(state()).toBe("open");
    fireEvent.click(screen.getByRole("button", { name: "Wear" }));
    expect([onChoose.mock.calls.length, state()]).toEqual([1, "leaving"]);
    pass(2_000);
    expect([state(), told.onArrived.mock.calls.length, sounds()]).toEqual(["gone", 0, ["parcelCharge", "parcelEgg"]]);
  });

  it("without buttons it goes by a press anywhere", async () => {
    await stand({ kind: "egg", reward: CREST });
    pass(700);
    fireEvent.click(button());
    pass(30_000);
    expect(state()).toBe("open");
    fireEvent.click(document.body);
    expect(state()).toBe("leaving");
  });
});

describe("with less motion", () => {
  beforeEach(() => wantMotion(false));

  it("stands still, and a press shows the words and the sum at once", async () => {
    await stand();
    expect(state()).toBe("waiting");
    expect(pen.drawn()).toBeGreaterThan(0);
    expect(pictures(60_000)).toBe(0);
    fireEvent.click(button());
    expect([state(), words(), told.onOpened.mock.calls.length]).toEqual(["open", "+40,000Weekly task20 online games finished", 1]);
    expect(pictures(CLUB.hold - 50)).toBe(0);
    expect(state()).toBe("open");
    pass(100);
    expect([state(), told.onArrived.mock.calls, told.onGone.mock.calls.length]).toEqual(["gone", [[40_000]], 1]);
    // Nothing knocked, so no knocking is heard.
    pass(2_000);
    expect(sounds()).toEqual(["parcelClub", "coinClaim"]);
  });

  it("the buttons under a thing are there at once", async () => {
    await stand({ kind: "egg", reward: CREST, choices: [{ label: "Wear" }] });
    fireEvent.click(button());
    expect(screen.getByRole("button", { name: "Wear" })).toBeTruthy();
  });
});
