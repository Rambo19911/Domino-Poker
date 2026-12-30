import { vi } from "vitest";

import { SoundEffects } from "../../lib/audio/soundEffects";

/** One sound as it was started. Times are the context's, in seconds. */
export interface Started {
  readonly path: string;
  readonly rate: number;
  /** Beside the volume of the page. */
  readonly loud: number;
  readonly from: number;
  /** When it begins to go out, how loud it is then, and when it is over; infinity for one that is heard to its end. */
  readonly fadesAt: number;
  readonly fadesFrom: number | null;
  readonly until: number;
}

/** The context's clock: it does not run by itself. */
const NOW = 7;

/** Louder and softer by the clock: only as far as the sounds of the game use it. */
class Gain {
  readonly gain = {
    value: 1,
    setValueAtTime: (value: number, at: number): void => void Object.assign(this, { fadesFrom: value, fadesAt: at }),
    linearRampToValueAtTime: (value: number, at: number): void => void (this.silentFrom = value === 0 ? at : Infinity)
  };
  fadesFrom: number | null = null;
  fadesAt = Infinity;
  silentFrom = Infinity;
  readonly connect = <T>(to: T): T => to;
}

/**
 * A browser's audio that notes what was started, what was cut off, and what of that was silent by then; a sound's buffer is
 * the path it came from.
 */
export function browserAudio() {
  const started: string[] = [];
  const stopped: string[] = [];
  const softly: string[] = [];
  const looks: (() => Started)[] = [];
  const state = { audio: "running" as AudioContextState };
  const clock = { now: NOW };
  /** That of the whole page; each sound has one of its own before it. */
  const page = new Gain();
  page.gain.value = -1;
  const gains = [page];
  const resume = vi.fn(async () => void (state.audio = "running"));
  const context = {
    get state() {
      return state.audio;
    },
    get currentTime() {
      return clock.now;
    },
    destination: {},
    resume,
    createGain: () => gains.pop() ?? new Gain(),
    decodeAudioData: async (data: unknown) => data,
    createBufferSource: () => {
      let through = page;
      let from = 0;
      /** Null: it was not started yet. */
      let until: number | null = null;
      const source = {
        buffer: null as unknown,
        playbackRate: { value: 1 },
        connect: (to: Gain) => (through = to),
        start: (at = 0) => {
          [from, until] = [at, Infinity];
          started.push(String(source.buffer));
          looks.push(() => ({ path: String(source.buffer), rate: source.playbackRate.value, loud: through.gain.value, from, fadesAt: through.fadesAt, fadesFrom: through.fadesFrom, until: until ?? Infinity }));
        },
        stop: (at = 0) => {
          if (until === null) throw new DOMException("cannot call stop without calling start first", "InvalidStateError");
          until = at;
          stopped.push(String(source.buffer));
          if (through.silentFrom <= at) softly.push(String(source.buffer));
        }
      };
      return source;
    }
  };
  /** Each sound as it was started, and what became of it by now. */
  const plays = (): readonly Started[] => looks.map((look) => look());
  return { context: context as unknown as AudioContext, started, stopped, softly, plays, state, clock, gain: page, resume };
}

/** The page's sounds in a browser whose files are only their paths. */
export function browser() {
  const { context, ...audio } = browserAudio();
  const asked: string[] = [];
  const missing = new Set<string>();
  const clock = { now: 0 };
  const openContext = vi.fn(() => context);
  const effects = new SoundEffects({
    openContext,
    fetchFile: async (path) => {
      asked.push(path);
      if (missing.has(path)) throw new Error(`no ${path}`);
      return path as unknown as ArrayBuffer;
    },
    now: () => clock.now
  });
  effects.configure({ muted: false, volume: 0.7, pack: undefined });
  /** Lets time pass, for the page and for its audio. */
  const pass = (ms: number): void => {
    clock.now += ms;
    audio.clock.now += ms / 1000;
  };
  return { ...audio, effects, asked, missing, clock, pass, openContext };
}

/** Everything already on its way has come. */
export const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
export const names = (paths: readonly string[]) => paths.map((path) => path.split("/").at(-1));
