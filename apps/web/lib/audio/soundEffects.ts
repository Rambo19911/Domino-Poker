import { COMMON_SOUNDS, effectFiles, isCrowding, loudnessOf, PLACE_SOUNDS, TABLE_SOUNDS, type EffectFiles, type EffectName, type SoundPlace, type TableSound } from "./effectFiles";

export interface EffectSettings {
  readonly muted: boolean;
  /** 0..1 */
  readonly volume: number;
  /** The sound pack's item in the store; missing: the standard sounds. */
  readonly pack: string | undefined;
}

/** How long the sound of an effect takes to go out once its picture is taken away, in milliseconds. */
export const PICTURE_FADE_MS = 400;

/** How a sound is played that belongs to a picture. Times are in milliseconds. */
export interface Playing {
  /** How fast, and so how high; 1 as it is. */
  readonly rate?: number;
  /** Beside its own loudness, 0 to 1. */
  readonly loud?: number;
  /** It begins so long after it was asked for. */
  readonly after?: number;
  /** It goes out after so long, if it is not over by then. */
  readonly lasts?: number | undefined;
  /** It goes out when this ends, and does not begin after it. */
  readonly signal?: AbortSignal | undefined;
  /** How long it takes to go out. */
  readonly fade?: number;
}

/** What the effects need of the browser. */
export interface SoundPorts {
  /** `null` where the browser has no Web Audio: the game is silent there. */
  readonly openContext: (() => AudioContext) | null;
  readonly fetchFile: (path: string) => Promise<ArrayBuffer>;
  /** A clock that only runs forward, in milliseconds. */
  readonly now: () => number;
}

/** The sounds of one pack, and whose turn it is among the files of each. */
interface Voice {
  readonly files: EffectFiles;
  readonly turns: Map<EffectName, number>;
  /** A pack only tried out: its sounds are cut off when this ends. Missing: the pack worn. */
  readonly signal?: AbortSignal;
}

/** A sound that could not start this soon belongs to a moment already gone, and is dropped. */
export const LATE_MS = 1_000;

/** So long a sound that crowds (`isCrowding`) is remembered: a second one within it is heard at half its loudness, a third at a third. */
const CROWD_MS = 6_000;

/** The touches a browser lets start audio; `pointerdown` of a finger is not one of them. */
const TOUCHES = ["pointerup", "touchend", "keydown"] as const;

/**
 * The page's sound effects, played through one Web Audio context. Not `<audio>`
 * elements: an iPhone lets each element sound only after a touch of its own, and
 * most of a table's sounds come from other players' moves; one touch wakes a
 * context for all of them. Its volume also reaches a sound that already plays.
 *
 * Sounds never gather: one asked for while muted is not kept, and one the browser
 * holds back (no touch yet, a page put to sleep) is dropped after `LATE_MS`.
 * Nothing here throws: without its sounds the game goes on.
 */
export class SoundEffects {
  private settings: EffectSettings = { muted: false, volume: 1, pack: undefined };
  private worn: Voice = { files: effectFiles(undefined), turns: new Map() };
  private output: { readonly context: AudioContext; readonly gain: GainNode } | null = null;
  /** Each file asked for; `null` once it did not come. */
  private readonly loaded = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly decoded = new Map<string, Promise<AudioBuffer | null>>();
  private readonly missing = new Set<string>();
  /** When each sound that crowds was heard lately. */
  private readonly crowd = new Map<EffectName, readonly number[]>();
  private tables = 0;

  constructor(private readonly ports: SoundPorts) {}

  configure(settings: EffectSettings): void {
    const before = this.settings;
    this.settings = settings;
    this.worn = { files: effectFiles(settings.pack), turns: this.worn.turns };
    if (this.output !== null) this.output.gain.gain.value = volumeOf(settings);
    if (settings.pack !== before.pack && this.tables > 0) this.loadTable();
  }

  /** Loads the sounds that are heard everywhere. */
  loadCommon(): void {
    for (const name of COMMON_SOUNDS) this.worn.files[name].forEach((path) => void this.load(path));
  }

