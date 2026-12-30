import { loadoutPlace, type StoreItem, type StoreItemKind } from "@domino-poker/shared";
import type { ComponentType } from "react";

import type { Locale } from "../../lib/i18n";
import { shownTitle } from "../../lib/auth/titleLabel";
import { piecesOf } from "../../lib/crystal/frozenCrest";
import { LOGO_SRC } from "../../lib/site";
import { EmblemPicture } from "../../lib/store/EmblemPicture";
import { useEarnedTitle, useLoadout } from "../../lib/store/LoadoutContext";
import { artPath, isDrawn, picturePath, sageLoopPath, scrimStyle, themeArt } from "../../lib/store/shopArt";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { MotionOfLook } from "../background/BackgroundMotion";
import { DominoTileView, HiddenTile } from "../DominoTileView";
import { LivePicture } from "../live/LivePicture";
import { PlayerAvatar } from "../PlayerAvatar";
import { CardHead } from "../profile/CardHead";
import { EntrancePreview } from "./EntrancePreview";
import { EyePreview } from "./EyePreview";
import { SlamPreview } from "./SlamPreview";
import { SoundArt } from "./SoundArt";
import { StickersPreview } from "./StickersPreview";
import { usePhone } from "./usePhone";
import { VictoryPreview } from "./VictoryPreview";

/** The player who looks at the store, as the others see them. */
export interface ShopPlayer {
  readonly name: string;
  readonly avatarSrc: string;
}

export interface PreviewProps {
  readonly kind: StoreItemKind;
  /** Null: the standard look. */
  readonly item: StoreItem | null;
  readonly player: ShopPlayer;
  /** How many times more the player asked to see it: only for an item that plays something. */
  readonly again: number;
  readonly locale: Locale;
}

/** How each kind of item looks on the player. A kind that is not here is shown by its picture, and so is what the game does not draw yet. */
const PREVIEWS: Partial<Record<StoreItemKind, ComponentType<PreviewProps>>> = {
  avatar_frame: LookPreview,
  title: LookPreview,
  nameplate: LookPreview,
  banner: BannerPreview,
  tile_back: BackPreview,
  tile_material: MaterialPreview,
  theme: ThemePreview,
  slam_fx: SlamPreview,
  victory_fx: VictoryPreview,
  sound_pack: SoundArt,
  sticker_pack: StickersPreview,
  medallion: EmblemPreview,
  bot_assistant: SagePreview,
  entrance: EntrancePreview,
  eye: EyePreview
};

export function ItemPreview(shown: PreviewProps) {
  // A still picture has neither the preview nor the place of its kind.
  const kind = isDrawn(shown.item) ? shown.kind : undefined;
  const Preview = (kind && PREVIEWS[kind]) ?? PictureAlone;
  return (
    <div className="shopPreview" data-kind={kind}>
      <Preview {...shown} />
    </div>
  );
}

/** The player as at a table, in all they wear now but for the item in its place; the standard look leaves that empty. */
function LookPreview({ kind, item, player }: PreviewProps) {
  const worn = useLoadout();
  const place = loadoutPlace(kind);
  const look = place === undefined ? worn : { ...worn, [place]: item?.id };
  return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={look} name={player.name} title={useEarnedTitle()} />;
}

/** The top of the player's own card, made small, with all they wear now. */
function BannerPreview({ item, player }: PreviewProps) {
  const look = { ...useLoadout(), banner: item?.id };
  return <CardHead name={player.name} avatarSrc={player.avatarSrc} loadout={look} title={shownTitle(look, useEarnedTitle())} />;
}

/** The player's place at a computer's table, as the others see it: tiles face down beside the avatar, in the frame worn now. */
function BackPreview({ item, player }: PreviewProps) {
  const worn = useLoadout();
  const crest = useWornCrest(worn)?.code;
  return (
    <div className="shopSeat">
      {piecesOf(2).map((piece) => <HiddenTile key={piece} orientation="vertical" back={item?.id} crest={crest} piece={piece} />)}
      <PlayerAvatar place="table" src={player.avatarSrc} loadout={worn} name={player.name} />
    </div>
  );
}

/** Tiles as in a hand: a trump, an ace and one that may not be played. What the game says of them is seen on every material. */
function MaterialPreview({ item }: PreviewProps) {
  const look = { material: item?.id, onShow: true };
  return (
    <div className="shopHand">
      <DominoTileView tile={{ side1: 1, side2: 1 }} look={look} />
      <DominoTileView tile={{ side1: 6, side2: 6 }} look={look} />
      <DominoTileView tile={{ side1: 5, side2: 3 }} isPlayable={false} look={look} />
    </div>
  );
}

/** The two screens a theme changes most: the lobby, and the table with other players. The standard look moves; the picture of a theme is taken with all its things on it. */
function ThemePreview({ item }: PreviewProps) {
  const { lobby, table } = themeArt(item?.id);
  return (
    <>
      {([["lobby", lobby], ["mp-room", table]] as const).map(([screen, picture]) => (
        <span key={picture.src} className="shopPreviewScreen" style={scrimStyle(picture)}>
          <img className="shopPreviewArt" src={picture.src} alt="" draggable={false} />
          {item === null && <MotionOfLook look="default" screen={screen} />}
        </span>
      ))}
    </>
  );
}

/** The Sage at each level is alive, but not in a phone's small strip. */
function SagePreview(shown: PreviewProps) {
  const isPhone = usePhone();
  const { item } = shown;
  const still = item === null ? undefined : artPath(item.id);
  if (item === null || still === undefined || isPhone) return <PictureAlone {...shown} />;
  return <LivePicture key={item.id} className="shopPreviewArt" still={still} loop={sageLoopPath(item.id)} />;
}

/** An item that is not seen on the player. */
function PictureAlone({ item }: PreviewProps) {
  return item === null ? null : <img className="shopPreviewArt" src={picturePath(item.id)} alt="" draggable={false} />;
}

/** The middle of a table, and who has opened the room it is in: the emblem is as bright as the whole table sees it there. */
function EmblemPreview({ item, player }: PreviewProps) {
  const emblem = tableEmblem(LOGO_SRC, { ...useLoadout(), medallion: item?.id });
  return (
    <>
      <div className="table">
        <EmblemPicture key={emblem.src} className="tableLogo shopPreviewArt" emblem={emblem} opens />
      </div>
      <span className="shopPreviewPlayer">
        <img src={player.avatarSrc} alt="" draggable={false} />
        <span>{player.name}</span>
      </span>
    </>
  );
}
