import { COMMON_SOUNDS, effectFiles, PLACE_SOUNDS, TABLE_SOUNDS, type EffectFiles, type EffectName, type SoundPlace, type TableSound } from "./effectFiles";

export interface EffectSettings {
  readonly muted: boolean;
  /** 0..1 */
  readonly volume: number;
  /** The sound pack's item in the store; missing: the standard sounds. */
  readonly pack: string | undefined;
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
      play: (sound) => this.sound(sound, voice)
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

  play(name: EffectName): void {
    this.sound(name, this.worn);
  }

  private sound(name: EffectName, voice: Voice): void {
    if (this.settings.muted) return;
    // Now, not once the file has come: the browser only listens during the touch itself.
    this.wake();
    const files = voice.files[name];
    const turn = voice.turns.get(name) ?? 0;
    voice.turns.set(name, turn + 1);
    const file = files[turn % files.length]!;
    // At a table some sound is better than none; a pack tried out must not be judged by another's.
    void this.start(voice.signal === undefined ? [file, effectFiles(undefined)[name][0]!] : [file], this.ports.now(), voice.signal);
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

  /** Starts the first of the files that comes. */
  private async start(files: readonly string[], asked: number, signal: AbortSignal | undefined): Promise<void> {
    let buffer: AudioBuffer | null = null;
    for (const path of files) buffer ??= await this.decode(path);
    const { output } = this;
    if (buffer === null || output === null) return;
    if (output.context.state !== "running") await output.context.resume().catch(() => undefined);
    if (signal?.aborted === true || this.settings.muted || output.context.state !== "running" || this.ports.now() - asked > LATE_MS) return;
    const source = output.context.createBufferSource();
    source.buffer = buffer;
    source.connect(outletOf(source, output, signal));
    source.start();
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

/** Where a sound goes. One with a `signal` ends with that: in a moment, for a wave that is broken off is heard as a click. */
function outletOf(source: AudioBufferSourceNode, { context, gain }: { readonly context: AudioContext; readonly gain: GainNode }, signal: AbortSignal | undefined): AudioNode {
  if (signal === undefined) return gain;
  const own = context.createGain();
  own.connect(gain);
  signal.addEventListener("abort", () => {
    const silent = context.currentTime + CUT_S;
    own.gain.setValueAtTime(1, context.currentTime);
    own.gain.linearRampToValueAtTime(0, silent);
    source.stop(silent);
  });
  return own;
}
const CUT_S = 0.08;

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
