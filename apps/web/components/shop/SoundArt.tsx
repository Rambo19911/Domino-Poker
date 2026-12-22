import type { StoreItem } from "@domino-poker/shared";

import { soundArt } from "../../lib/store/shopArt";
import { VolumeIcon } from "../AudioControls";
import { DominoTileView } from "../DominoTileView";

/** What a sound pack sounds like, to look at: a tile of that material, or chips; a loudspeaker tells it from the material itself. */
export function SoundArt({ item }: { readonly item: StoreItem | null }) {
  const { material, picture } = soundArt(item?.id);
  return (
    <>
      {picture === undefined ? (
        <DominoTileView tile={{ side1: 5, side2: 4 }} look={{ material, onShow: true }} />
      ) : (
        <img className="shopChips" src={picture} alt="" draggable={false} />
      )}
      <span className="shopSoundMark"><VolumeIcon /></span>
    </>
  );
}