  /** Loads the sounds of a place that opens; those already there are not asked for again. */
  loadPlace(place: SoundPlace): void {
    this.askAgain();
    void this.ready(this.worn.files, PLACE_SOUNDS[place]);
  }

  /** Has one sound at hand before it is asked for. */
  loadSound(name: EffectName): void {
    this.askAgain();
    void this.ready(this.worn.files, [name]);
  }

  /** Has sounds of a pack at hand before they are asked for. */
  loadPack(pack: string | undefined, sounds: readonly TableSound[]): void {
    void this.ready(effectFiles(pack), sounds);
  }

  /** The sounds of a pack that is tried out and not worn, its tiles by turns from the first. All of it is cut off when `signal` ends. */
  voice(pack: string | undefined, signal: AbortSignal): { readonly load: (sounds: readonly TableSound[]) => Promise<void>; readonly play: (sound: EffectName) => void } {
    const voice: Voice = { files: effectFiles(pack), turns: new Map(), signal };
    return {
      load: (sounds) => {
        this.wake();
        this.askAgain();
        return this.ready(voice.files, sounds);
      },
      play: (sound) => this.sound(sound, voice, { signal })
    };
  }

  /** A table is on the screen until the returned function is called: its sounds are loaded, and a pack put on meanwhile too. */
  openTable(): () => void {
    this.tables += 1;
    this.askAgain();
    this.loadTable();
    return () => {
      this.tables -= 1;
    };
  }

  play(name: EffectName, how: Playing = {}): void {
    this.sound(name, this.worn, how);
  }

  private sound(name: EffectName, voice: Voice, how: Playing): void {
    if (this.settings.muted) return;
    // Now, not once the file has come: the browser only listens during the touch itself.
    this.wake();
    const files = voice.files[name];
    const turn = voice.turns.get(name) ?? 0;
    voice.turns.set(name, turn + 1);
    const file = files[turn % files.length]!;
    // At a table some sound is better than none; a pack tried out must not be judged by another's.
    const paths = voice.signal === undefined ? [file, effectFiles(undefined)[name][0]!] : [file];
    void this.start(name, paths, this.ports.now() + (how.after ?? 0), how);
  }

  /** How much of its loudness a sound has now. In the store, where no table is, each showing is heard as it is. */
  private shareOf(name: EffectName): number {
    if (this.tables === 0 || !isCrowding(name)) return 1;
    const now = this.ports.now();
    const lately = (this.crowd.get(name) ?? []).filter((at) => now - at < CROWD_MS);
    this.crowd.set(name, [...lately, now]);
    return 1 / (lately.length + 1);
  }

  /** Lets the browser's audio start at the player's next touch, whatever they touch; again if the browser stops it later. */
  unlockOnTouch(target: EventTarget): () => void {
    const wake = (): void => this.wake();
    for (const touch of TOUCHES) target.addEventListener(touch, wake, { capture: true, passive: true });
    return () => {
      for (const touch of TOUCHES) target.removeEventListener(touch, wake, { capture: true });
    };
  }

  private loadTable(): void {
    void this.ready(this.worn.files, TABLE_SOUNDS);
  }

  /** Ready to sound when it can be: only loaded before the first touch. */
  private async ready(files: EffectFiles, sounds: readonly EffectName[]): Promise<void> {
    await Promise.all(sounds.flatMap((name) => files[name]).map((path) => (this.output === null ? this.load(path) : this.decode(path))));
  }

  /** A file that did not come may come now. */
  private askAgain(): void {
    for (const path of this.missing) {
      this.loaded.delete(path);
      this.decoded.delete(path);
    }
    this.missing.clear();
  }

  /** Starts the first of the files that comes. `due`: when it is to be heard. */
  private async start(name: EffectName, files: readonly string[], due: number, how: Playing): Promise<void> {
    for (const path of files) {
      const buffer = await this.decode(path);
      if (buffer !== null) return this.begin(buffer, due, how, () => loudnessOf(path) * this.shareOf(name));
    }
  }

