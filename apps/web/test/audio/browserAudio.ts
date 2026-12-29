import { vi } from "vitest";

/**
 * A browser's audio that notes what was started, what was cut off, and what of that was silent by then; a sound's buffer is
 * the path it came from.
 */
export function browserAudio() {
  const started: string[] = [];
  const stopped: string[] = [];
  const softly: string[] = [];
  const state = { audio: "running" as AudioContextState };
  /** That of the whole page; a sound that can be cut off has one of its own before it. */
  const gain = { gain: { value: -1 }, connect: (to: unknown) => to };
  const ownGain = () => {
    const own = { silentFrom: Infinity, connect: (to: unknown) => to, gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: (value: number, at: number) => void (own.silentFrom = value === 0 ? at : Infinity) } };
    return own;
  };
  const gains = [gain];
  const resume = vi.fn(async () => void (state.audio = "running"));
  const context = {
    get state() {
      return state.audio;
    },
    currentTime: 7,
    destination: {},
    resume,
    createGain: () => gains.pop() ?? ownGain(),
    decodeAudioData: async (data: unknown) => data,
    createBufferSource: () => {
      let through: { readonly silentFrom?: number } = {};
      const source = {
        buffer: null as unknown,
        connect: (to: typeof through) => (through = to),
        start: () => void started.push(String(source.buffer)),
        stop: (at = 0) => {
          stopped.push(String(source.buffer));
          if ((through.silentFrom ?? Infinity) <= at) softly.push(String(source.buffer));
        }
      };
      return source;
    }
  };
  return { context: context as unknown as AudioContext, started, stopped, softly, state, gain, resume };
}
