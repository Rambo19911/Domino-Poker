import type { DominoTile } from "@domino-poker/core";
import type { VaultLevel } from "@domino-poker/shared";

import { useLoadout } from "../../lib/store/LoadoutContext";
import { DominoTileView } from "../DominoTileView";

/** A tile of the vault: of the material the player wears, engraved this far. `lit`: it was forged just now. */
export function VaultTile({ tile, level, lit = false }: { readonly tile: DominoTile; readonly level: VaultLevel; readonly lit?: boolean }) {
  const { material } = useLoadout();
  return (
    <span className="vaultTile">
      <DominoTileView tile={tile} look={{ material, vault: String(level).repeat(28), onShow: true }} />
      {/* A new one for each level: its light passes once. */}
      {lit ? <span key={level} className="vaultShine" /> : null}
    </span>
  );
}
