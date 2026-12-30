import { effectsAllowed } from "../effects/motion";
import { screenShake, tableEffects } from "../tableEffects";
import { Ceilings } from "./ceilings";
import { conduct, dueAt, plainSince, START, type SlamCommand, type SlamEvent, type SlamState, type TableCue } from "./conductor";
import { slamFx } from "./effects";
import { Fall } from "./fall";
import type { SlamMoment } from "./moment";
import type { Random } from "./particles";
import { SlamShow, type SlamInput, type SlamScreen } from "./show";
import { tableTiles, type Place } from "./tableTiles";
import { flightOf } from "./throw";

/** One tile played, as the table that plays it tells of it. */
export interface TablePlay {
  /** The effect its player wears, a store item. */
  readonly effect: string | null | undefined;
  /** How hard it comes down; null: it is a plain tile. */
  readonly moment: SlamMoment | null;
  /** The how-manieth of its trick it is, from 1: the table may still show the trick before. In a line, from its left end. */
  readonly nth: number;
  /** How many tiles lie there with it; missing: it is the last of them. */
  readonly of?: number;
  /** How fast the glass over its knock is played (`toneOf`); missing: the tile has none. */
  readonly tone?: number | undefined;
  /** The tile that this one turns up (`tileKey`): it struck with Lightning. */
  readonly hit?: string | undefined;
  /** The table shows the winner before the result, and the effect of the last tile goes on until then. */
  readonly winnerFirst?: boolean;
}

export interface SlamPlay extends TablePlay {
  /** Where it lay before; null where nobody saw it. */
  readonly from: Place | null;
}

/** What the table is told, as each thing that happened is due on the screen. */
export interface SlamCue {
  readonly do: "cue";
  readonly cue: "landed" | TableCue;
  /** With its sound; what was missed has none. */
  readonly heard: boolean;
  /** What is seen of it has a sound of its own, which is heard already: the table's own is not. */
  readonly own?: boolean;
  /** A glass is heard over the knock of this tile: how fast it is played. */
  readonly tone?: number | undefined;
}
type Cue = Extract<SlamCommand<SlamPlay>, { do: "cue" }>;

/** The longest step a slow picture takes: the effect then goes slower, and does not jump. */
const LONGEST_FRAME_MS = 50;

/**
 * Plays the effects of one table, on the one canvas it has. What to do and when is
 * the conductor's to say; this gives it the time and draws. With nothing to show
 * it does nothing at all.
 */
export class SlamPlayer {
  private state: SlamState<SlamPlay> = START;
  private show: SlamShow | null = null;
  /** The tiles of a blocked table as they drop; never while a tile is played. */
  private fall: Fall | null = null;
  private thrownAt = 0;
  private winnerFirst = false;
  /** The slam that has just struck, and is seen: until its tile is told to have landed. */
  private struck: SlamInput["slam"] = null;
  private readonly ceilings = new Ceilings();
  private frame: number | null = null;
  private lastFrame = 0;
  /** Strikes on time, and lets go what waits, where no pictures are drawn. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `root`: the part of the page the table is in. */
  constructor(
    private readonly root: ParentNode,
    private readonly screen: SlamScreen,
    private readonly onCue: (cue: SlamCue) => void,
    private readonly random: Random = Math.random
  ) {}

  play(play: SlamPlay): void {
    const slam = slamOf(play);
    this.winnerFirst = play.winnerFirst === true;
    this.send({ type: "play", play, flight: slam === null ? null : isThrown(play) ? flightOf(slam.fx.air ?? 0) : 0 });
    // At once, before the page is drawn: the tile must not be seen in its place before its throw.
    if (tableEffects.on()) this.safely(() => this.place());
    else this.send({ type: "placed" });
  }

  /** The page was drawn anew, and is not seen yet: the effect goes with its tile, and where that is gone what is in the air burns out. */
  follow(): void {
    this.safely(() => {
      if (this.show === null || this.show.follow()) return;
      if (!this.show.hasStruck) this.send({ type: "cut" });
      else if (!this.show.burnOut()) this.clear();
      this.wake();
    });
  }

  send(event: SlamEvent<SlamPlay>): void {
    const told = event.type === "win" && this.winnerFirst ? { ...event, noWindow: true } : event;
    const { state, commands } = conduct(this.state, told, performance.now());
    this.state = state;
    for (const command of commands) {
      if (command.do === "cue") this.tell(command);
      else this.safely(() => this.draw(command));
    }
    this.wake();
  }

  private tell(command: Cue): void {
    if (command.cue !== "landed") return this.onCue(command);
    const { struck } = this;
    this.struck = null;
    this.onCue({ do: "cue", cue: "landed", heard: command.heard, own: struck?.fx.sounds !== undefined, tone: struck === null ? command.play.tone : undefined });
  }

