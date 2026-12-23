import { drawAll, makeWith, stepParticle, type Make, type Mark, type Particle, type Pen, type Random } from "./particles";

/** Everything an effect has in the air: what flies, what lights up in place, and what is still to come. It has a clock of its own, in milliseconds. */
export class Air {
  readonly make: Make;
  private queue: readonly { readonly at: number; readonly act: () => void }[] = [];
  private particles: readonly Particle[] = [];
  private marks: readonly Mark[] = [];
  private time = 0;

  constructor(random: Random) {
    this.make = makeWith(random);
  }

  get clock(): number {
    return this.time;
  }

  get isEmpty(): boolean {
    return this.particles.length + this.marks.length + this.queue.length === 0;
  }

  later(ms: number, act: () => void): void {
    this.queue = [...this.queue, { at: this.time + ms, act }];
  }

  /** What was still to come comes no more. */
  callOff(): void {
    this.queue = [];
  }

  mark(mark: Mark): void {
    this.marks = [...this.marks, mark];
  }

  scatter(count: number, make: () => Particle): void {
    this.particles = [...this.particles, ...Array.from({ length: Math.round(count) }, make)];
  }

  step(ms: number): void {
    this.time += ms;
    const due = this.queue.filter(({ at }) => at <= this.time);
    if (due.length > 0) this.queue = this.queue.filter(({ at }) => at > this.time);
    for (const { act } of due) act();
    const dt = ms / 1000;
    for (const particle of this.particles) stepParticle(particle, dt);
    for (const mark of this.marks) mark.age += dt;
    this.particles = this.particles.filter(({ age, life }) => age < life);
    this.marks = this.marks.filter(({ age, life }) => age < life);
  }

  draw(pen: Pen): void {
    drawAll(pen, this.marks, this.particles);
  }
}
