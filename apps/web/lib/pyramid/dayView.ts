import type { PyramidDay, PyramidRow } from "@domino-poker/shared";

import type { SavedGame } from "./saved";
import type { PyramidTexts } from "./texts";
import type { PyramidData } from "./usePyramidDay";

/** How far the player is with the day's pyramid. */
export type Standing =
  /** Not opened, or not known yet. */
  | { readonly kind: "new" }
  | { readonly kind: "open" }
  | {
      readonly kind: "cleared";
      readonly parks: number;
      /** Parks above the par. */
      readonly over: number;
      readonly timeMs: number;
      /** On the day's list; `null`: a guest is not on it. */
      readonly place: number | null;
    };

export function standingOf(data: PyramidData): Standing {
  if (data.status !== "ready") return { kind: "new" };
  const { day, guestGame } = data;
  const result = resultOf(day.run, guestGame);
  if (result === null) return { kind: day.run === null && guestGame === null ? "new" : "open" };
  const { parks, timeMs, place } = result;
  return { kind: "cleared", parks, over: parks - day.par, timeMs, place };
}

function resultOf(run: PyramidDay["run"], guestGame: SavedGame | null): Pick<Extract<Standing, { kind: "cleared" }>, "parks" | "timeMs" | "place"> | null {
  if (run?.status === "cleared") return run;
  return guestGame?.result === undefined ? null : { ...guestGame.result, place: null };
}

/** What stands with the pyramid's circle in the lobby. */
export interface CircleWords {
  /** Under the circle on the wheel. */
  readonly wheel: string;
  /** Under the small plate of a phone. */
  readonly plate: string;
  /** What the circle is called when read aloud. */
  readonly spoken: string;
}

/** `name`: the feature's, which stands there until the day's pyramid is opened. */
export function circleWords(standing: Standing, name: string, t: PyramidTexts): CircleWords {
  if (standing.kind === "new") return { wheel: name, plate: name, spoken: name };
  const [wheel, plate] =
    standing.kind === "open"
      ? [t("stateOpen"), t("stateOpen")]
      : [standing.over === 0 ? t("stateOnPar") : t("stateOver", { over: standing.over }), t("stateCleared")];
  return { wheel, plate, spoken: t("spoken", { state: wheel }) };
}

/** How good a result is. `over`: its parks above the par. */
export function parWords(over: number, t: PyramidTexts): string {
  return over === 0 ? t("onPar") : t("overPar", { over });
}

/** The line under the word "Cleared": how good it was, and for an account its place. */
export function clearedLine({ over, place }: Extract<Standing, { kind: "cleared" }>, t: PyramidTexts): string {
  const result = parWords(over, t);
  return place === null ? result : `${result} ${t("yourPlace", { place })}`;
}

const LIST_LENGTH = 10;

/** The best of the day; who is not among the first ten stands in the tenth's place, with their own number. */
export function bestRows({ top, me }: PyramidDay): readonly PyramidRow[] {
  return me === null ? top : [...top.slice(0, LIST_LENGTH - 1), me];
}
