import type { ReactionId } from "@domino-poker/shared";

import { stickerOf } from "../../lib/reactions/stickers";
import { stickerPath } from "../../lib/store/shopArt";

/** An emoji or a sticker. A sticker has a motion of its own (`styles/reactions.css`), made where it stands in `.reactionPlays`. */
export function ReactionPicture({ id }: { readonly id: ReactionId }) {
  const sticker = stickerOf(id);
  if (sticker === null) return <span className="reactionEmoji">{id}</span>;
  return <img className="reactionSticker" data-sticker={sticker} src={stickerPath(id)} alt="" draggable={false} />;
}
