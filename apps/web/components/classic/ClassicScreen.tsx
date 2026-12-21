"use client";

import { useState } from "react";
import type { BotLevel } from "@domino-poker/core/classic";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { SpSettings } from "../../lib/classic/spMatch";
import { classicTexts, type ClassicTexts } from "../../lib/classic/texts";
import type { TutorialPlayer } from "../../lib/classic/tutorial/experience";
import { useClassicSp } from "../../lib/classic/useClassicSp";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { ClassicTable } from "./ClassicTable";
import type { Person } from "./ClassicSeats";

/** A new match's seed: random, unless the address gave one (to play a match again exactly). */
function freshSeed(): string {
  return `sp:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
}

/**
 * Classic Domino against three bots at its table: the match the player set up
 * over the lobby (`ClassicSetupDialog`), dealt at once. "Play again" deals a
 * new match with the same choice.
 */
export function ClassicScreen({
  me,
  player,
  labels,
  locale,
  audio,
  level,
  target,
  seed,
  onExit
}: {
  readonly me: Person;
  /** Who plays: an account, a guest, or not known yet. The first game's tutorial asks. */
  readonly player: TutorialPlayer;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** How strong the bots are, and the points to play to: the setup's choice. */
  readonly level: BotLevel;
  readonly target: number;
  /** The first match's seed, from the address; a random one without it. */
  readonly seed: string | null;
  readonly onExit: () => void;
}) {
  const t = classicTexts(locale);
  const [settings, setSettings] = useState<SpSettings>(() => ({ level, target, seed: seed ?? freshSeed() }));
  return (
    <ClassicGame
      key={settings.seed}
      settings={settings}
      me={me}
      player={player}
      t={t}
      labels={labels}
      locale={locale}
      audio={audio}
      onPlayAgain={() => setSettings({ ...settings, seed: freshSeed() })}
      onExit={onExit}
    />
  );
}

function ClassicGame({
  settings,
  me,
  player,
  t,
  labels,
  locale,
  audio,
  onPlayAgain,
  onExit
}: {
  readonly settings: SpSettings;
  readonly me: Person;
  readonly player: TutorialPlayer;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly onPlayAgain: () => void;
  readonly onExit: () => void;
}) {
  const { match, act } = useClassicSp(settings);
  return (
    <ClassicTable
      match={match}
      act={act}
      me={me}
      player={player}
      t={t}
      labels={labels}
      locale={locale}
      audio={audio}
      onPlayAgain={() => {
        audio.play("uiClick");
        onPlayAgain();
      }}
      onLeave={onExit}
    />
  );
}