  /** An effect that fails ends there, and the game goes on: what waits for its tile is still told. */
  private safely(act: () => void): void {
    try {
      act();
    } catch (error) {
      console.error("A table's effect failed", error);
      const failed = [this.show, this.fall];
      this.show = this.fall = null;
      for (const one of failed) {
        try {
          one?.end();
        } catch {
          // It could not even be taken away; told of above.
        }
      }
    }
  }

  /** The table is as it is without effects. */
  stop(): void {
    this.state = START;
    this.clear();
    this.wake();
  }

  private strike(show: SlamShow, play: SlamPlay): void {
    show.strike(performance.now());
    this.struck = slamOf(play);
    show.draw();
  }

  private draw(command: Exclude<SlamCommand<SlamPlay>, Cue>): void {
    switch (command.do) {
      case "throw":
        this.show = this.showOf(command.play);
        this.thrownAt = performance.now();
        this.show?.fly(0, this.thrownAt);
        break;
      case "strike":
        this.show ??= this.showOf(command.play);
        if (this.show !== null) this.strike(this.show, command.play);
        break;
      case "knock":
        if (this.show?.isSlam === true) break;
        this.clear();
        this.show = this.showOf(command.play);
        this.show?.strike(performance.now());
        this.show?.draw();
        break;
      case "clear":
        this.clear();
        break;
      case "fall":
        this.fall = this.fallOf();
    }
  }

  private clear(): void {
    this.show?.end();
    this.show = null;
    this.fall?.end();
    this.fall = null;
  }

  /** None where the effects are off or less motion is asked for: it is nothing but motion. */
  private fallOf(): Fall | null {
    const table = tableEffects.on() && effectsAllowed() ? tableTiles(this.root) : null;
    const first = table?.trick[0];
    if (table === null || first === undefined) return null;
    return new Fall(table, first, screenShake.on() ? this.ceilings.shake("full", performance.now()) : 0);
  }

  /** Tells the conductor once the tile that was played is in its place. */
  private place(): void {
    if (this.state.coming?.strikeAt === null && this.inputOf(this.state.coming.play) !== null) this.send({ type: "placed" });
  }

  private showOf(play: SlamPlay): SlamShow | null {
    const input = tableEffects.on() ? this.inputOf(play) : null;
    return input === null ? null : new SlamShow(this.screen, input, this.ceilings, this.random);
  }

  /** Null while the table does not show the tile yet; the plain ones after it may already lie there too. */
  private inputOf(play: SlamPlay): SlamInput | null {
    const table = tableTiles(this.root);
    const landing = table?.trick[play.nth - 1];
    const since = this.state.coming === null ? 0 : plainSince(this.state.coming);
    if (table === null || landing === undefined || table.trick.length !== (play.of ?? play.nth) + since) return null;
    return { table, landing, slam: slamOf(play), hit: play.hit, from: play.from, calm: !effectsAllowed(), steady: !screenShake.on() };
  }

  /** Runs while there is something to draw or to wait for, and not a picture longer. */
  private wake(): void {
    clearTimeout(this.timer);
    const due = dueAt(this.state);
    if (due !== null) this.timer = setTimeout(() => this.send({ type: "tick" }), due - performance.now());
    if (due === null && this.show === null && this.fall === null) {
      if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null;
    } else if (this.frame === null) {
      this.lastFrame = performance.now();
      this.frame = requestAnimationFrame(this.onFrame);
    }
  }

  private readonly onFrame = (): void => {
    this.frame = null;
    const now = performance.now();
    const passed = Math.min(LONGEST_FRAME_MS, now - this.lastFrame);
    this.lastFrame = now;
    this.safely(() => this.place());
    this.send({ type: "tick" });
    this.safely(() => {
      if (this.show !== null) this.picture(this.show, now, passed);
      this.fall?.advance(passed);
      this.fall?.draw();
      if (this.fall?.over === true) this.clear();
    });
    this.wake();
  };

  private picture(show: SlamShow, now: number, passed: number): void {
    // What comes before the strike goes on while the tile is in the air.
    if (this.state.coming !== null) show.fly(now - this.thrownAt, now);
    show.advance(passed);
    if (show.over) this.clear();
    else show.draw();
  }
}

/** The tile flies through the air before it strikes. */
export const isThrown = (play: TablePlay): boolean => slamOf(play) !== null && tableEffects.on() && effectsAllowed();

function slamOf({ effect, moment }: TablePlay): SlamInput["slam"] {
  const fx = slamFx(effect);
  return fx === undefined || moment === null ? null : { fx, moment };
}
