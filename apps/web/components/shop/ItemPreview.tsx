import type { StoreItem, StoreItemKind } from "@domino-poker/shared";
import type { ComponentType } from "react";

import { artPath } from "../../lib/store/shopArt";

/** The player who looks at the store, as the others see them. */
export interface ShopPlayer {
  readonly name: string;
  readonly avatarSrc: string;
}

export interface PreviewProps {
  /** Null: the standard look. */
  readonly item: StoreItem | null;
  readonly player: ShopPlayer;
}

/** How each kind of item looks on the player. A kind that is not here is shown by its picture. */
const PREVIEWS: Partial<Record<StoreItemKind, ComponentType<PreviewProps>>> = {};

export function ItemPreview({ kind, ...shown }: PreviewProps & { readonly kind: StoreItemKind }) {
  const Preview = PREVIEWS[kind] ?? PicturePreview;
  return (
    <div className="shopPreview" data-kind={kind}>
      <Preview {...shown} />
    </div>
  );
}

/** The item's picture over the player's own avatar and name; the player alone where there is no picture. */
function PicturePreview({ item, player }: PreviewProps) {
  const picture = item === null ? undefined : artPath(item.id);
  return (
    <>
      {picture === undefined ? null : <img className="shopPreviewArt" src={picture} alt="" draggable={false} />}
      <span className="shopPreviewPlayer" data-alone={picture === undefined || undefined}>
        <img src={player.avatarSrc} alt="" draggable={false} />
        <span>{player.name}</span>
      </span>
    </>
  );
}
