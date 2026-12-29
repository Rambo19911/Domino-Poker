import { vi } from "vitest";

/** A page without a screen, on which things fly: where the middle of each part lies the test says, and what is asked to move is written down here. */

export interface Move {
  readonly element: Element;
  readonly frames: readonly Keyframe[];
  readonly delay: number;
  readonly duration: number;
}
export const moves: Move[] = [];
const cancelled = vi.fn();
/** So many of the moves were taken back. */
export const takenBack = (): number => cancelled.mock.calls.length;

const PLACE = { width: 100, height: 40 };
type At = readonly [x: number, y: number];
const written = (part: Element): At | undefined => part.getAttribute("data-at")?.split(",").map(Number) as unknown as At | undefined;

/** `placeOf`: undefined for what is not on the screen; else it is written on the part itself, `data-at="x,y"`. */
export function stubMoves(placeOf: (part: Element) => At | undefined = written): void {
  moves.length = 0;
  cancelled.mockReset();
  Object.assign(Element.prototype, {
    animate(this: Element, frames: readonly Keyframe[], { delay = 0, duration }: { readonly delay?: number; readonly duration: number }) {
      moves.push({ element: this, frames, delay, duration });
      return { cancel: cancelled };
    }
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const at = placeOf(this);
    return at === undefined ? new DOMRect(0, 0, 0, 0) : new DOMRect(at[0] - PLACE.width / 2, at[1] - PLACE.height / 2, PLACE.width, PLACE.height);
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
}

export function forgetMoves(): void {
  Reflect.deleteProperty(Element.prototype, "animate");
}

export const wantMotion = (isWanted: boolean): void => void vi.stubGlobal("matchMedia", () => ({ matches: !isWanted, addEventListener: () => undefined, removeEventListener: () => undefined }));

/** What is in the air now. */
export const inAir = (): readonly Element[] => [...document.querySelectorAll(".flights > *")];
export const movesInAir = (): readonly Move[] => moves.filter(({ element }) => element.isConnected && element.matches(".flights > *"));

export function hidePage(isHidden: boolean): void {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => isHidden });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (isHidden ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Where a move is at each of its frames, from the first to the last. */
export const wayOf = ({ frames }: Move): readonly { readonly x: number; readonly y: number }[] =>
  frames.map(({ transform }) => {
    const [x, y] = /^translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0(?:px)?\)/u.exec(String(transform))!.slice(1).map(Number);
    return { x: x!, y: y! };
  });
