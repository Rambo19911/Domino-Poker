// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TalkFeed, type TalkFeedProps, type TalkLine, type TalkView } from "../../components/social/TalkFeed";
import { getAppStrings } from "../../lib/i18n";
import { reloadGate } from "../../lib/pwa/reloadGate";
import { keyOf } from "../publicKey";
import { feedOf, grow, inView, layOut, resizeTo, scrolls, scrollTo, VIEW } from "./fakeLayout";

/** The feed of a talk, used as the chat of a team and letters will use it: what a reader finds, and what stays where it was. */

interface Line extends TalkLine {
  readonly who: string;
  /** null: something that happened. */
  readonly text: string | null;
}

const labels = getAppStrings("en");
const ME = "Me";
const NOON = new Date(2026, 11, 29, 12).getTime();
const DAY = 86_400_000;

const line = (seq: number, more: Partial<Line> = {}): Line => ({ seq, at: NOON, who: "Anna", text: `line ${seq}`, ...more });
const linesTo = (last: number, more: Partial<Line> = {}): readonly Line[] => Array.from({ length: last }, (_, nth) => line(nth + 1, more));

const drawn = vi.fn();
/** Says when it is drawn: once for each time its line is. */
function Happened({ line: { seq, who } }: { readonly line: Line }) {
  drawn(seq);
  return <span>{who} joined</span>;
}

const translate = vi.fn<(line: Line) => Promise<string | null>>();
const send = vi.fn<(text: string) => Promise<string | null>>();
const onRead = vi.fn<(seq: number) => void>();
const view: TalkView<Line> = {
  isOwn: ({ who }) => who === ME,
  said: ({ who, text }) => (text === null ? null : { by: who === "" ? null : { u: keyOf(who), name: who, avatar: "avatar-01" }, text }),
  other: (one) => (one.who === "later" ? null : <Happened line={one} />),
  translate
};
const words = { label: "Team chat", placeholder: "Write to the team", empty: "Nobody has written yet", isNew: "New", below: (count: number) => `${count} new`, gone: "Former member" };

const feed = (more: Partial<TalkFeedProps<Line>> = {}) => (
  <TalkFeed talk="team 1" lines={linesTo(40)} readSeq={40} onRead={onRead} view={view} send={send} maxLength={200} words={words} labels={labels} locale="en" {...more} />
);

