import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/**
 * The sizes a browser would give the feed of a talk: happy-dom lays nothing out. Every line is as high as another, the
 * words between them are lower, and the feed scrolls no further than it has something to show.
 */
export const LINE = 50;
export const BETWEEN = 20;
/** The view: ten lines. */
export const VIEW = 500;

const sizes = { view: VIEW, grown: new Map<number, number>() };
const scrolled = new WeakMap<Element, number>();
let sets = 0;
const watched = new Map<Element, Set<ResizeObserverCallback>>();

const isFeed = (part: Element): boolean => part.getAttribute("role") === "log";
const heightOf = (part: Element): number => {
  const seq = part.getAttribute("data-seq");
  return seq === null ? BETWEEN : LINE + (sizes.grown.get(Number(seq)) ?? 0);
};
const rows = (feed: Element): readonly Element[] => [...feed.querySelectorAll("ol > li")];
const total = (feed: Element): number => rows(feed).reduce((sum, row) => sum + heightOf(row), 0);
const furthest = (feed: Element): number => Math.max(0, total(feed) - sizes.view);

export function layOut(): void {
  sizes.view = VIEW;
  sizes.grown.clear();
  watched.clear();
  const measured = (name: string, of: (part: HTMLElement) => number): void => {
    vi.spyOn(HTMLElement.prototype, name as "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return of(this);
    });
  };
  measured("offsetHeight", heightOf);
  measured("offsetTop", (part) => {
    const all = rows(feedOf());
    return all.slice(0, all.indexOf(part)).reduce((sum, row) => sum + heightOf(row), 0);
  });
  measured("clientHeight", (part) => (isFeed(part) ? sizes.view : 0));
  measured("scrollHeight", (part) => (isFeed(part) ? Math.max(sizes.view, total(part)) : 0));
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
    return Math.min(scrolled.get(this) ?? 0, furthest(this));
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, to: number) {
    sets += 1;
    scrolled.set(this, Math.min(Math.max(0, to), furthest(this)));
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly tell: ResizeObserverCallback) {}
      observe(part: Element): void {
        watched.set(part, (watched.get(part) ?? new Set()).add(this.tell));
      }
      unobserve(): void {}
      disconnect(): void {
        for (const tells of watched.values()) tells.delete(this.tell);
      }
    }
  );
}

/** How often something has set the scroll. */
export const scrolls = (): number => sets;

export const feedOf = (): HTMLElement => document.querySelector<HTMLElement>("[role=log]")!;

/** The reader scrolls. */
export function scrollTo(top: number): void {
  act(() => {
    feedOf().scrollTop = top;
    fireEvent.scroll(feedOf());
  });
}

/** The feed becomes higher or lower: a phone's keyboard came, or the feed was hidden (0) and is seen again. */
export function resizeTo(view: number): void {
  sizes.view = view;
  act(() => watched.get(feedOf())?.forEach((tell) => tell([], undefined as unknown as ResizeObserver)));
}

/** The next time this line is measured it is higher: what a translation does. */
export const grow = (seq: number, by: number): void => void sizes.grown.set(seq, by);

/** The numbers of the lines that are wholly in view. */
export function inView(): readonly number[] {
  const { scrollTop } = feedOf();
  return rows(feedOf()).flatMap((row) => {
    const top = (row as HTMLElement).offsetTop;
    const seq = row.getAttribute("data-seq");
    return seq !== null && top >= scrollTop && top + heightOf(row) <= scrollTop + sizes.view ? [Number(seq)] : [];
  });
}
