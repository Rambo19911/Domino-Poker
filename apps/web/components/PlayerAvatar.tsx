import type { PublicLoadout, RankBadgeId } from "@domino-poker/shared";
import type { CSSProperties, ReactNode } from "react";

import { MP_MOBILE_SIZE } from "../lib/mp/mobileLayout";
import { frameArt, framePath, type FrameArt } from "../lib/store/shopArt";
import { AvatarRankBadge } from "./AvatarRankBadge";

/** The class of each part of an avatar in one place, and its measures in that place's own pixels. */
interface AvatarPlace {
  readonly wrap: string;
  readonly circle: string;
  readonly picture?: string;
  /** Diameter of the circle. */
  readonly size: number;
  /** Width of a frame's picture: it may reach out over the circle's edge. */
  readonly frameSize: number;
}

const PLACES = {
  table: { wrap: "playerProfileWrap", circle: "playerProfile", picture: "profileAvatarImage", size: 144, frameSize: 164 },
  // The side seats touch the screen's edge: here a frame keeps inside the circle.
  phoneTable: {
    wrap: "mpmProfileWrap",
    circle: "mpmProfile",
    picture: "mpmProfileAvatar",
    size: MP_MOBILE_SIZE.profilePx,
    frameSize: MP_MOBILE_SIZE.profilePx
  },
  waitingRoom: { wrap: "avatarBadgeWrap", circle: "mpSeatAvatar", size: 54, frameSize: 54 }
} as const satisfies Record<string, AvatarPlace>;

/** The diameter of a table's avatar on a computer. */
export const TABLE_AVATAR_SIZE = PLACES.table.size;

/** In a smaller circle a frame's picture is only noise: a ring of its colour stands for it. */
const SMALLEST_PICTURED = 80;

export interface PlayerAvatarProps {
  readonly place: keyof typeof PLACES;
  /** The avatar's picture; `null`: an empty circle, or `instead` in it. */
  readonly src: string | null;
  readonly instead?: ReactNode;
  /** What the player wears. */
  readonly loadout: PublicLoadout | undefined;
  readonly rankBadge?: RankBadgeId | null | undefined;
  /** Written on the avatar, at its bottom. */
  readonly name?: ReactNode;
  readonly title?: string | null | undefined;
  /** A passing word under the name, such as "Disconnected". */
  readonly status?: string | undefined;
  readonly isTurn?: boolean;
  readonly isDealer?: boolean;
  readonly isWinner?: boolean;
  /** Drawn faded. */
  readonly isAway?: boolean;
  /** Who it is, for assistive technology, where the name is not written on it. */
  readonly label?: string | undefined;
  readonly wrapClass?: string | undefined;
  /** Where it stands. */
  readonly style?: CSSProperties;
  /** Other signs on the circle's edge. */
  readonly children?: ReactNode;
}

/**
 * A player's avatar: the round picture, the frame they wear, the rank badge and
 * the name written on it. The frame is the circle's sibling: the circle cuts off
 * whatever leaves it. With a frame the circle shrinks into the frame's opening,
 * and the name stays where it was, over the frame. Without one nothing differs
 * from an avatar that never knew of frames.
 */
export function PlayerAvatar(props: PlayerAvatarProps) {
  const { place, src, loadout, isTurn, isDealer, isWinner, isAway, style } = props;
  const { wrap, circle, picture, size, frameSize }: AvatarPlace = PLACES[place];
  const frame = wornFrame(loadout);
  const framed = frame !== undefined && size >= SMALLEST_PICTURED;
  const caption = <Caption {...props} framed={framed} />;
  return (
    <div
      className={classes(wrap, props.wrapClass, framed && "avatarFramed")}
      style={framed ? { ...style, ...openingOf(frame, size, frameSize) } : style}
    >
      <div
        className={classes(circle, src !== null && "hasAvatar", isTurn && "active", isDealer && "dealer", isWinner && "winnerGlow", isAway && "disconnected", framed && "framedCircle")}
        style={frame === undefined || framed ? undefined : ringOf(frame, size)}
        aria-label={props.label}
        aria-hidden={place === "waitingRoom" || undefined}
      >
        {src === null ? props.instead : <img className={picture} src={src} alt="" aria-hidden="true" />}
        {framed ? null : caption}
      </div>
      {framed ? (
        <>
          <img
            className={classes("frameImg", isDealer && "dealer", isTurn && "turn", isWinner && "winner", isAway && "disconnected")}
            src={framePath(frame.id, frameSize)}
            // A dense screen has more pixels than the table's measures say.
            srcSet={`${framePath(frame.id, 2 * frameSize)} 2x`}
            alt=""
            aria-hidden="true"
          />
          <div className="nameLayer">{caption}</div>
        </>
      ) : null}
      <AvatarRankBadge badge={props.rankBadge} />
      {props.children}
    </div>
  );
}

/** What is written on the avatar. Over a frame it needs a ground of its own, and has one line under the name at the most. */
function Caption({ place, name, title, status, isTurn, framed }: PlayerAvatarProps & { readonly framed: boolean }) {
  if (place === "waitingRoom") return null;
  if (place === "phoneTable") return title ? <span className="mpmProfileTitle">{title}</span> : null;
  const written = <div className={classes("profileName", isTurn && "activeName")}>{name}</div>;
  return (
    <div className="profileBottom">
      {framed ? <div className="plateBox plate">{written}</div> : written}
      {title && !(framed && status) ? <div className="profileTitle">{title}</div> : null}
      {status ? <div className="mpSeatStatus">{status}</div> : null}
    </div>
  );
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
