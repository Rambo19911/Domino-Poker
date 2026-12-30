import type { PublicLoadout, RankBadgeId } from "@domino-poker/shared";
import type { CSSProperties, ReactNode } from "react";

import { sizedAvatar } from "../lib/auth/avatarUrl";
import { shownTitle } from "../lib/auth/titleLabel";
import { MP_MOBILE_SIZE } from "../lib/mp/mobileLayout";
import { frameArt, framePath, isLivingFrame, titleLook, type FrameArt } from "../lib/store/shopArt";
import { AvatarRankBadge } from "./AvatarRankBadge";
import { CrystalPlate, OnCrystalPlate, type AtTable } from "./crystal/CrystalPlate";
import { LivingFrame } from "./crystal/LivingFrame";
import { FacePicture } from "./live/LiveFaces";
import { drawnPlate, isCrystalPlate } from "./PlayerName";
import { OpenPlayer, type PlayerOpener } from "./profile/OpenPlayer";
import { SeatCrest } from "./teams/SeatCrest";

/** The class of each part of an avatar in one place, and its measures in that place's own pixels. */
interface AvatarPlace {
  /** Missing in a list: there the picture is the circle, with nothing around it or on it. */
  readonly wrap?: string;
  readonly circle: string;
  readonly picture?: string;
  /** Diameter of the circle. */
  readonly size: number;
  /** Width of a frame's picture: it may reach out over the circle's edge. Missing: the circle's own. */
  readonly frameSize?: number;
  /** What is written on it. */
  readonly words?: "name" | "title";
  /** The crest of the player's team is on its rim. */
  readonly crest?: true;
}

const TABLE_PICTURE = { wrap: "playerProfileWrap", circle: "playerProfile", picture: "profileAvatarImage" } as const;
const TABLE = { ...TABLE_PICTURE, words: "name" } as const;

const PLACES = {
  table: { ...TABLE, size: 144, frameSize: 164, crest: true },
  // The side seats touch the screen's edge: here a frame keeps inside the circle.
  phoneTable: {
    wrap: "mpmProfileWrap",
    circle: "mpmProfile",
    picture: "mpmProfileAvatar",
    size: MP_MOBILE_SIZE.profilePx,
    words: "title",
    crest: true
  },
  classicPhone: { ...TABLE, size: 72, crest: true },
  waitingRoom: { wrap: "avatarBadgeWrap", circle: "mpSeatAvatar", size: 54, crest: true },
  classicRoomSeat: { wrap: "avatarBadgeWrap", circle: "classicLobbySeatCircle", size: 58, crest: true },
  classicRoomOwner: { circle: "classicRoomOwnerPic", size: 44 },
  lobby: { wrap: "avatarBadgeWrap lobbyProfileAvatarWrap", circle: "lobbyProfileAvatar", size: 235 },
  leaderboard: { circle: "lbAvatarImg", size: 26 },
  cup: { circle: "cupAvatar", size: 38 },
  results: { circle: "resultFace", size: 36 },
  // As wide as the stylesheet makes the picture it stands in; its name is written under it.
  victory: { ...TABLE_PICTURE, size: 176, frameSize: 200 },
  // The table's avatar enlarged by the stylesheet, so that a player sees what they will get.
  shop: { ...TABLE, size: 184, frameSize: 210 }
} as const satisfies Record<string, AvatarPlace>;

/** The diameter of a table's avatar on a computer. */
export const TABLE_AVATAR_SIZE = PLACES.table.size;

/** In a smaller circle a frame's picture is only noise: a ring of its colour stands for it. */
const SMALLEST_PICTURED = 80;

/** With `onOpen` the avatar is a button too: it opens the player's window (`PlayerWindows`). */
export interface PlayerAvatarProps extends Partial<PlayerOpener> {
  readonly place: keyof typeof PLACES;
  /** The avatar's picture; `null`: an empty circle, or `instead` in it. */
  readonly src: string | null;
  readonly instead?: ReactNode;
  /** What the player wears. */
  readonly loadout: PublicLoadout | undefined;
  readonly rankBadge?: RankBadgeId | null | undefined;
  /** Written on the avatar, at its bottom. */
  readonly name?: ReactNode;
  /** The title they earned: one they wear takes its place. */
  readonly title?: string | null | undefined;
  /** A passing word under the name, such as "Disconnected". */
  readonly status?: string | undefined;
  /** A passing sign under the name that has a look of its own; `null`: none now. */
  readonly chip?: ReactNode;
  readonly isTurn?: boolean;
  readonly isDealer?: boolean;
  readonly isWinner?: boolean;
  /** The tricks they have won this round, in a game that has them: what they wear may answer one more. */
  readonly tricks?: number;
  /** Drawn faded. */
  readonly isAway?: boolean;
  /** In a list: the player who looks at it. */
  readonly isOwn?: boolean;
  /** In a list: the picture's width and height, known before it loads. */
  readonly listSize?: number;
  /** Who it is, for assistive technology, where the name is not written on it. */
  readonly label?: string | undefined;
  readonly wrapClass?: string | undefined;
  /** Where it stands. */
  readonly style?: CSSProperties;
  /** Other signs on the circle's edge. */
  readonly children?: ReactNode;
}

