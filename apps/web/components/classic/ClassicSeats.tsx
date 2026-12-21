import type { CSSProperties, ReactNode } from "react";
import type { Hand, Seat } from "@domino-poker/core/classic";

import type { Verdict } from "../../lib/classic/spView";
import { stackRects, type BotSeatPlace, type Rect, type Stack } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import { HiddenTile } from "../DominoTileView";
import { ClassicTile } from "./ClassicTile";

/** A rectangle of the table as a style. */
export function box(r: Rect): CSSProperties {
  return { left: r.x, top: r.y, width: r.w, height: r.h };
}

/** The player's look on a seat: as Domino Poker draws it (`PlayerSeat`, `humanProfileOf`). */
export interface Person {
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly title: string | null;
}

/**
 * A profile circle as the Domino Poker table draws it (`PlayerProfile`): the avatar if
 * the account has one, the name at the bottom, the title under it; the ring lit on the
 * seat's turn. Under the name: "Pass", or the hand's pips at the round's end.
 */
export function Profile({
  person,
  place,
  active,
  chip,
  count
}: {
  readonly person: Person;
  readonly place: Rect;
  readonly active: boolean;
  readonly chip: ReactNode;
  readonly count: number | null;
}) {
  return (
    <div className="playerProfileWrap classicProfile" style={box(place)}>
      <div className={`playerProfile${person.avatarUrl ? " hasAvatar" : ""}${active ? " active" : ""}`}>
        {person.avatarUrl ? <img className="profileAvatarImage" src={person.avatarUrl} alt="" aria-hidden="true" /> : null}
        <div className="profileBottom">
          <div className={`profileName${active ? " activeName" : ""}`}>{person.name}</div>
          {person.title ? <div className="profileTitle">{person.title}</div> : null}
          {chip}
        </div>
      </div>
      {count === null ? null : (
        <span className="classicCount" aria-hidden="true">
          {count}
        </span>
      )}
    </div>
  );
}

/** "Pass" over a seat that cannot play, or what its hand gave at the round's end. */
export function SeatChip({
  seat,
  passing,
  verdict,
  t
}: {
  readonly seat: Seat;
  readonly passing: boolean;
  readonly verdict: Verdict | null;
  readonly t: ClassicTexts;
}) {
  if (passing) {
    return <span className="classicChip pass">{t("pass")}</span>;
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

/** A hand's tiles face up, in a stack's places. */
export function OpenTiles({ hand, stack }: { readonly hand: Hand; readonly stack: Stack }) {
  return stackRects(stack, hand.length).map((r, i) => {
    const tile = hand[i]!;
    return (
      <ClassicTile
        key={`${tile.side1}-${tile.side2}`}
        className="classicOpen"
        first={tile.side1}
        second={tile.side2}
        lying={stack.lying}
        size={stack.lying ? r.h : r.w}
        style={{ left: r.x, top: r.y }}
      />
    );
  });
}

/** A bot's tiles face down: the Domino Poker stack on a computer, small backs on a phone. */
function Backs({ count, place, phone }: { readonly count: number; readonly place: BotSeatPlace; readonly phone: boolean }) {
  return stackRects(place.backs, count).map((r, i) =>
    phone ? (
      <span key={i} className="classicBack" style={box(r)} />
    ) : (
      <HiddenTile key={i} orientation={r.w > r.h ? "horizontal" : "vertical"} style={{ left: r.x, top: r.y }} />
    )
  );
}

/** A bot's seat: its profile and its tiles, face down while the round is played and open after it. */
export function BotSeat({
  seat,
  place,
  hand,
  open,
  active,
  phone,
  chip
}: {
  readonly seat: 1 | 2 | 3;
  readonly place: BotSeatPlace;
  readonly hand: Hand;
  readonly open: boolean;
  readonly active: boolean;
  readonly phone: boolean;
  readonly chip: ReactNode;
}) {
  return (
    <div className="classicSeat" data-seat={seat}>
      <Profile
        person={{ name: `AI ${seat}`, avatarUrl: null, title: null }}
        place={place.profile}
        active={active}
        chip={chip}
        count={phone && !open ? hand.length : null}
      />
      {open ? <OpenTiles hand={hand} stack={place.open} /> : <Backs count={hand.length} place={place} phone={phone} />}
    </div>
  );
}
