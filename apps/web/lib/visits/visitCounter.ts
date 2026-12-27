import type { CountedGame, VisitLanding, VisitReport, VisitSource } from "@domino-poker/shared";

/**
 * How far a visit comes, told to the server as numbers (`POST /stats/visit`). A visit is one tab:
 * the tab keeps where the visit came from, the page it began on and the steps already told, and
 * forgets them when it is closed. No name or number of the visitor is made, kept or sent.
 *
 * No network and no `window` here: `countVisits.ts` gives them.
 */

type Step = VisitReport["step"];

/** What the tab keeps. */
interface Visit {
  readonly source: VisitSource;
  readonly landing: VisitLanding;
  readonly told: readonly Step[];
}

export interface VisitCounterOptions {
  readonly send: (report: VisitReport) => void;
  /** Lasts as long as the tab. */
  readonly storage: { readonly read: () => string | null; readonly write: (text: string) => void };
  /** The page before this one, and this site's host. */
  readonly from: () => { readonly referrer: string; readonly host: string };
}

export interface VisitCounter {
  /** A page opened: the visit begins with the first one, and the game is reached with `game`. */
  readonly arrive: (page: VisitLanding) => void;
  /** Tells nothing before `arrive`. */
  readonly game: (step: "start" | "finish", game: CountedGame) => void;
}

export function createVisitCounter({ send, storage, from }: VisitCounterOptions): VisitCounter {
  let visit: Visit | null = null;

  /** Marks the step in the tab; whether this was the visit's first of its kind. */
  const mark = (now: Visit, step: Step): boolean => {
    if (now.told.includes(step)) return false;
    visit = { ...now, told: [...now.told, step] };
    storage.write(JSON.stringify(visit));
    return true;
  };

  return {
    arrive: (page) => {
      const { referrer, host } = from();
      const { source, landing } = (visit = visit ?? readVisit(storage.read()) ?? { source: sourceOf(referrer, host), landing: page, told: [] });
      if (mark(visit, "visit")) send({ step: "visit", source, landing });
      if (page === "game" && mark(visit, "open")) send({ step: "open", source, landing });
    },
    game: (step, game) => {
      if (visit === null) return;
      const { source, landing } = visit;
      send({ step, source, landing, game, first: mark(visit, step) });
    }
  };
}

/** What an earlier page of the tab wrote; `null` when there is none, or it is not a visit. */
function readVisit(text: string | null): Visit | null {
  if (text === null) return null;
  try {
    const kept = JSON.parse(text) as Partial<Visit> | null;
    return typeof kept?.source === "string" && typeof kept.landing === "string" && Array.isArray(kept.told) ? (kept as Visit) : null;
  } catch {
    return null;
  }
}

/** Google's site of any country, and its app on Android. */
const GOOGLE = /^(?:www\.)?google\.(?:com?\.)?[a-z]{2,3}$|^com\.google\.android\.googlequicksearchbox$/u;
const SEARCH = /(?:^|\.)(?:bing|duckduckgo|yahoo|ecosia|yandex|brave|startpage|qwant|baidu|naver|seznam)\.[a-z.]+$/u;
const PAGAT = /(?:^|\.)pagat\.com$/u;
/** The pages of the links players send each other (`app/(link)/`): they count no visit, and are gone in a moment. */
const FRIENDS_LINK = /^\/[ij](?:\/|$)/u;

/** The address itself stays in the browser: only its kind is told. */
export function sourceOf(referrer: string, ownHost: string): VisitSource {
  const { hostname: host, pathname } = addressOf(referrer);
  if (host === "") return "direct";
  if (host === ownHost) return FRIENDS_LINK.test(pathname) ? "friend" : "direct";
  if (GOOGLE.test(host)) return "google";
  if (PAGAT.test(host)) return "pagat";
  return SEARCH.test(host) ? "search" : "site";
}

function addressOf(text: string): Pick<URL, "hostname" | "pathname"> {
  try {
    return new URL(text);
  } catch {
    return { hostname: "", pathname: "" };
  }
}
