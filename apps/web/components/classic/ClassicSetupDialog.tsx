"use client";

import { useState } from "react";
import type { BotLevel } from "@domino-poker/core/classic";

import { GAME_BRANDS, type GameBrand } from "../../lib/classic/brand";
import { TARGETS } from "../../lib/classic/targets";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { AppStrings } from "../../lib/i18n";
import type { ClassicSetup } from "../../lib/shell/useClassicStack";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { TitledDialog } from "../TitledDialog";

const LEVELS: readonly BotLevel[] = ["easy", "normal", "hard"];

/**
 * Before a match against bots, over the lobby: how strong the bots are and how
 * many points win (R11). The points are the lobby's own, the ones the wheel's
 * arc chooses, so the two always agree; the level is chosen here. Nothing
 * starts until "Play": closing it leaves the lobby as it is.
 */
export function ClassicSetupDialog({
  audio,
  labels,
  t,
  brand = GAME_BRANDS.classic,
  target,
  onTargetChange,
  setup
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly t: ClassicTexts;
  /** The game to set up, of Classic Domino's module. */
  readonly brand?: GameBrand;
  readonly target: number;
  readonly onTargetChange: (target: number) => void;
  readonly setup: ClassicSetup;
}) {
  const [level, setLevel] = useState<BotLevel>("normal");
  const afterClick = (act: () => void) => () => {
    audio.play("uiClick");
    act();
  };
  return (
    <TitledDialog
      audio={audio}
      labels={labels}
      titleId="classic-setup-title"
      icon={<img className="classicSetupEmblem" src={brand.emblem} alt="" />}
      title={brand.name}
      description={t("subtitle")}
      className="classicDialog classicSetupDialog"
      onClose={setup.onCancel}
    >
      <Choice legend={t("difficulty")} options={LEVELS} chosen={level} name={(one) => t(one)} waiting={setup.busy} onChoose={(one) => afterClick(() => setLevel(one))} />
      <Choice legend={t("target")} options={TARGETS} chosen={target} name={String} waiting={setup.busy} onChoose={(one) => afterClick(() => onTargetChange(one))} />
      <p className="classicSetupHint">{t("targetHint", { target })}</p>
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={afterClick(setup.onCancel)}>
          {t("cancel")}
        </button>
        <button
          className="primaryButton"
          type="button"
          disabled={setup.busy}
          aria-busy={setup.busy || undefined}
          onClick={afterClick(() => setup.onPlay(level))}
        >
          {t("play")}
        </button>
      </div>
    </TitledDialog>
  );
}

/** One choice among a few, as a row of buttons: the chosen one is pressed. */
function Choice<Option extends string | number>({
  legend,
  options,
  chosen,
  name,
  waiting,
  onChoose
}: {
  readonly legend: string;
  readonly options: readonly Option[];
  readonly chosen: Option;
  readonly name: (option: Option) => string;
  /** The setup is confirmed: the choice is made. */
  readonly waiting: boolean;
  readonly onChoose: (option: Option) => () => void;
}) {
  return (
    <fieldset className="classicChoice" disabled={waiting}>
      <legend>{legend}</legend>
      {options.map((one) => (
        <button key={one} type="button" aria-pressed={chosen === one} onClick={onChoose(one)}>
          {name(one)}
        </button>
      ))}
    </fieldset>
  );
}
