import { apply, type Motion, type Point } from "./geometry";

type Property = "translate" | "rotate" | "scale" | "filter" | "will-change" | "z-index" | "opacity" | "background-color";

/**
 * Moves one element of a table without a trace. It uses the properties of its own
 * that CSS has for a shift, a turn and a size, so the `transform` the table or its
 * animations give the element stays, and stays theirs.
 */
export class Mover {
  /** The point the element turns and grows about, before the element is moved, in the stage's pixels. */
  private readonly origin: Point;
  private readonly before = new Map<Property, string>();
  private readonly hadStyle: boolean;

  /** `centre`: the middle of the element as it lies, in the stage's pixels. */
  constructor(
    readonly element: HTMLElement,
    readonly centre: Point
  ) {
    this.hadStyle = element.hasAttribute("style");
    this.origin = originOf(element, centre);
  }

  /** `motion`: of the stage's whole plane, with this element on it. */
  move(motion: Motion): void {
    const { x, y } = apply(motion, this.origin);
    this.set("will-change", "transform");
    this.set("translate", `${round(x - this.origin.x)}px ${round(y - this.origin.y)}px`);
    this.set("rotate", `${round(motion.turn)}deg`);
    this.set("scale", String(round(motion.scale)));
  }

  set(property: Property, value: string): void {
    const { style } = this.element;
    if (!this.before.has(property)) this.before.set(property, style.getPropertyValue(property));
    if (style.getPropertyValue(property) !== value) style.setProperty(property, value);
  }

  /** The element is as the table drew it. */
  putBack(): void {
    for (const [property, value] of this.before) {
      if (value === "") this.element.style.removeProperty(property);
      else this.element.style.setProperty(property, value);
    }
    this.before.clear();
    if (!this.hadStyle && this.element.getAttribute("style") === "") this.element.removeAttribute("style");
  }
}

const round = (value: number): number => Math.round(value * 1e4) / 1e4;

/** An element that has a `transform` of its own is seen elsewhere than where that is counted from. */
function originOf(element: HTMLElement, centre: Point): Point {
  const { transform, transformOrigin } = getComputedStyle(element);
  if (transform === "" || transform === "none") return centre;
  const { a, b, c, d, e, f } = new DOMMatrix(transform);
  const [left = 0, top = 0] = transformOrigin.split(" ").map(Number.parseFloat);
  const [x, y] = [element.offsetWidth / 2 - left, element.offsetHeight / 2 - top];
  return { x: centre.x - (a * x + c * y + e), y: centre.y - (b * x + d * y + f) };
}
