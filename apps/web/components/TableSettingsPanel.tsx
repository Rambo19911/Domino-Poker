import type { Locale } from "../lib/i18n";
import { shopTexts } from "../lib/store/texts";
import { setUniformTiles, useUniformTiles } from "../lib/uniformTiles";
import { GlassSwitch } from "./GlassControls";

/** What the reader sees at the tables, on this device alone. */
export function TableSettingsPanel({ locale, onClick }: { readonly locale: Locale; readonly onClick: () => void }) {
  const uniform = useUniformTiles();
  return (
    <div className="tableSettings audioControls">
      <label>
        <span>{shopTexts(locale)("uniformTiles")}</span>
        <GlassSwitch
          checked={uniform}
          onChange={(event) => {
            onClick();
            setUniformTiles(event.target.checked);
          }}
        />
      </label>
    </div>
  );
}