/**
 * A player's avatar: the round picture, the frame they wear, the rank badge, the crest
 * of their team at a table, and the name written on it. The frame is the circle's sibling: the circle cuts off
 * whatever leaves it. With a frame the circle shrinks into the frame's opening,
 * and the name stays where it was, over the frame. Without one nothing differs
 * from an avatar that never knew of frames. In a circle too small for it, a list's
 * too, the frame is a ring of its colour. A nameplate reaches out of the circle as
 * well: a name on one stands in the same layer over it, with a frame or without.
 */
export function PlayerAvatar(props: PlayerAvatarProps) {
  const { place, src, loadout, isTurn, isDealer, isWinner, isAway, style } = props;
  const { wrap, circle, picture, size, frameSize = size, words, crest: hasCrest }: AvatarPlace = PLACES[place];
  const opener = props.onOpen === undefined || props.openLabel === undefined ? null : <OpenPlayer onOpen={props.onOpen} openLabel={props.openLabel} />;
  const frame = wornFrame(loadout);
  if (wrap === undefined) {
    const image = <ListPicture className={circle} src={src && sizedAvatar(src, props.listSize ?? size)} ring={frame && ringOf(frame, size)} size={props.listSize} isOwn={props.isOwn} />;
    return opener === null ? image : <div className="opensPlayer">{image}{opener}</div>;
  }
  const framed = frame !== undefined && size >= SMALLEST_PICTURED;
  const plate = drawnPlate(loadout);
  const title = shownTitle(loadout, props.title);
  const plated = plate !== undefined && (words === "name" || (words === "title" && Boolean(title)));
  const caption = words && <Caption {...props} title={title} words={words} worn={frame !== undefined || plated} framed={framed} plate={plate} />;
  return (
    <div
      className={classes(wrap, props.wrapClass, framed && "avatarFramed", plated && "avatarPlated")}
      style={framed ? { ...style, ...openingOf(frame, size, frameSize) } : style}
    >
      <Framed id={framed ? frame.id : undefined} width={frameSize} signs={classes("frameImg", isDealer && "dealer", isTurn && "turn", isWinner && "winner", isAway && "disconnected")} isTurn={isTurn} tricks={props.tricks}>
        <div
          className={classes(circle, src !== null && "hasAvatar", isTurn && "active", isDealer && "dealer", isWinner && "winnerGlow", isAway && "disconnected", framed && "framedCircle")}
          style={frame === undefined || framed ? undefined : ringOf(frame, size)}
          aria-label={props.label}
          aria-hidden={place === "waitingRoom" || undefined}
        >
          {src === null ? props.instead : <FacePicture className={picture} src={src} shownPx={size} />}
          {framed || plated ? null : caption}
        </div>
      </Framed>
      {framed || plated ? <div className="nameLayer">{caption}</div> : null}
      <AvatarRankBadge badge={props.rankBadge} />
      {hasCrest && <SeatCrest look={loadout} />}
      {props.children}
      {opener}
    </div>
  );
}

/** The circle with the frame round it that is worn, if one is. `signs`: the classes of its picture. */
function Framed({ id, width, signs, isTurn = false, tricks, children }: {
  readonly id: string | undefined;
  readonly width: number;
  readonly signs: string;
  readonly isTurn: boolean | undefined;
  readonly tricks: number | undefined;
  readonly children: ReactNode;
}) {
  const isLiving = isLivingFrame(id);
  const className = isLiving ? `${signs} ofCrystal` : signs;
  // A dense screen has more pixels than the table's measures say.
  const picture = id === undefined ? null : <img className={className} src={framePath(id, width)} srcSet={`${framePath(id, 2 * width)} 2x`} alt="" aria-hidden="true" />;
  return isLiving ? <LivingFrame className={className} still={picture} isTurn={isTurn} tricks={tricks}>{children}</LivingFrame> : <>{children}{picture}</>;
}

