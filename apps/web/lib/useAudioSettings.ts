"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EffectName, SoundPlace } from "./audio/effectFiles";
import { soundEffects } from "./audio/soundEffects";
import { readLocalStorage, writeLocalStorage } from "./safeStorage";

const BACKGROUND_MUSIC = "/assets/sounds/background_music.mp3";

/** The volume of the effects until the player chooses one. */
const EFFECTS_VOLUME = 0.7;

const play = (name: EffectName): void => soundEffects.play(name);
const loadPlace = (place: SoundPlace): void => soundEffects.loadPlace(place);

/** `pack`: the sound pack the player wears, by its item in the store; none for a guest. */
export function useAudioSettings(pack?: string) {
  const [isMuted, setIsMuted] = useStoredBoolean("domino-poker-muted", false);
  const [isMusicEnabled, setIsMusicEnabled] = useStoredBoolean(
    "domino-poker-music-enabled",
    true
  );
  const [effectsVolume, setEffectsVolume] = useStoredNumber(
    "domino-poker-effects-volume",
    EFFECTS_VOLUME
  );
  const [musicVolume, setMusicVolume] = useStoredNumber("domino-poker-music-volume", 0.5);
  const musicRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    // `preload = "none"` PIRMS `src`: citādi pārlūks lejupielādē visu 2,2 MB failu jau pie
    // lapas ielādes — arī tiem, kam mūzika ir izslēgta vai kam pārlūks to neļauj atskaņot.
    // Fails tiek ielādēts tikai tad, kad mūzika tiešām sāk skanēt.
    const audio = new Audio();
    audio.preload = "none";
    audio.src = BACKGROUND_MUSIC;
    audio.loop = true;
    musicRef.current = audio;
    return () => {
      audio.pause();
      musicRef.current = null;
    };
  }, []);

  useEffect(() => soundEffects.configure({ muted: isMuted, volume: effectsVolume, pack }), [isMuted, effectsVolume, pack]);

  useEffect(() => {
    soundEffects.loadCommon();
    return soundEffects.unlockOnTouch(window);
  }, []);

  useEffect(() => {
    const audio = musicRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : musicVolume;
    if (!isMuted && isMusicEnabled) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [isMuted, isMusicEnabled, musicVolume]);

  return useMemo(
    () => ({
      isMuted,
      isMusicEnabled,
      effectsVolume,
      musicVolume,
      /** The effects can be heard. */
      effectsOn: !isMuted && effectsVolume > 0,
      /** Makes them heard again, whichever way they were turned off. */
      turnEffectsOn: () => {
        const volume = effectsVolume > 0 ? effectsVolume : EFFECTS_VOLUME;
        setIsMuted(false);
        setEffectsVolume(volume);
        // Now, not after the next draw: a sound asked for by the same touch is to be heard.
        soundEffects.configure({ muted: false, volume, pack });
      },
      setEffectsVolume,
      setMusicVolume,
      toggleMute: () => setIsMuted((value) => !value),
      toggleMusic: () => setIsMusicEnabled((value) => !value),
      play,
      loadPlace
    }),
    [
      effectsVolume,
      isMuted,
      isMusicEnabled,
      musicVolume,
      pack,
      setEffectsVolume,
      setIsMuted,
      setIsMusicEnabled,
      setMusicVolume
    ]
  );
}

export type AudioSettings = ReturnType<typeof useAudioSettings>;

function useStoredBoolean(key: string, defaultValue: boolean) {
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    const stored = readLocalStorage(key);
    if (stored === "true" || stored === "false") {
      setValue(stored === "true");
    }
  }, [key]);

  const update = useCallback(
    (next: boolean | ((current: boolean) => boolean)) => {
      setValue((current) => {
        const resolved = typeof next === "function" ? next(current) : next;
        writeLocalStorage(key, String(resolved));
        return resolved;
      });
    },
    [key]
  );

  return [value, update] as const;
}

function useStoredNumber(key: string, defaultValue: number) {
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    const stored = readLocalStorage(key);
    if (stored !== null) {
      const parsed = Number(stored);
      if (Number.isFinite(parsed)) setValue(clampVolume(parsed));
    }
  }, [key]);

  const update = useCallback(
    (next: number | ((current: number) => number)) => {
      setValue((current) => {
        const resolved = typeof next === "function" ? next(current) : next;
        const clamped = clampVolume(resolved);
        writeLocalStorage(key, String(clamped));
        return clamped;
      });
    },
    [key]
  );

  return [value, update] as const;
}

function clampVolume(value: number): number {
  return Math.max(0, Math.min(1, value));
}
