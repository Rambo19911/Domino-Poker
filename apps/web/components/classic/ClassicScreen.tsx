"use client";

import { useState } from "react";
import type { BotLevel } from "@domino-poker/core/classic";

import type { AppStrings, Locale } from "../../lib/i18n";
import type { SpSettings } from "../../lib/classic/spMatch";
import { TARGETS } from "../../lib/classic/targets";
import { classicTexts, type ClassicTexts } from "../../lib/classic/texts";
import { useClassicSp } from "../../lib/classic/useClassicSp";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CLASSIC_EMBLEM_SRC, ClassicTable } from "./ClassicTable";
import type { Person } from "./ClassicSeats";

const LEVELS: readonly BotLevel[] = ["easy", "normal", "hard"];

/** A new match's seed: random, unless the address gave one (to play a match again exactly). */
function freshSeed(): string {
  return `sp:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
}

/**
 * Classic Domino against three bots: the choice of bots and target, then the table.
 * "Play again" deals a new match with the same choice.
 */
export function ClassicScreen({
  me,
  labels,
  locale,
  audio,
  seed,
  target,
  onTargetChange,
  onExit
}: {
  readonly me: Person;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** The first match's seed, from the address; a random one without it. */
  readonly seed: string | null;
  /** The points to play to: chosen on the lobby's wheel, and here again before the match. */
  readonly target: number;
  readonly onTargetChange: (target: number) => void;
  readonly onExit: () => void;
}) {
  const t = classicTexts(locale);
  const [settings, setSettings] = useState<SpSettings | null>(null);
  if (settings === null) {
    return (
      <ClassicSetup
        t={t}
        audio={audio}
        target={target}
        onTargetChange={onTargetChange}
        onStart={(level) => setSettings({ level, target, seed: seed ?? freshSeed() })}
        onExit={onExit}
      />
    );
  }
  return (
    <ClassicGame
      key={settings.seed}
      settings={settings}
      me={me}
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
  t,
  labels,
  locale,
  audio,
  onPlayAgain,
  onExit
}: {
  readonly settings: SpSettings;
  readonly me: Person;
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

/** Before the match: how strong the bots are and how many points win (R11). */
function ClassicSetup({
  t,
  audio,
  target,
  onTargetChange,
  onStart,
  onExit
}: {
  readonly t: ClassicTexts;
  readonly audio: AudioSettings;
  readonly target: number;
  readonly onTargetChange: (target: number) => void;
  readonly onStart: (level: BotLevel) => void;
  readonly onExit: () => void;
}) {
  const [level, setLevel] = useState<BotLevel>("normal");
  const click = () => audio.play("uiClick");
  return (
    <main className="gameShell spRoomBg classicScreen classicSetupScreen">
      <section className="glass glass-strong classicSetup" aria-labelledby="classic-setup-title">
        <img className="classicSetupEmblem" src={CLASSIC_EMBLEM_SRC} alt="" aria-hidden="true" />
        <h1 id="classic-setup-title">Classic Domino</h1>
        <p className="classicSetupSub">{t("subtitle")}</p>
        <fieldset className="classicChoice">
          <legend>{t("difficulty")}</legend>
          {LEVELS.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={level === one}
              onClick={() => {
                click();
                setLevel(one);
              }}
            >
              {t(one)}
            </button>
          ))}
        </fieldset>
        <fieldset className="classicChoice targets">
          <legend>{t("target")}</legend>
          {TARGETS.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={target === one}
              onClick={() => {
                click();
                onTargetChange(one);
              }}
            >
              {one}
            </button>
          ))}
        </fieldset>
        <p className="classicSetupHint">{t("targetHint", { target })}</p>
        <div className="classicSetupActions">
          <button
            type="button"
            className="textButton"
            onClick={() => {
              click();
              onExit();
            }}
          >
            {t("backToLobby")}
          </button>
          <button
            type="button"
            className="primaryButton"
            onClick={() => {
              click();
              onStart(level);
            }}
          >
            {t("play")}
          </button>
        </div>
      </section>
    </main>
  );
}