/** A long list's pictures load as they come near the screen. */
function ListPicture({ className, src, ring, size, isOwn }: {
  readonly className: string;
  readonly src: string | null;
  readonly ring: CSSProperties | undefined;
  readonly size: number | undefined;
  readonly isOwn: boolean | undefined;
}) {
  return (
    <img
      className={className}
      // Two rings in so small a circle would only blur: the frame's stands alone.
      data-own={(isOwn && ring === undefined) || undefined}
      style={ring}
      src={src ?? undefined}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

/** With more letters than this a title is wider than a phone's circle is at its foot. */
const LONG_TITLE = 14;

interface CaptionProps extends PlayerAvatarProps {
  readonly words: "name" | "title";
  /** A frame is worn, as a picture or as a ring, or a nameplate. */
  readonly worn: boolean;
  readonly framed: boolean;
  readonly plate: string | undefined;
}

/**
 * What is written on the avatar. Over a frame the name needs a ground of its own: the nameplate worn,
 * or a plain dark one. Who wears either has one line under the name at the most. Where only the title
 * is written, the nameplate is behind that.
 */
function Caption({ words, name, title, loadout, status, chip, isTurn = false, tricks, worn, framed, plate }: CaptionProps) {
  const ground = { plate, atTable: { isTurn, tricks } };
  if (words === "title") return <TitleAlone title={title} loadout={loadout} {...ground} />;
  const written = <div className={classes("profileName", isTurn && "activeName")}>{name}</div>;
  return (
    <div className="profileBottom">
      {framed || plate !== undefined ? <OnPlate {...ground}>{written}</OnPlate> : written}
      {worn && (status || chip) ? null : <TitleLine title={title} loadout={loadout} />}
      {status ? <div className="mpSeatStatus">{status}</div> : null}
      {chip}
    </div>
  );
}

interface Ground {
  readonly plate: string | undefined;
  readonly atTable: AtTable;
}

function OnPlate({ plate, atTable, children }: Ground & { readonly children: ReactNode }) {
  return (
    <div className="plateBox plate" data-plate={plate}>
      {isCrystalPlate(plate) ? <CrystalPlate atTable={atTable} /> : null}
      {children}
    </div>
  );
}

function TitleLine({ title, loadout }: Pick<CaptionProps, "title" | "loadout">) {
  return title ? <div className="profileTitle"><TitleWords loadout={loadout}>{title}</TitleWords></div> : null;
}

function TitleAlone({ title, loadout, plate, atTable }: Ground & Pick<CaptionProps, "title" | "loadout">) {
  if (!title) return null;
  const shown = <TitleWords loadout={loadout}>{title}</TitleWords>;
  return (
    <span className={classes("mpmProfileTitle", plate && "plate")} data-plate={plate} data-long={title.length > LONG_TITLE || undefined}>
      {isCrystalPlate(plate) ? <OnCrystalPlate atTable={atTable}>{shown}</OnCrystalPlate> : shown}
    </span>
  );
}

/** The title shown, in the look it has of its own: most are plain words, and then nothing is drawn around them. */
export function TitleWords({ loadout, children }: { readonly loadout: PublicLoadout | undefined; readonly children: string }) {
  const look = titleLook(loadout?.title);
  return look === undefined ? children : <span className="titleLook" data-title={look}>{children}</span>;
}

interface WornFrame extends FrameArt {
  readonly id: string;
}

function wornFrame(loadout: PublicLoadout | undefined): WornFrame | undefined {
  const id = loadout?.frame;
  const art = id === undefined ? undefined : frameArt(id);
  return id === undefined || art === undefined ? undefined : { id, ...art };
}

/** For the stylesheet, as parts of the avatar's box: the frame's opening, and the whole frame. */
function openingOf({ hole }: FrameArt, size: number, frameSize: number): CSSProperties {
  return { "--frame-hole": (hole * frameSize) / size, "--frame-size": frameSize / size } as CSSProperties;
}

function ringOf({ ring }: FrameArt, size: number): CSSProperties {
  return { borderColor: ring, borderWidth: Math.max(2, size * 0.045) };
}

function classes(...names: readonly (string | false | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
