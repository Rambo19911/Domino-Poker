import type { CSSProperties, ReactNode } from "react";
import { tileKey, type DominoTile } from "@domino-poker/core";
import type { Hand, Seat } from "@domino-poker/core/classic";

import { playerAt } from "../../lib/classic/players";
import type { Person, SeatLook, ShownHand, Verdict } from "../../lib/classic/scene";
import { heldRects, stackRects, type Rect, type Stack, type TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { Locale } from "../../lib/i18n";
import { backArt, isFrozenCrest } from "../../lib/store/shopArt";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import type { TileChoice } from "../../lib/tileLook";
import { BotMark } from "../cup/BotMark";
import { FrozenHand } from "../crystal/FrozenHand";
import { HiddenTile } from "../DominoTileView";
import { AutoPlayMark } from "../mp/AutoPlayMark";
import { TurnedUp } from "../mp/LightningTiles";
import { TURNS } from "../mp/OtherHand";
import { PlayerAvatar } from "../PlayerAvatar";
import { usePlayerOpener } from "../profile/PlayerWindows";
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
 * bot has a robot in its circle.
 * Under the name: "Pass", the turn's seconds, or the hand's pips at the round's end;
 * for who wears a frame, in the title's place. A phone's circle is too small for a
 * frame's picture: it has a ring; and for a title, which a bot does not show there.
 */
export function Profile({
  look,
  at,
  place,
  phone,
  active,
  chip,
  count
}: {
  readonly look: SeatLook;
  /** Where they sit, once a match is on. */
  readonly at?: Seat;
  readonly place: Rect;
  readonly phone: boolean;
  readonly active: boolean;
  readonly chip: ReactNode;
  readonly count: number | null;
}) {
  const { person } = look;
  const openerOf = usePlayerOpener();
  return (
    <PlayerAvatar
      place={phone ? "classicPhone" : "table"}
      wrapClass="classicProfile"
      style={box(place)}
      src={person.avatarUrl}
      instead={look.isBot ? <BotMark atTable /> : null}
      loadout={phone && look.isBot ? { ...person.loadout, title: undefined } : person.loadout}
      name={person.name}
      title={person.title}
      chip={chip}
      isTurn={active}
      {...openerOf(playerAt(look), at)}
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
export function ClassicBack({ back, crest, place, phone }: { readonly back: string | undefined; readonly crest?: string | undefined; readonly place: Rect; readonly phone: boolean }) {
  const art = backArt(back);
  if (phone) {
    return <span className={`classicBack${art === undefined ? "" : " worn"}`} style={{ ...box(place), backgroundColor: art?.color }} />;
  }
  // A picture has one shape: its tile keeps that also where the place is taller.
  const { left, top, ...size } = box(place);
  return <HiddenTile orientation={place.w > place.h ? "horizontal" : "vertical"} back={back} crest={crest} style={{ left, top, ...(art === undefined ? size : {}) }} />;
}

/** How many tiles a hand shown on the table holds. */
export function countOf(hand: ShownHand): number {
  return typeof hand === "number" ? hand : hand.length;
}

/** The hand of a player who is not the viewer: how many tiles it has, and those that Lightning opened. Nothing drawn here tells which tiles the others are. */
export function HeldTiles({ seat, count, opened, person, places, phone, locale, isTurn = false }: {
  readonly seat: Seat;
  readonly count: number;
  readonly opened: readonly DominoTile[];
  readonly person: Person;
  readonly places: TablePlaces;
  readonly phone: boolean;
  readonly locale: Locale;
  readonly isTurn?: boolean;
}) {
  const at = heldRects(places, seat, count, opened.length);
  const back = person.loadout?.back;
  const crest = useWornCrest(person.loadout)?.code;
  return (
    <>
      {at.open.map((r, nth) => (
        <OpenClassicTile key={tileKey(opened[nth]!)} tile={opened[nth]!} person={person} place={r} phone={phone} locale={locale} />
      ))}
      {!phone && isFrozenCrest(back) ? (
        <FrozenHand spots={at.backs.map(({ x, y }) => ({ left: x, top: y }))} turn={TURNS[seat]} crest={crest} isTurn={isTurn} />
      ) : (
        at.backs.map((r, nth) => <ClassicBack key={nth} back={back} place={r} phone={phone} />)
      )}
    </>
  );
}

/** A computer's tile face down is a little wider than one face up. */
const BACK_WIDTH = 80;

function OpenClassicTile({ tile, person, place, phone, locale }: { readonly tile: DominoTile; readonly person: Person; readonly place: Rect; readonly phone: boolean; readonly locale: Locale }) {
  const [short, long] = [Math.min(place.w, place.h), Math.max(place.w, place.h)];
  const back = phone ? { x: 0, y: 0, w: short, h: long } : { x: (short - BACK_WIDTH) / 2, y: 0, w: BACK_WIDTH, h: long };
  return (
    <TurnedUp labels={{ localeCode: locale }} name={person.name} tile={tile} lying={place.w > place.h} className="classicTurned" style={{ ...box(place), fontSize: short }}>
      <ClassicBack back={person.loadout?.back} crest={useWornCrest(person.loadout)?.code} place={back} phone={phone} />
      <ClassicTile first={tile.side1} second={tile.side2} look={person.loadout} />
    </TurnedUp>
  );
}

/**
 * Another seat: its profile and its tiles, face down while the round is played and
 * open after it. `opened`: those that Lightning turned up before that.
 */
export function OtherSeat({
  seat,
  look,
  places,
  hand,
  opened,
  open,
  active,
  phone,
  chip,
  locale
}: {
  readonly seat: 1 | 2 | 3;
  readonly look: SeatLook;
  readonly places: TablePlaces;
  readonly hand: ShownHand;
  readonly opened: readonly DominoTile[];
  readonly open: boolean;
  readonly active: boolean;
  readonly phone: boolean;
  readonly chip: ReactNode;
  readonly locale: Locale;
}) {
  const faceUp = open && typeof hand !== "number";
  const place = places.seats[seat];
  return (
    <div className="classicSeat" data-seat={seat}>
      <Profile look={look} at={seat} place={place.profile} phone={phone} active={active} chip={chip} count={phone && !faceUp ? countOf(hand) : null} />
      {faceUp ? <OpenTiles hand={hand} stack={place.open} look={look.person.loadout} /> : <HeldTiles seat={seat} count={countOf(hand)} opened={opened} person={look.person} places={places} phone={phone} locale={locale} isTurn={active} />}
    </div>
  );
}
