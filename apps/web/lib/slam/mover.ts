import { apply, type Motion, type Point } from "./geometry";
import { laidAt, type Place } from "./tableTiles";

type Property = "translate" | "rotate" | "scale" | "filter" | "will-change" | "z-index" | "opacity" | "background-color";

/** Whole pixels are rounded: a table that lays a tile elsewhere lays it farther than this. */
const SAME = 1.5;
const STILL: Point = { x: 0, y: 0 };

/**
 * Moves one element of a table without a trace. It uses the properties of its own
 * that CSS has for a shift, a turn and a size, so the `transform` the table or its
 * animations give the element stays, and stays theirs.
 */
export class Mover {
  /** The point the element turns and grows about, before the element is moved, in the stage's pixels. */
  private origin: Point;
  private laid: Place;
  private middle: Point;
  private readonly before = new Map<Property, string>();
  private readonly hadStyle: boolean;

  /** `centre`: the middle of the element as it lies, in the stage's pixels. */
  constructor(
    readonly element: HTMLElement,
    centre: Point
  ) {
    this.middle = centre;
    this.laid = laidAt(element);
    this.hadStyle = element.hasAttribute("style");
    this.origin = originOf(element, centre);
  }

  get centre(): Point {
    return this.middle;
  }

  /** How far the table has laid the element elsewhere since it was last asked; it is moved from there now. Null: it is gone, or has another size or turn. */
  follow(): Point | null {
    if (!this.element.isConnected) return null;
    const { laid } = this;
    const now = laidAt(this.element);
    if (Math.abs(now.width - laid.width) > SAME || Math.abs(now.height - laid.height) > SAME) return null;
    const by = { x: now.centre.x - laid.centre.x, y: now.centre.y - laid.centre.y };
    if (Math.hypot(by.x, by.y) <= SAME) return STILL;
    this.laid = now;
    this.middle = plus(this.middle, by);
    this.origin = plus(this.origin, by);
    return by;
  }

  /** `motion`: of the stage's whole plane, with this element on it. */
  move(motion: Motion): void {
    const { x, y } = apply(motion, this.origin);
    // For the styles: a rule that looks into `style` for it is asked again with every change of any style on the page.
    this.element.dataset.thrown = "";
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
    delete this.element.dataset.thrown;
    if (!this.hadStyle && this.element.getAttribute("style") === "") this.element.removeAttribute("style");
  }
}

const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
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