const row = (seq: number): HTMLElement => document.querySelector<HTMLElement>(`[data-seq="${seq}"]`)!;
const icon = (seq: number): HTMLElement | null => within(row(seq)).queryByRole("button", { name: labels.mpTranslateMessage });
const pill = (): HTMLElement | null => screen.queryByRole("button", { name: /^\d+ new$/u });
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>("textbox", { name: words.label });
const type = (text: string): void => void fireEvent.change(field(), { target: { value: text } });
const press = (button: HTMLElement): Promise<void> => act(async () => void fireEvent.click(button));
const submit = (): Promise<void> => act(async () => void fireEvent.submit(field().form!));
/** What stands right over a line, and is no line. */
const over = (seq: number): readonly string[] => {
  const found: string[] = [];
  for (let above = row(seq).previousElementSibling; above !== null && !above.hasAttribute("data-seq"); above = above.previousElementSibling) found.unshift(above.textContent!);
  return found;
};
const look = (state: "visible" | "hidden"): void => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(state === "hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOON + 60_000 });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  for (const spy of [drawn, translate, send, onRead]) spy.mockReset();
  send.mockResolvedValue(null);
  sessionStorage.clear();
  layOut();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("where a talk opens", () => {
  it("opens at the first of 30 unread lines, and says how many are below", () => {
    render(feed({ readSeq: 10 }));
    expect(over(11)).toEqual(["New"]);
    expect(inView()).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(pill()!.textContent).toBe("21 new");
  });

  it("opens at its end for who has read all, and with few unread lines too, which are all in view", () => {
    const { unmount } = render(feed());
    expect(inView().at(-1)).toBe(40);
    expect(screen.queryByText("New")).toBeNull();
    expect(pill()).toBeNull();
    unmount();
    render(feed({ readSeq: 37 }));
    expect(inView().at(-1)).toBe(40);
    expect(over(38)).toEqual(["New"]);
    expect(pill()).toBeNull();
  });

  it("counts neither one's own lines as new, nor what this page can not draw", () => {
    render(feed({ lines: linesTo(40).map((one) => (one.seq === 11 || one.seq === 30 ? { ...one, who: ME } : one.seq === 31 ? { ...one, who: "later", text: null } : one)), readSeq: 10 }));
    expect(over(12)).toEqual(["New"]);
    expect(document.querySelector('[data-seq="31"]')).toBeNull();
    expect(pill()!.textContent).toBe("18 new");
  });

  it("waits for the lines, says so when there are none, and lets the player write meanwhile", () => {
    const { rerender } = render(feed({ lines: null }));
    expect(screen.queryByText(words.empty)).toBeNull();
    type("first");
    rerender(feed({ lines: [], readSeq: 0 }));
    expect(screen.getByText(words.empty)).toBeTruthy();
    rerender(feed({ lines: [line(1)], readSeq: 0 }));
    expect(screen.queryByText(words.empty)).toBeNull();
    expect(field().value).toBe("first");
  });

  it("keeps its place until it is on the screen", () => {
    resizeTo(0);
    render(feed({ readSeq: 10 }));
    expect(onRead).not.toHaveBeenCalled();
    resizeTo(VIEW);
    expect(inView()[0]).toBe(11);
  });

  it("opens another talk at its own place", () => {
    const { rerender } = render(feed({ readSeq: 10 }));
    type("for one");
    rerender(feed({ talk: "team 2", readSeq: 20 }));
    expect(over(21)).toEqual(["New"]);
    expect(inView()[0]).toBe(21);
    expect(field().value).toBe("");
  });
});

describe("where the reader is, when something comes", () => {
  const all = linesTo(40);
  const with41 = [...all, line(41)];

  it("follows the talk at its end", () => {
    const { rerender } = render(feed({ lines: all }));
    rerender(feed({ lines: with41 }));
    expect(inView().at(-1)).toBe(41);
    expect(pill()).toBeNull();
    expect(screen.queryByText("New")).toBeNull();
  });

  it("stays above it, and is told how many came: a press leads there", async () => {
    const { rerender } = render(feed({ lines: all }));
    scrollTo(500);
    const before = inView();
    rerender(feed({ lines: with41 }));
    rerender(feed({ lines: [...with41, line(42)] }));
    expect(inView()).toEqual(before);
    expect(over(41)).toEqual(["New"]);
    expect(pill()!.textContent).toBe("2 new");
    await press(pill()!);
    expect(inView().at(-1)).toBe(42);
    expect(pill()).toBeNull();
    // At the end again, it goes on with the talk, and "New" is where the reader had stopped.
    rerender(feed({ lines: [...with41, line(42), line(43)] }));
    expect(inView().at(-1)).toBe(43);
    expect(over(41)).toEqual(["New"]);
  });

  it("does not leave the keyboard nowhere when the button that leads there goes", async () => {
    render(feed({ readSeq: 10 }));
    pill()!.focus();
    await press(pill()!);
    expect(document.activeElement).toBe(feedOf());
    cleanup();
    render(feed({ readSeq: 10 }));
    field().focus();
    await press(pill()!);
    expect(document.activeElement).toBe(field());
  });

  it("counts down as the reader goes on, and never up again", () => {
    render(feed({ readSeq: 10 }));
    scrollTo(1_020);
    expect(pill()!.textContent).toBe("11 new");
    scrollTo(600);
    expect(pill()!.textContent).toBe("11 new");
    scrollTo(10_000);
    expect(pill()).toBeNull();
  });

  it("keeps its line when the oldest ones go, and when that one goes, the next", () => {
    const { rerender } = render(feed({ lines: all }));
    scrollTo(1_030);
    const [first, before] = [inView()[0], row(25).offsetTop - feedOf().scrollTop];
    rerender(feed({ lines: with41.slice(10) }));
    expect(inView()[0]).toBe(first);
    expect(row(25).offsetTop - feedOf().scrollTop).toBe(before);
    rerender(feed({ lines: with41.slice(30) }));
    expect(inView()[0]).toBe(31);
  });

  it("goes to the end with what the reader sends, but not with what happens to them", async () => {
    const { rerender } = render(feed({ lines: all }));
    scrollTo(500);
    rerender(feed({ lines: [...all, line(41, { who: ME, text: null })] }));
    expect(inView()).not.toContain(41);
    expect(pill()).toBeNull();
    type("hello");
    await submit();
    rerender(feed({ lines: [...all, line(41, { who: ME, text: null }), line(42, { who: ME })] }));
    expect(inView().at(-1)).toBe(42);
  });

  it("waits at the first line that came while nobody looked at the page", () => {
    const { rerender } = render(feed({ lines: all }));
    look("hidden");
    rerender(feed({ lines: with41 }));
    rerender(feed({ lines: linesTo(60) }));
    expect(over(41)).toEqual(["New"]);
    expect(inView()[0]).toBe(41);
    expect(onRead).not.toHaveBeenCalled();
    look("visible");
    expect(pill()!.textContent).toBe("11 new");
    expect(onRead.mock.calls).toEqual([[49]]);
  });

  it("stays at the end when only something of the reader's own came meanwhile", () => {
    const { rerender } = render(feed({ lines: all, readSeq: 10 }));
    scrollTo(10_000);
    look("hidden");
    rerender(feed({ lines: [...all, line(41, { who: ME })] }));
    expect(over(11)).toEqual(["New"]);
    expect(inView().at(-1)).toBe(41);
  });

  it("is not told as read, nor moved, while the talk is not on the screen", () => {
    const { rerender } = render(feed({ lines: all }));
    resizeTo(0);
    rerender(feed({ lines: linesTo(60) }));
    look("visible");
    expect(onRead).not.toHaveBeenCalled();
    resizeTo(VIEW);
    expect(inView()[0]).toBe(41);
    expect(onRead.mock.calls).toEqual([[49]]);
  });

  it("stays at the end, or at its line, when a phone's keyboard makes the view lower", () => {
    render(feed({ lines: all }));
    resizeTo(200);
    expect(inView()).toEqual([37, 38, 39, 40]);
    resizeTo(VIEW);
    scrollTo(1_030);
    const [first] = inView();
    resizeTo(200);
    expect(inView()[0]).toBe(first);
  });

  it("stays at the very beginning when a narrower window makes the lines higher", () => {
    render(feed());
    scrollTo(0);
    grow(5, 100);
    resizeTo(400);
    expect(feedOf().scrollTop).toBe(0);
  });

  it("does not touch the scroll when a line comes below: a finger may be moving it", () => {
    const { rerender } = render(feed({ lines: all }));
    scrollTo(500);
    const before = scrolls();
    rerender(feed({ lines: with41 }));
    expect(scrolls()).toBe(before);
  });

  it("does not draw the lines anew that are there", () => {
    const happened = linesTo(40, { text: null });
    const { rerender } = render(feed({ lines: happened }));
    expect(drawn).toHaveBeenCalledTimes(40);
    rerender(feed({ lines: [...happened, line(41, { text: null })] }));
    // Two that came one after another: the first stops being the newest.
    rerender(feed({ lines: [...happened, line(41, { text: null }), line(42, { text: null })] }));
    scrollTo(0);
    type("a");
    expect(drawn.mock.calls.slice(40).map(([seq]) => seq as number).filter((seq) => seq <= 40)).toEqual([]);
  });
});

describe("what has been read", () => {
  it("is told at once, then every two seconds at most, and the rest as the talk is closed", () => {
    const { rerender, unmount } = render(feed({ readSeq: 10 }));
    expect(onRead.mock.calls).toEqual([[19]]);
    scrollTo(700);
    scrollTo(900);
    expect(onRead).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(2_000));
    expect(onRead.mock.calls).toEqual([[19], [27]]);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(onRead).toHaveBeenCalledTimes(2);
    scrollTo(1_000);
    scrollTo(10_000);
    rerender(feed({ lines: [...linesTo(40), line(41, { who: ME })], readSeq: 10 }));
    expect(onRead.mock.calls.slice(2)).toEqual([[29]]);
    unmount();
    expect(onRead.mock.calls.slice(3)).toEqual([[40]]);
  });

  it("is told to whoever asks for it now", () => {
    const later = vi.fn();
    const { rerender } = render(feed({ readSeq: 10 }));
    rerender(feed({ readSeq: 10, onRead: later }));
    scrollTo(10_000);
    act(() => void vi.advanceTimersByTime(2_000));
    expect(later.mock.calls).toEqual([[40]]);
  });

  it("holds what this page can not draw, once the end is seen: the server counts it", () => {
    render(feed({ lines: [...linesTo(40), line(41, { who: "later", text: null })] }));
    expect(onRead.mock.calls).toEqual([[41]]);
  });
});

