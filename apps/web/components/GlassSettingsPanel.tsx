"use client";

import { useState, type ChangeEvent } from "react";
import type { AppStrings } from "../lib/i18n";
import {
  DEFAULT_GLASS_SETTINGS,
  GLASS_PRESET_IDS,
  GLASS_RANGES,
  readGlassSettings,
  saveGlassSettings,
  withPreset,
  withValue,
  type GlassLookKey,
  type GlassPresetId,
  type GlassQuality,
  type GlassSettings
} from "../lib/glass/settings";
import { supportsLens } from "../lib/glass/liquidGlass";
import { GlassSlider, GlassSwitch } from "./GlassControls";

const PRESET_LABEL: Record<GlassPresetId, keyof AppStrings> = {
  regular: "glassPresetRegular",
  clear: "glassPresetClear",
  thick: "glassPresetThick",
  lens: "glassPresetLens"
};

const QUALITY_LABEL: Record<GlassQuality, keyof AppStrings> = {
  auto: "glassQualityAuto",
  full: "glassQualityFull",
  basic: "glassQualityBasic"
};

const SLIDERS: readonly { key: GlassLookKey; label: keyof AppStrings; unit?: string }[] = [
  { key: "refraction", label: "glassRefractionLabel", unit: "px" },
  { key: "depth", label: "glassDepthLabel", unit: "px" },
  { key: "dispersion", label: "glassDispersionLabel" },
  { key: "blur", label: "glassBlurLabel", unit: "px" },
  { key: "saturation", label: "glassSaturationLabel" },
  { key: "rim", label: "glassRimLabel" },
  { key: "tint", label: "glassTintLabel" },
  { key: "shadow", label: "glassShadowLabel" }
];

function format(v: number, step: number, unit?: string) {
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return `${v.toFixed(digits)}${unit ?? ""}`;
}

/**
 * Stikla iestatījumi Settings dialogā (pieejami arī bez pieteikšanās). Katra izmaiņa
 * uzreiz tiek saglabāta un pielietota — dialogs pats ir stikls, tāpēc tas ir arī
 * dzīvais priekšskatījums.
 */
export function GlassSettingsPanel({
  labels: t,
  onClick
}: {
  readonly labels: AppStrings;
  readonly onClick?: () => void;
}) {
  const [s, setS] = useState<GlassSettings>(() => readGlassSettings());
  const [lensHere] = useState(() => supportsLens());

  const commit = (next: GlassSettings, click = true) => {
    if (click) onClick?.();
    saveGlassSettings(next);
    setS(next);
  };

  return (
    <div className="glassSettings">
      <div className="audioControls">
        <label>
          <span>{t.glassEnabledLabel}</span>
          <GlassSwitch
            checked={s.enabled}
            onChange={(e) => commit({ ...s, enabled: e.target.checked })}
          />
        </label>
      </div>

      <fieldset className="glassSettingsGroup" disabled={!s.enabled}>
        <legend className="glassSettingsLegend">
          {t.glassPresetLabel}
          {s.preset === "custom" ? <span className="glassSettingsCustom">{t.glassPresetCustom}</span> : null}
        </legend>
        <div className="difficultyOptions glassOptions" role="group" aria-label={t.glassPresetLabel}>
          {GLASS_PRESET_IDS.map((id) => (
            <button
              key={id}
              className="difficultyOption"
              type="button"
              aria-pressed={s.preset === id}
              onClick={() => commit(withPreset(s, id))}
            >
              <span className="difficultyOptionLabel">{t[PRESET_LABEL[id]]}</span>
            </button>
          ))}
        </div>

        <div className="glassSettingsLegend">{t.glassQualityLabel}</div>
        <div className="difficultyOptions glassOptions" role="group" aria-label={t.glassQualityLabel}>
          {(Object.keys(QUALITY_LABEL) as GlassQuality[]).map((q) => (
            <button
              key={q}
              className="difficultyOption"
              type="button"
              aria-pressed={s.quality === q}
              onClick={() => commit({ ...s, quality: q })}
            >
              <span className="difficultyOptionLabel">{t[QUALITY_LABEL[q]]}</span>
            </button>
          ))}
        </div>
        {lensHere ? null : <p className="settingsSectionNote">{t.glassLensUnsupported}</p>}

        <div className="audioControls glassSliders">
          {SLIDERS.map(({ key, label, unit }) => {
            const r = GLASS_RANGES[key];
            return (
              <label key={key} className="sliderLabel">
                <span>
                  {t[label]}
                  <output className="glassSliderValue">{format(s[key], r.step, unit)}</output>
                </span>
                <GlassSlider
                  aria-label={t[label]}
                  min={r.min}
                  max={r.max}
                  step={r.step}
                  value={s[key]}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    commit(withValue(s, key, Number(e.target.value)), false)
                  }
                />
              </label>
            );
          })}
        </div>

      </fieldset>

      <button
        className="glassResetButton"
        type="button"
        disabled={!s.enabled}
        onClick={() => commit({ ...DEFAULT_GLASS_SETTINGS, enabled: true })}
      >
        {t.glassResetLabel}
      </button>
    </div>
  );
}
