import type { CSSProperties, ReactNode } from "react";
import type { Hand, Seat } from "@domino-poker/core/classic";

import type { Person, SeatLook, ShownHand, Verdict } from "../../lib/classic/scene";
import { stackRects, type BotSeatPlace, type Rect, type Stack } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import { backArt } from "../../lib/store/shopArt";
import type { TileChoice } from "../../lib/tileLook";
import { BotMark } from "../cup/BotMark";
import { HiddenTile } from "../DominoTileView";
import { AutoPlayMark } from "../mp/AutoPlayMark";
import { PlayerAvatar } from "../PlayerAvatar";
import { ClassicTile } from "./ClassicTile";

export type { Person };

/** A rectangle of the table as a style. */
export function box(r: Rect): CSSProperties {
  return { left: r.x, top: r.y, width: r.w, height: r.h };
}

/**
 * A profile circle as the Domino Poker table draws it (`PlayerProfile`): the avatar if
 * the account has one, the frame its player wears, the name at the bottom, the title
 * under it; the ring or the frame lit on the seat's turn; (A) on its edge while the server plays the seat for its person. A
 * room's bot has the robot of the rooms' list in its circle (`SeatLook.botMark`).
 * Under the name: "Pass", the turn's seconds, or the hand's pips at the round's end;
 * for who wears a frame, in the title's place. A phone's circle is too small for a
 * frame's picture: it has a ring; and for a title, which a bot does not show there.
 */
export function Profile({
  look,
  place,
  phone,
  active,
  chip,
  count
}: {
  readonly look: SeatLook;
  readonly place: Rect;
  readonly phone: boolean;
  readonly active: boolean;
  readonly chip: ReactNode;
  readonly count: number | null;
}) {
  const { person } = look;
  return (
    <PlayerAvatar
      place={phone ? "classicPhone" : "table"}
      wrapClass="classicProfile"
      style={box(place)}
      src={person.avatarUrl}
      instead={look.botMark ? <BotMark /> : null}
      loadout={phone && look.isBot ? { ...person.loadout, title: undefined } : person.loadout}
      name={person.name}
      title={person.title}
      chip={chip}
      isTurn={active}
    >
      <AutoPlayMark status={look.auto ? "auto_play" : "active"} />
      {count === null ? null : (
        <span className="classicCount" aria-hidden="true">
          {count}
        </span>
      )}
    </PlayerAvatar>
  );
}

/** "Pass" over a seat that cannot play, the seconds left on its turn, or what its hand gave at the round's end; `null`: nothing to say now. */
export function seatChip({
  seat,
  passing,
  verdict,
  seconds = null,
  t
}: {
  readonly seat: Seat;
  readonly passing: boolean;
  readonly verdict: Verdict | null;
  /** The turn's clock, on the seat whose turn it is. */
  readonly seconds?: number | null;
  readonly t: ClassicTexts;
}): ReactNode {
  if (passing) {
    return <span className="classicChip pass">{t("pass")}</span>;
  }
  if (seconds !== null) {
    return (
      <span className="classicChip clock" role="timer" aria-label={t("secondsLeft", { seconds })}>
        {seconds}s
      </span>
    );
  }
  if (verdict === null) return null;
  if (verdict.kind !== "blockedTie" && verdict.winner === seat) {
    return <span className="classicChip gain">+{verdict.gain}</span>;
  }
  return (
    <span className="classicChip held" aria-label={t("handPips", { pips: verdict.pips[seat] })}>
      {verdict.pips[seat]}
    </span>
  );
}

/** A hand's tiles face up, in a stack's places, made of what its owner chose (`look`). */
export function OpenTiles({ hand, stack, look }: { readonly hand: Hand; readonly stack: Stack; readonly look: TileChoice | undefined }) {
  return stackRects(stack, hand.length).map((r, i) => {
    const tile = hand[i]!;
    return (
      <ClassicTile
        key={`${tile.side1}-${tile.side2}`}
        className="classicOpen"
        first={tile.side1}
        second={tile.side2}
        lying={stack.lying}
        look={look}
        size={stack.lying ? r.h : r.w}
        style={{ left: r.x, top: r.y }}
      />
    );
  });
}

/**
 * A tile face down, in the back its player wears: Domino Poker's tile on a computer,
 * on a phone a small one that has only the colour of the back.
 */
export function ClassicBack({ back, place, phone }: { readonly back: string | undefined; readonly place: Rect; readonly phone: boolean }) {
  const art = backArt(back);
  if (phone) {
    return <span className={`classicBack${art === undefined ? "" : " worn"}`} style={{ ...box(place), backgroundColor: art?.color }} />;
  }
  // A picture has one shape: its tile keeps that also where the place is taller.
  const { left, top, ...size } = box(place);
  return <HiddenTile orientation={place.w > place.h ? "horizontal" : "vertical"} back={back} style={{ left, top, ...(art === undefined ? size : {}) }} />;
}

/** How many tiles a hand shown on the table holds. */
export function countOf(hand: ShownHand): number {
  return typeof hand === "number" ? hand : hand.length;
}

/**
 * Another seat: its profile and its tiles, face down while the round is played and
 * open after it.
 */
export function OtherSeat({
  seat,
  look,
  place,
  hand,
  open,
  active,
  phone,
  chip
}: {
  readonly seat: 1 | 2 | 3;
  readonly look: SeatLook;
  readonly place: BotSeatPlace;
  readonly hand: ShownHand;
  readonly open: boolean;
  readonly active: boolean;
  readonly phone: boolean;
  readonly chip: ReactNode;
}) {
  const faceUp = open && typeof hand !== "number";
  return (
    <div className="classicSeat" data-seat={seat}>
      <Profile look={look} place={place.profile} phone={phone} active={active} chip={chip} count={phone && !faceUp ? countOf(hand) : null} />
      {faceUp ? <OpenTiles hand={hand} stack={place.open} look={look.person.loadout} /> : stackRects(place.backs, countOf(hand)).map((r, i) => <ClassicBack key={i} back={look.person.loadout?.back} place={r} phone={phone} />)}
    </div>
  );
}
