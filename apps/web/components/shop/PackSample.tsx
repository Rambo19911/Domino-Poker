"use client";

import type { StoreItem } from "@domino-poker/shared";

import { usePackSample } from "../../lib/audio/usePackSample";
import type { ShopTexts } from "../../lib/store/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Button } from "../ui/Button";

export type SampleSound = Pick<AudioSettings, "effectsOn" | "turnEffectsOn">;

/** Lets a sound pack be heard before it is bought; where the sounds are off it says so, and turns them on. */
export function PackSample({ item, sound, text }: { readonly item: StoreItem | null; readonly sound: SampleSound; readonly text: ShopTexts }) {
  const play = usePackSample(item?.id, sound.effectsOn);
  const turnOn = (): void => {
    sound.turnEffectsOn();
    play();
  };
  return (
    <div className="shopSample">
      {sound.effectsOn ? null : <span>{text("soundOff")}</span>}
      <Button variant="secondary" onClick={sound.effectsOn ? play : turnOn}>
        {sound.effectsOn ? <PlayIcon /> : null}
        <span>{text(sound.effectsOn ? "playSample" : "turnOn")}</span>
      </Button>
    </div>
  );
}

function PlayIcon() {
  return (
    <svg className="shopPlayIcon" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 1.2v9.6L11 6Z" />
    </svg>
  );
}
