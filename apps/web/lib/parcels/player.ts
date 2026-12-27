import type { EffectName } from "../audio/effectFiles";
import { soundEffects } from "../audio/soundEffects";
import { effectsAllowed } from "../effects/motion";
import { PHONE_PORTRAIT_QUERY } from "../mobileStage";
import type { Pen } from "../slam/particles";
import type { ParcelArt } from "./art";
import { after, dueAt, isMoving, rested, seenAgain, SETTLED_MS, type Course } from "./course";
import { ease, easeOut, part } from "./curves";
import { drawCoins, drawLight, drawOpen, drawShut, type Thrown } from "./draw";
import { coinsHome, throwCoins, throwSpecks } from "./flight";
import { arrivalPose, lifted, openingPose, openPose, REST, settlingPose, stirPose, wayBack, wayTo, type Pose, type Way } from "./pose";
import { ownSize, stageOf, standingAt, type Point, type Stage } from "./stage";
import { WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

export interface ParcelScreen {
  /** The parcel's place on the page. */
  readonly place: HTMLElement;
  /** What it is drawn on there, a little larger than the place. */
  readonly small: HTMLCanvasElement;
  /** What lies over the window while it opens, and the canvas in it. */
  readonly layer: HTMLElement;
  readonly air: HTMLCanvasElement;
  readonly purse: () => HTMLElement | null;
  /** The coins in it, as they are when its lid jumps. */
  readonly coins: () => number;
}

export interface ParcelTold {
  readonly onCourse: (is: Course["is"]) => void;
  /** Whether something is in it: it knocks until that is known. Undefined: there is, and nobody has to be asked. */
  readonly onPress: () => Promise<boolean> | undefined;
  /** Nothing came, and it stands in its place again. */
  readonly onSettled: () => void;
  /** The sum in its words, as it counts up. */
  readonly onSum: (coins: number) => void;
  readonly onOpened: () => void;
  /** How many of its coins are in the purse by now. */
  readonly onArrived: (coins: number) => void;
  readonly onGone: () => void;
}

/** A change that is noticed later than this happens now, so that a jammed page does not miss its beginning. */
const LONGEST_FRAME_MS = 50;
/** Who presses twice means the opening, and not already its end. */
const DOUBLE_PRESS_MS = 500;
/** The knocking sounds for this long, up to the moment the lid jumps. */
const CHARGE_MS = 640;
/** The first coin is about to fall into the purse. */
const PURSE_SOUND_MS = 520;
/** What is drawn round its place, in parts of its picture: it drops in from above, and its light reaches to the sides. */
const ROOM = { up: 2.4, down: 0.35, side: 1 };

const SOUNDS: Readonly<Record<ParcelKind, EffectName>> = { small: "parcelSmall", club: "parcelClub", casket: "parcelCasket", egg: "parcelEgg" };

/** How near the pointer is: it comes and goes softly. */
interface Nearness {
  readonly since: number;
  readonly from: number;
  readonly to: 0 | 1;
}
const nearAt = ({ since, from, to }: Nearness, now: number): number => {
  const near = to + (from - to) * Math.exp(-(now - since) / 70);
  return near < 0.01 ? 0 : near;
};

/**
 * Plays one parcel, on two canvases: a small one in its place, and one over the window, which is
 * there only while it opens. What comes when is the course's to say; this gives it the time and
 * draws. A picture is asked for only while something moves.
 */
export class ParcelPlayer {
  private course: Course = { is: "coming" };
  private art: ParcelArt | null = null;
  private near: Nearness = { since: 0, from: 0, to: 0 };
  private calm = false;
  private resting = false;
  private stage: Stage | null = null;
  private thrown: Thrown = { coins: [], specks: [] };
  private counted = -1;
  private arrived = 0;
  private frame: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sound: ReturnType<typeof setTimeout> | undefined;
  private readonly smallPen: Pen | null;
  private readonly airPen: Pen | null;

  constructor(
    private readonly kind: ParcelKind,
    private readonly screen: ParcelScreen,
    private readonly told: ParcelTold
  ) {
    this.smallPen = screen.small.getContext("2d");
    this.airPen = screen.air.getContext("2d");
  }

  /** Its pictures, or the same in the colours of another look. With the first ones it comes. */
  wear(art: ParcelArt): void {
    this.art = art;
    if (this.course.is === "coming") {
      this.enter({ is: "arriving", since: performance.now() });
      if (this.resting) this.enter(rested(this.course, performance.now()));
      this.measure();
    }
    this.goOn();
  }

  press(): void {
    if (this.course.is !== "waiting" && this.course.is !== "stirring" && this.course.is !== "arriving") return;
    this.enter({ is: "opening", since: performance.now(), answer: null });
    const asked = this.told.onPress();
    if (asked === undefined) this.answered(true);
    else void asked.then((comes) => this.answered(comes), () => this.answered(false));
    this.goOn();
  }

  private answered(comes: boolean): void {
    // It may have been taken off the page meanwhile.
    if (this.course.is !== "opening") return;
    this.course = { ...this.course, answer: { comes, at: performance.now() } };
    if (this.resting) this.enter(rested(this.course, performance.now()));
    this.goOn();
  }

  /** An open one goes: by a press anywhere, though not by the one that opened it, nor by one in a window over it. */
  hurry(): void {
    if (this.course.is === "open" && !this.resting && performance.now() - this.course.seen > DOUBLE_PRESS_MS) this.leave();
  }

  leave(): void {
    if (this.course.is !== "open") return;
    this.enter(after(this.course, performance.now(), this.calm));
    this.goOn();
  }

  /** The pointer, or the keyboard's focus, comes to it or goes. */
  come(isNear: boolean): void {
    const now = performance.now();
    this.near = { since: now, from: nearAt(this.near, now), to: isNear ? 1 : 0 };
    if (this.course.is === "stirring") this.enter({ is: "waiting", since: now, stirs: this.course.stirs + 1 });
    else if (this.course.is === "waiting") this.course = { ...this.course, since: now };
    this.goOn();
  }

  /** Nobody sees it, for the tab is hidden or a window lies over it: what moves ends at once, and nothing is drawn until it is seen again. */
  rest(resting: boolean): void {
    if (resting === this.resting) return;
    this.resting = resting;
    const now = performance.now();
    const next = resting ? rested(this.course, now) : seenAgain(this.course, now);
    if (resting) clearTimeout(this.sound);
    if (next.is === this.course.is) this.course = next;
    else this.enter(next);
    this.goOn();
  }

  /** The window has another size, or its place moved. */
  measure(): void {
    if (this.course.is === "gone") return;
    this.fitPlace();
    if (this.isInAir) this.fitAir();
    this.draw(performance.now());
  }

  /** It is taken off the page. */
  stop(): void {
    this.course = { is: "gone" };
    this.halt();
    this.clear();
  }

  private get isInAir(): boolean {
    return isInAir(this.course);
  }

  private enter(next: Course): void {
    const lands = this.isInAir && next.is === "waiting";
    // It is only now that the lid lifts for a pointer that was there first.
    if (this.course.is === "arriving") this.near = { since: performance.now(), from: 0, to: this.near.to };
    this.course = next;
    this.calm = !effectsAllowed();
    if (next.is === "opening") this.begin();
    if (next.is === "open") this.burst();
    if (next.is === "leaving") this.sendHome();
    this.told.onCourse(next.is);
    if (lands) this.land();
    if (next.is === "gone") this.end();
  }

  private land(): void {
    this.clear();
    this.told.onSettled();
  }

  private begin(): void {
    this.fitAir();
    this.blankPlace();
    const { middle, burst } = WRAPPINGS[this.kind];
    if (middle !== undefined && !this.calm) this.soundIn("parcelCharge", burst - CHARGE_MS);
  }

  private burst(): void {
    if (!this.resting) soundEffects.play(SOUNDS[this.kind]);
    this.told.onOpened();
  }

  private sendHome(): void {
    this.count(SETTLED_MS);
    if (this.thrown.coins.length === 0) return;
    if (this.calm) soundEffects.play("coinClaim");
    else this.soundIn("coinClaim", PURSE_SOUND_MS);
  }

  private end(): void {
    if (this.thrown.coins.length > 0) this.arrive(1);
    this.clear();
    this.told.onGone();
  }

  private soundIn(name: EffectName, ms: number): void {
    clearTimeout(this.sound);
    this.sound = setTimeout(() => soundEffects.play(name), ms);
  }

  /** Whatever is due by now happens, it is drawn, and the next picture or the next change is waited for. */
  private goOn(): void {
    const now = performance.now();
    for (let due = this.due(); due !== null && due <= now; due = this.due()) this.enter(after(this.course, Math.max(due, now - LONGEST_FRAME_MS), this.calm));
    this.halt();
    const due = this.due();
    if (due !== null) this.timer = setTimeout(() => this.goOn(), Math.max(0, due - now));
    if (this.moves(now)) this.frame = requestAnimationFrame(() => this.goOn());
    this.draw(now);
  }

  private due(): number | null {
    return dueAt(this.course, this.kind, { calm: this.calm, resting: this.resting, near: this.near.to === 1 });
  }

  private moves(now: number): boolean {
    if (this.calm || this.resting) return false;
    return isMoving(this.course) || (this.course.is === "waiting" && (this.near.to === 1 || nearAt(this.near, now) > 0));
  }

  private halt(): void {
    clearTimeout(this.timer);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /** A drawing that fails is the last one, and all the rest goes on: the coins, the words and what comes next. */
  private draw(now: number): void {
    const { art, course } = this;
    if (art === null) return;
    try {
      if (isInAir(course)) this.drawAir(art, course, now);
      else if (course.is !== "coming" && course.is !== "gone") this.drawPlace(art, course, now);
    } catch (error) {
      console.error("A parcel could not be drawn", error);
      this.art = null;
    }
  }

  private drawPlace(art: ParcelArt, course: Extract<Course, { is: "arriving" | "waiting" | "stirring" }>, now: number): void {
    const { smallPen: pen, kind } = this;
    if (pen === null) return;
    const own = ownSize(kind, this.screen.place.offsetHeight);
    const seen = course.is === "arriving" ? part(now - course.since, 0, 140) : 1;
    this.blankPlace();
    const density = densityOf(2);
    pen.setTransform(density, 0, 0, density, own * ROOM.side * density, own * ROOM.up * density);
    pen.imageSmoothingQuality = "high";
    const near = this.calm || course.is === "arriving" ? 0 : nearAt(this.near, now);
    const pose = lifted(poseIn(course, now), near, now);
    drawShut(pen, { kind, art, foot: standingAt(kind, { x: 0, y: 0 }, own), size: own, pose, seen });
  }

  private drawAir(art: ParcelArt, course: InAir, now: number): void {
    const { airPen: pen, stage } = this;
    if (pen === null || stage === null) return;
    const { air } = this.screen;
    const density = air.width / Math.max(1, air.offsetWidth);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, air.width, air.height);
    pen.setTransform(density * stage.scale, 0, 0, density * stage.scale, density * stage.left, density * stage.top);
    pen.imageSmoothingQuality = "high";
    if (course.is === "opening") this.drawOpening(pen, art, stage, course, now - course.since);
    else if (course.is === "settling") this.drawUnderWay(pen, art, stage, wayBack(this.kind, now - course.since), settlingPose(this.kind, now - course.since));
    else if (course.is === "open") this.drawOpened(pen, art, stage, now - course.since, null, now);
    else this.drawOpened(pen, art, stage, now - course.opened, course.since - course.opened, now);
  }

  private drawOpening(pen: Pen, art: ParcelArt, stage: Stage, { since, answer }: Extract<Course, { is: "opening" }>, ms: number): void {
    const due = answer?.comes === true ? this.due() : null;
    this.drawUnderWay(pen, art, stage, wayTo(this.kind, ms), openingPose(this.kind, ms, due === null ? null : due - since));
  }

  /** Between its place and where it opens. */
  private drawUnderWay(pen: Pen, art: ParcelArt, { home, own, open, size }: Stage, { along, down, grown }: Way, pose: Pose): void {
    const foot: Point = { x: home.x + (open.x - home.x) * along, y: home.y + (open.y - home.y) * down };
    drawShut(pen, { kind: this.kind, art, foot, size: own + (size - own) * grown, pose, seen: 1 });
  }

  /** `ms`: since its lid jumped; `leaves`: when after that it began to go, null while it stays. */
  private drawOpened(pen: Pen, art: ParcelArt, stage: Stage, ms: number, leaves: number | null, now: number): void {
    const { kind, thrown } = this;
    const going = leaves === null ? 0 : ms - leaves;
    const gone = part(going, 120, 520);
    const standing = { kind, art, foot: stage.open, size: stage.size * (1 - 0.35 * ease(gone)), pose: openPose(ms, gone), seen: 1 - gone };
    drawOpen(pen, standing, part(ms, 0, 620), stage.aside, () => drawLight(pen, kind, stage, thrown.specks, ms, 1 - part(going, 0, 420), now));
    drawCoins(pen, art, kind, stage, thrown.coins, ms, leaves);
    if (leaves === null) this.count(ms);
    else if (thrown.coins.length > 0) this.fillPurse(going);
  }

  /** The sum in the words. */
  private count(ms: number): void {
    const coins = this.screen.coins();
    const sum = Math.round(coins * easeOut(part(ms, 200, WRAPPINGS[this.kind].middle === undefined ? 620 : 1_250)));
    if (coins === 0 || sum === this.counted) return;
    this.counted = sum;
    this.told.onSum(sum);
  }

  /** The purse grows with each coin that comes in, and gives a little under it. */
  private fillPurse(ms: number): void {
    const home = coinsHome(this.thrown.coins.length, ms);
    if (home === 0) return;
    this.arrive(home / this.thrown.coins.length);
    const purse = this.screen.purse();
    purse?.style.setProperty("scale", String(1 + 0.1 * Math.exp(-((ms - 620) % 90) / 40)));
  }

  private arrive(share: number): void {
    const coins = Math.round(this.screen.coins() * share);
    if (coins === this.arrived) return;
    this.arrived = coins;
    this.told.onArrived(coins);
  }

  private fitPlace(): void {
    const { place, small } = this.screen;
    const own = ownSize(this.kind, place.offsetHeight);
    const [width, height] = [own * ROOM.side * 2, own * (ROOM.up + ROOM.down)];
    fit(small, width, height, densityOf(2));
    Object.assign(small.style, { width: `${width}px`, height: `${height}px`, left: `calc(50% - ${width / 2}px)`, bottom: `${-own * ROOM.down}px` });
  }

  private blankPlace(): void {
    const { small } = this.screen;
    this.smallPen?.setTransform(1, 0, 0, 1, 0, 0);
    this.smallPen?.clearRect(0, 0, small.width, small.height);
  }

  /** Looks where everything is, works out where the coins will fly, and tells the words. */
  private fitAir(): void {
    const { place, layer, air, purse } = this.screen;
    layer.dataset.on = "";
    const phone = window.matchMedia(PHONE_PORTRAIT_QUERY).matches;
    const ground = air.getBoundingClientRect();
    const at = place.getBoundingClientRect();
    const [width, height] = [air.offsetWidth, air.offsetHeight];
    // A phone's window is small.
    fit(air, width, height, densityOf(phone ? 2 : 1.5));
    const home: Point = { x: at.left + at.width / 2 - ground.left, y: at.bottom - ground.top };
    // Without a purse on the screen they fly back to where the parcel stood.
    const into = purse()?.getBoundingClientRect() ?? new DOMRect(at.left, at.bottom, at.width, 0);
    // To its beginning, where the coin beside the sum is.
    const first: Point = { x: into.left + Math.min(into.width / 2, into.height * 0.75) - ground.left, y: into.top + into.height / 2 - ground.top };
    this.stage = stageOf(this.kind, { width, height, phone, home, tall: place.offsetHeight, purse: first });
    this.thrown = { coins: throwCoins(this.kind, this.stage), specks: throwSpecks(this.kind, this.stage) };
    const { left, top, hundredth } = this.stage;
    const places = { "--parcel-u": hundredth, "--parcel-left": left, "--parcel-top": top, "--parcel-x": home.x, "--parcel-y": home.y, ...wholePixels(into, ground) };
    for (const [name, px] of Object.entries(places)) layer.style.setProperty(name, `${px}px`);
  }

  /** Gives back the memory of the window's canvas, and what was written on the page. */
  private clear(): void {
    const { layer, air, purse } = this.screen;
    clearTimeout(this.sound);
    air.width = air.height = 0;
    delete layer.dataset.on;
    layer.removeAttribute("style");
    purse()?.style.removeProperty("scale");
  }
}

/** It is drawn over the window, and not in its place. */
type InAir = Extract<Course, { is: "opening" | "settling" | "open" | "leaving" }>;
const isInAir = (course: Course): course is InAir => course.is === "opening" || course.is === "settling" || course.is === "open" || course.is === "leaving";

function poseIn(course: Extract<Course, { is: "arriving" | "waiting" | "stirring" }>, now: number): Pose {
  if (course.is === "waiting") return REST;
  return course.is === "arriving" ? arrivalPose(now - course.since) : stirPose(course.stirs, now - course.since);
}

/** The purse on what lies over the window. Its pieces are left out of the dark one beside another: between two halves of a pixel there would be a line. */
function wholePixels({ left, top, width, height }: DOMRect, ground: DOMRect): Readonly<Record<string, number>> {
  return { "--purse-left": Math.floor(left - ground.left), "--purse-top": Math.floor(top - ground.top), "--purse-wide": Math.ceil(width), "--purse-high": 2 * Math.ceil(height / 2) };
}

/** The canvas's pixels to one of the page's, and no more than so many. */
const densityOf = (most: number): number => Math.min(most, window.devicePixelRatio || 1);

function fit(canvas: HTMLCanvasElement, width: number, height: number, density: number): void {
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
}
