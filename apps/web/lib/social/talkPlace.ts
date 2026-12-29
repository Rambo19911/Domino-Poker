/**
 * Where a reader is in a talk, read from the feed and given back to it. The feed is what scrolls; its lines have their
 * numbers in `data-seq`, and what stands between them (a day, "New") has none.
 */
export type Place =
  | "end"
  /** The line "New" at the top, or the end where there is none. */
  | "news"
  /** This line at the top; `from`: how far its upper edge is from that of the view, nothing or less. */
  | { readonly seq: number; readonly from: number };

/** Whoever is as near to the end as this reads the end: half a line. */
const NEAR_END = 24;

/** From the last one up: most of what is asked is near the end. */
const linesUp = (feed: HTMLElement): readonly HTMLElement[] => [...feed.querySelectorAll<HTMLElement>("[data-seq]")].reverse();
const seqOf = (line: HTMLElement): number => Number(line.dataset.seq);

export function placeOf(feed: HTMLElement): Place {
  const { scrollTop, clientHeight, scrollHeight } = feed;
  if (scrollHeight - clientHeight - scrollTop <= NEAR_END) return "end";
  const lines = linesUp(feed);
  const line = lines.find((one) => one.offsetTop <= scrollTop) ?? lines.at(-1)!;
  return { seq: seqOf(line), from: line.offsetTop - scrollTop };
}

/** The feed while it is on the screen. While it is not, nothing in it is read, and it has no place to tell. */
export const shown = (feed: HTMLElement | null): HTMLElement | null => (feed !== null && feed.clientHeight > 0 ? feed : null);

/** Somebody can look at it. */
export const isSeen = (feed: HTMLElement | null): boolean => !document.hidden && shown(feed) !== null;

/**
 * Lines have come that the reader could not see. Who was at the end goes on at the first new one of them; and "New"
 * stands over that, unless there were others before them already (`firstNew` is undefined then: it stays where it is).
 */
export function afterMissed(place: Place, news: readonly number[], seen: number, before: number): { readonly place: Place; readonly firstNew: number | undefined } {
  const next = news.find((seq) => seq > seen);
  if (next === undefined) return { place, firstNew: undefined };
  return { place: place === "end" ? "news" : place, firstNew: next > before ? next : undefined };
}

/** What the stylesheet keeps free at the upper and the lower edge, where the lines fade (`scroll-padding`). */
function fades(feed: HTMLElement): { readonly top: number; readonly bottom: number } {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(feed);
  return { top: parseFloat(scrollPaddingTop) || 0, bottom: parseFloat(scrollPaddingBottom) || 0 };
}

/** The last line that can be read to its lower edge, and at the end the last one there is (`last`), drawn or not; 0: none. */
export function readTo(feed: HTMLElement, place: Place, last: number): number {
  if (place === "end") return last;
  const edge = feed.scrollTop + feed.clientHeight - fades(feed).bottom;
  const line = linesUp(feed).find((one) => one.offsetTop + one.offsetHeight <= edge);
  return line === undefined ? 0 : seqOf(line);
}

export function goTo(feed: HTMLElement, place: Place): void {
  const top = topOf(feed, place);
  // Set to where it is already, a scroll under a finger would stop.
  if (Math.abs(feed.scrollTop - top) >= 1) feed.scrollTop = top;
}

function topOf(feed: HTMLElement, place: Place): number {
  if (typeof place === "object") {
    // The oldest lines go in time: then the next one has the place.
    const line = linesUp(feed).filter((one) => seqOf(one) >= place.seq).at(-1);
    if (line !== undefined) return line.offsetTop - (seqOf(line) === place.seq ? place.from : fades(feed).top);
  }
  const news = place === "news" ? feed.querySelector<HTMLElement>("[data-news]") : null;
  return news === null ? feed.scrollHeight - feed.clientHeight : news.offsetTop - fades(feed).top;
}

/** A line has become higher: all of it is brought into view, but its beginning stays there. */
export function showWhole(feed: HTMLElement, line: HTMLElement): void {
  const below = line.offsetTop + line.offsetHeight + fades(feed).bottom - feed.scrollTop - feed.clientHeight;
  if (below > 0) feed.scrollTop += Math.min(below, Math.max(0, line.offsetTop - feed.scrollTop));
}
