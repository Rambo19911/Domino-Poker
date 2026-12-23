import { Mover } from "./mover";

/** How long a tile takes to turn over. */
const TURN_MS = 360;
/** On a phone no back lay there before: it comes first. */
const COMES_MS = 200;
/** On its edge a tile is still this much of its width. */
const EDGE = 0.03;

/**
 * A tile that Lightning turns up. The table shows it open from the strike on, so that
 * nobody has to wait for the effect to know it; this covers it until the arc is there,
 * and then turns it over. The player's own tile is open to them anyway: only its light
 * waits. Without the effect, or when that ends early, it is what the table shows.
 */
export class TurnedTile {
  private readonly sides: Mover | null;
  private age = 0;
  /** How far into its turn it is; null before it. */
  private turning: number | null = null;
  private done = false;

  /** `element`: what the table marks with `data-revealed`. */
  constructor(private readonly element: HTMLElement) {
    const sides = element.querySelector<HTMLElement>(".revealedSides");
    this.sides = sides === null ? null : new Mover(sides, { x: 0, y: 0 });
  }

  get isTurning(): boolean {
    return this.turning !== null && !this.done;
  }

  turn(): void {
    this.turning ??= 0;
  }

  step(ms: number): void {
    this.age += ms;
    if (this.turning !== null) this.turning += ms;
  }

  draw(): void {
    if (this.done) return;
    const part = this.turning === null ? 0 : this.sides === null ? 1 : Math.min(1, this.turning / TURN_MS);
    if (part === 1) return this.putBack();
    this.element.dataset.turn = part < 0.5 ? "back" : "face";
    this.sides?.set("scale", `${Math.max(EDGE, Math.abs(Math.cos(Math.PI * part))).toFixed(3)} 1`);
    if (this.element.matches(".onPhone")) this.sides?.set("opacity", Math.min(1, this.age / COMES_MS).toFixed(2));
  }

  /** It lies open, as the table drew it. */
  putBack(): void {
    this.done = true;
    delete this.element.dataset.turn;
    this.sides?.putBack();
  }
}
