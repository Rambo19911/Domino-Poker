import type { DominoTile } from "@domino-poker/core";
import { vaultLevel } from "@domino-poker/shared";

import { useLoadout } from "../../lib/store/LoadoutContext";
import { DominoTileView } from "../DominoTileView";

/** A tile of the vault: of the material the player wears, as `vault` has it engraved. `lit`: it was forged just now. */
export function VaultTile({ tile, vault, lit = false }: { readonly tile: DominoTile; readonly vault: string | undefined; readonly lit?: boolean }) {
  const { material } = useLoadout();
  return (
    <span className="vaultTile">
      <DominoTileView tile={tile} isStill look={{ material, vault, onShow: true }} />
      {/* A new one for each level: its light passes once. */}
      {lit ? <span key={vaultLevel(vault, tile)} className="vaultShine" /> : null}
    </span>
  );
}
