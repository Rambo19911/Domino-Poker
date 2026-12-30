/** What was set in motion, and has not been called off. */
export interface Moved {
  readonly element: Element;
  readonly lasts: number;
  readonly delay: number;
  readonly endless: boolean;
  readonly frames: readonly Record<string, unknown>[];
  /** It has come to its end. */
  readonly end: () => void;
}
let all: Moved[] = [];
export const moving = (): readonly Moved[] => all;

/** From now on the page can move: it has no screen, and only remembers what was to move. Until `moveNothing`. */
export function letMove(): void {
  all = [];
  Element.prototype.animate = function animate(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    let end = (): void => undefined;
    const finished = new Promise<void>((resolve) => void (end = resolve));
    const delay = Number(options.delay ?? 0);
    const one: Moved = { element: this, end, delay, lasts: delay + Number(options.duration), endless: options.iterations === Infinity, frames: frames as Record<string, unknown>[] };
    all.push(one);
    const stop = (): void => void (all = all.filter((each) => each !== one));
    return { cancel: stop, finish: stop, finished } as unknown as Animation;
  } as typeof Element.prototype.animate;
  Element.prototype.getAnimations = function getAnimations(this: Element) {
    return all.filter(({ element }) => this.contains(element)).map((one) => ({ cancel: () => void (all = all.filter((each) => each !== one)), finish: () => undefined, effect: null })) as unknown as Animation[];
  };
}

export function moveNothing(): void {
  all = [];
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
}