describe("the sign that translates", () => {
  it("stands beside the words of somebody else, not beside one's own, emoji alone or what happened", () => {
    render(feed({ lines: [line(1), line(2, { who: ME }), line(3, { text: "👍 🎲" }), line(4, { text: null }), line(5, { who: "" })] }));
    expect([1, 2, 3, 4, 5].filter((seq) => icon(seq) !== null)).toEqual([1, 5]);
    expect(row(5).textContent).toContain(words.gone);
  });

  it("is not there when nothing can be translated", () => {
    render(feed({ view: { ...view, translate: null } }));
    expect(screen.queryAllByRole("button", { name: labels.mpTranslateMessage })).toEqual([]);
  });

  it("shows the translation at the first press, the original at the next, and asks once", async () => {
    let answer: (text: string) => void = () => undefined;
    translate.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    render(feed({ lines: linesTo(3) }));
    await press(icon(2)!);
    expect(icon(2)!.getAttribute("aria-busy")).toBe("true");
    await press(icon(2)!);
    await act(async () => answer("rinda 2"));
    expect(translate.mock.calls.map(([one]) => one.seq)).toEqual([2]);
    expect(icon(2)!.getAttribute("aria-pressed")).toBe("true");
    expect(row(2).textContent).toContain("line 2rinda 2");
    expect(row(1).textContent + row(3).textContent!).not.toContain("rinda");
    await press(icon(2)!);
    expect(icon(2)!.getAttribute("aria-pressed")).toBe("false");
    expect(row(2).textContent).not.toContain("rinda 2");
    await press(icon(2)!);
    expect(row(2).textContent).toContain("rinda 2");
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("says beside this line that it failed, and can be pressed again", async () => {
    translate.mockResolvedValueOnce(null).mockResolvedValueOnce("rinda 2");
    render(feed({ lines: linesTo(3) }));
    await press(icon(2)!);
    expect(row(2).textContent).toContain(labels.mpTranslationFailed);
    expect(icon(2)!.getAttribute("aria-pressed")).toBe("false");
    await press(icon(2)!);
    expect(row(2).textContent).not.toContain(labels.mpTranslationFailed);
    expect(row(2).textContent).toContain("rinda 2");
  });

  it("brings the whole translation into view, and moves nothing when it is there already", async () => {
    translate.mockImplementation(async ({ seq }) => {
      grow(seq, 40);
      return "tulkojums";
    });
    render(feed());
    const { scrollTop } = feedOf();
    await press(icon(35)!);
    expect(feedOf().scrollTop).toBe(scrollTop);
    scrollTo(10_000);
    await press(icon(40)!);
    expect(inView().at(-1)).toBe(40);
    // One that is higher than the view is read from its beginning.
    translate.mockImplementation(async ({ seq }) => {
      grow(seq, 600);
      return "tulkojums";
    });
    scrollTo(1_030);
    await press(icon(28)!);
    expect(feedOf().scrollTop).toBe(row(28).offsetTop);
  });
});

describe("a message with more to it than words", () => {
  it("has them after the name, before the words and at its end, and is translated like any other", async () => {
    translate.mockResolvedValue("istabai");
    const said = (one: Line) => ({ ...view.said(one)!, after: "asks for", before: <b>1,000</b>, answer: <button type="button">Give</button> });
    render(feed({ lines: [line(1, { text: "for a room" }), line(2, { who: ME, text: "me too" })], view: { ...view, said } }));
    expect(row(1).textContent).toMatch(/^Annaasks for12:001,000for a room/u);
    await press(icon(1)!);
    expect(row(1).textContent).toContain("istabai");
    expect(icon(2)).toBeNull();
    expect([1, 2].map((seq) => within(row(seq)).getAllByRole("button", { name: "Give" }).length)).toEqual([1, 1]);
  });
});

describe("days", () => {
  it("stand over the first line of each, in words of the reader's language", () => {
    const lines = [line(1, { at: NOON - 400 * DAY }), line(2, { at: NOON - 5 * DAY }), line(3, { at: NOON - DAY }), line(4, { at: NOON - DAY + 1 }), line(5)];
    const { unmount } = render(feed({ lines, readSeq: 4 }));
    expect([1, 2, 3, 4, 5].map(over)).toEqual([["24 November 2025"], ["24 December"], ["Yesterday"], [], ["New", "Today"]]);
    unmount();
    render(feed({ lines, readSeq: 5, locale: "lv" }));
    expect([2, 3, 5].map(over)).toEqual([["24. decembris"], ["Vakar"], ["Šodien"]]);
  });

  it("change at midnight while the talk is open", () => {
    render(feed({ lines: [line(1)] }));
    act(() => void vi.advanceTimersByTime(DAY / 2));
    expect(over(1)).toEqual(["Yesterday"]);
    act(() => void vi.advanceTimersByTime(DAY));
    expect(over(1)).toEqual(["29 December"]);
  });
});

describe("the field", () => {
  it("sends what was written, trimmed, and is empty again at once", async () => {
    render(feed());
    type("   ");
    await submit();
    expect(send).not.toHaveBeenCalled();
    type("  hello ");
    await submit();
    expect(send.mock.calls).toEqual([["hello"]]);
    expect(field().value).toBe("");
  });

  it("gives back what did not go, before what was written since, and says why until one writes on", async () => {
    let answer: (why: string | null) => void = () => undefined;
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(feed());
    type("hello");
    await submit();
    type("again");
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => answer("Too fast"));
    expect(field().value).toBe("hello again");
    expect(screen.getByRole("alert").textContent).toBe("Too fast");
    type("hello again!");
    expect(screen.queryByRole("alert")).toBeNull();
    await submit();
    expect(send.mock.calls.at(-1)).toEqual(["hello again!"]);
  });

  it("keeps what one has begun to write until it is sent, and the page is not loaded anew meanwhile", async () => {
    const isHeld = (): boolean => !reloadGate.isOpen();
    reloadGate.setPlace("free");
    const { unmount } = render(feed());
    expect(isHeld()).toBe(false);
    type("half a");
    expect(isHeld()).toBe(true);
    unmount();
    expect(isHeld()).toBe(false);
    render(feed());
    expect(field().value).toBe("half a");
    await submit();
    expect(isHeld()).toBe(false);
    cleanup();
    render(feed());
    expect(field().value).toBe("");
  });

  it("keeps what did not go also when the talk was closed before the answer", async () => {
    let answer: (why: string | null) => void = () => undefined;
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { unmount } = render(feed());
    type("hello");
    await submit();
    unmount();
    await act(async () => answer("No connection"));
    render(feed());
    expect(field().value).toBe("hello");
  });

  it("has the focus again after the button was pressed by the keyboard", async () => {
    render(feed());
    type("hello");
    const button = screen.getByRole("button", { name: labels.mpSend });
    button.focus();
    await press(button);
    expect(send).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field());
  });

  it("stands over a phone's keyboard, and not over what two fingers have enlarged", () => {
    const seen = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", seen);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ bottom: 790 } as DOMRect);
    render(feed());
    const kept = (more: Partial<typeof seen>, event = "resize"): string => {
      Object.assign(seen, more);
      seen.dispatchEvent(new Event(event));
      return document.querySelector<HTMLElement>(".talk")!.style.paddingBottom;
    };
    expect(kept({})).toBe("");
    expect(kept({ height: 500 })).toBe("298px");
    expect(kept({ offsetTop: 100 }, "scroll")).toBe("198px");
    expect(kept({ scale: 1.6 })).toBe("");
    expect(kept({ height: 800, offsetTop: 0, scale: 1 })).toBe("");
  });
});
