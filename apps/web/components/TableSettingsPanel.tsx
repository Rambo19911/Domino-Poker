import type { Locale } from "../lib/i18n";
import { noticesShown } from "../lib/notices/shown";
import { useNewsWords } from "../lib/notices/useNewsWords";
import { reactionsShown } from "../lib/reactions/shown";
import { readySeasons } from "../lib/season/ready";
import { seasonsShown } from "../lib/season/shown";
import { shopTexts } from "../lib/store/texts";
import { useSwitches } from "../lib/switches/useSwitches";
import { screenShake, tableEffects } from "../lib/tableEffects";
import { setUniformTiles, useUniformTiles } from "../lib/uniformTiles";
import { GlassSwitch } from "./GlassControls";

/** What the reader sees at the tables, and over every screen, on this device alone. */
export function TableSettingsPanel({ locale, onClick }: { readonly locale: Locale; readonly onClick: () => void }) {
  const t = shopTexts(locale);
  const uniform = useUniformTiles();
  const effects = tableEffects.use();
  const shake = screenShake.use();
  const reactions = reactionsShown.use();
  const notices = noticesShown.use();
  const news = useNewsWords(locale);
  const { isOn } = useSwitches();
  const seasons = seasonsShown.use();
  const change = (set: (on: boolean) => void) => (on: boolean): void => {
    onClick();
    set(on);
  };
  return (
    <div className="tableSettings audioControls">
      <Setting name={t("uniformTiles")} on={uniform} onChange={change(setUniformTiles)} />
      <Setting name={t("tableEffects")} on={effects} onChange={change(tableEffects.set)} />
      {/* Without effects nothing shakes; the choice is kept for when they are back. */}
      <Setting name={t("screenShake")} on={effects && shake} disabled={!effects} onChange={change(screenShake.set)} />
      <Setting name={t("stickersAndGifts")} on={reactions} onChange={change(reactionsShown.set)} />
      {/* It has its place before its name has come: nothing under it moves then. */}
      {news === null || !(isOn("teams") || isOn("letters")) ? null : <Setting name={news?.("noticesSwitch") ?? ""} on={notices} disabled={news === undefined} onChange={change(noticesShown.set)} />}
      {/* Until a season is ready nothing falls, and there is nothing to turn off. */}
      {readySeasons().length === 0 ? null : <Setting name={t("seasonLooks")} on={seasons} onChange={change(seasonsShown.set)} />}
    </div>
  );
}

function Setting({ name, on, disabled = false, onChange }: { readonly name: string; readonly on: boolean; readonly disabled?: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <label>
      <span>{name}</span>
      <GlassSwitch checked={on} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}