  /** `loudness`: asked only for a sound that is heard. */
  private async begin(buffer: AudioBuffer, due: number, how: Playing, loudness: () => number): Promise<void> {
    const { output } = this;
    if (output === null) return;
    const { context } = output;
    if (context.state !== "running") await context.resume().catch(() => undefined);
    const wait = due - this.ports.now();
    if (how.signal?.aborted === true || this.settings.muted || context.state !== "running" || wait < -LATE_MS) return;
    send(buffer, output, context.currentTime + Math.max(0, wait) / 1000, { ...how, loud: (how.loud ?? 1) * loudness() });
  }

  private load(path: string): Promise<ArrayBuffer | null> {
    if (this.ports.openContext === null) return Promise.resolve(null);
    return kept(this.loaded, path, () => this.ports.fetchFile(path).catch(() => this.notCome(path)));
  }

  /** Only a context can decode, and it waits for the first touch: until then a file is only loaded. */
  private decode(path: string): Promise<AudioBuffer | null> {
    const context = this.output?.context;
    if (context === undefined) return Promise.resolve(null);
    return kept(this.decoded, path, async () => {
      const file = await this.load(path);
      return file === null ? null : context.decodeAudioData(file).catch(() => this.notCome(path));
    });
  }

  private notCome(path: string): null {
    this.missing.add(path);
    return null;
  }

  private wake(): void {
    this.output ??= this.open();
    const context = this.output?.context;
    if (context !== undefined && context.state !== "running") void context.resume().catch(() => undefined);
  }

  private open(): SoundEffects["output"] {
    try {
      const context = this.ports.openContext?.();
      if (context === undefined) return null;
      const gain = context.createGain();
      gain.gain.value = volumeOf(this.settings);
      gain.connect(context.destination);
      return { context, gain };
    } catch {
      return null;
    }
  }
}

/** A wave that is broken off is heard as a click: it takes at least this long to go out, in milliseconds. */
const CUT_MS = 80;

/** Lets a sound be heard from `from` on, a time of the context. */
function send(buffer: AudioBuffer, { context, gain }: { readonly context: AudioContext; readonly gain: GainNode }, from: number, how: Playing & { readonly loud: number }): void {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = how.rate ?? 1;
  const own = context.createGain();
  own.gain.value = how.loud;
  source.connect(own).connect(gain);
  source.start(from);
  endOf(source, own, context, from, how);
}

/** Lets a sound that begins at `from` go out through its own `gain`: after so long, or as its picture is gone. */
function endOf(source: AudioBufferSourceNode, { gain }: GainNode, context: AudioContext, from: number, { loud, lasts = Infinity, signal, fade = CUT_MS }: Playing & { readonly loud: number }): void {
  const goOut = (at: number): void => {
    // What has not begun yet never does.
    const silent = at < from ? at : at + fade / 1000;
    gain.setValueAtTime(loud, at);
    gain.linearRampToValueAtTime(0, silent);
    source.stop(silent);
  };
  const end = from + lasts / 1000;
  if (end < Infinity) goOut(end);
  signal?.addEventListener("abort", () => {
    // It may be going out already, and must not come back for it.
    if (context.currentTime < end) goOut(context.currentTime);
  });
}

function volumeOf({ muted, volume }: EffectSettings): number {
  return muted ? 0 : volume;
}

function kept<T>(held: Map<string, Promise<T>>, path: string, make: () => Promise<T>): Promise<T> {
  const before = held.get(path);
  if (before !== undefined) return before;
  const made = make();
  held.set(path, made);
  return made;
}

/** The page has one: every table and every button sounds through it. */
export const soundEffects = new SoundEffects({
  openContext: typeof AudioContext === "undefined" ? null : () => new AudioContext(),
  fetchFile: async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
    return response.arrayBuffer();
  },
  now: () => performance.now()
});
