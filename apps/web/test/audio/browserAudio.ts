import { vi } from "vitest";

/** A browser's audio that notes what was started and what was cut off; a sound's buffer is the path it came from. */
export function browserAudio() {
  const started: string[] = [];
  const stopped: string[] = [];
  const state = { audio: "running" as AudioContextState };
  const gain = { gain: { value: -1 }, connect: (to: unknown) => to };
  const resume = vi.fn(async () => void (state.audio = "running"));
  const context = {
    get state() {
      return state.audio;
    },
    destination: {},
    resume,
    createGain: () => gain,
    decodeAudioData: async (data: unknown) => data,
    createBufferSource: () => {
      const source = {
        buffer: null as unknown,
        connect: () => gain,
        start: () => void started.push(String(source.buffer)),
        stop: () => void stopped.push(String(source.buffer))
      };
      return source;
    }
  };
  return { context: context as unknown as AudioContext, started, stopped, state, gain, resume };
}
