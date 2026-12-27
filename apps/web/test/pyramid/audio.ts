import type { AudioSettings } from "../../lib/useAudioSettings";

/** The sound's settings of a table whose sounds are not under test. */
export const quietAudio = { isMuted: false, play: () => undefined } as unknown as AudioSettings;
