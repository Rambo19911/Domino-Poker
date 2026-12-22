import type { StoreItem, StoreItemKind } from "@domino-poker/shared";
import type { ComponentType } from "react";

import { artPath, scrimStyle, themeArt } from "../../lib/store/shopArt";
import { PlayerAvatar } from "../PlayerAvatar";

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
const PREVIEWS: Partial<Record<StoreItemKind, ComponentType<PreviewProps>>> = {
  avatar_frame: FramePreview,
  theme: ThemePreview,
  bot_assistant: PictureAlone
};

export function ItemPreview({ kind, ...shown }: PreviewProps & { readonly kind: StoreItemKind }) {
  const Preview = PREVIEWS[kind] ?? PicturePreview;
  return (
    <div className="shopPreview" data-kind={kind}>
      <Preview {...shown} />
    </div>
  );
}

/** The player as at a table, in the frame; the standard look is no frame. */
function FramePreview({ item, player }: PreviewProps) {
  return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={{ frame: item?.id }} name={player.name} />;
}

/** The two screens a theme changes most: the lobby, and the table with other players. */
function ThemePreview({ item }: PreviewProps) {
  const { lobby, table } = themeArt(item?.id);
  return (
    <>
      {[lobby, table].map((screen) => (
        <span key={screen.src} className="shopPreviewScreen" style={scrimStyle(screen)}>
          <img className="shopPreviewArt" src={screen.src} alt="" draggable={false} />
        </span>
      ))}
    </>
  );
}

/** An item that is not seen on the player. */
function PictureAlone({ item }: PreviewProps) {
  return item === null ? null : <img className="shopPreviewArt" src={artPath(item.id)} alt="" draggable={false} />;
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
