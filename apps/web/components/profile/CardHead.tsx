import type { PublicLoadout } from "@domino-poker/shared";
import type { ReactNode } from "react";

import { artPath } from "../../lib/store/shopArt";
import { PlayerAvatar, TitleWords } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";

/** The top of a player's card: the banner, and over its edge who it is. The store shows a banner on it. */
export function CardHead({ name, nameId, avatarSrc, loadout, title, badge = null, tree = null, team = null }: {
  readonly name: string;
  /** Where the name is the heading of a dialog. */
  readonly nameId?: string;
  /** Null: not known yet. */
  readonly avatarSrc: string | null;
  readonly loadout: PublicLoadout;
  /** The one shown; null: none. */
  readonly title: string | null;
  /** After the name. */
  readonly badge?: ReactNode;
  /** At the end of the row, on the avatar's ground. */
  readonly tree?: ReactNode;
  /** Under the name and the title. */
  readonly team?: ReactNode;
}) {
  return (
    <div className="cardHead">
      <CardBanner id={loadout.banner} />
      <div className="cardPerson">
        <PlayerAvatar place="lobby" src={avatarSrc} loadout={loadout} />
        <div className="cardWords">
          <div className="cardNameLine">
            <PlayerName as={nameId === undefined ? "span" : "h2"} id={nameId} variant="full" loadout={loadout} className="cardName" data-long={name.length > LONG_NAME || undefined}>
              {name}
            </PlayerName>
            {badge}
          </div>
          {title === null ? null : <span className="cardTitle"><TitleWords loadout={loadout}>{title}</TitleWords></span>}
        </div>
        {tree}
        {team}
      </div>
    </div>
  );
}

/** With more letters than this a name is too wide for a phone's card in its usual size. */
const LONG_NAME = 12;

/** Without a banner, or with one this version does not know, the standard ground. */
export function CardBanner({ id }: { readonly id: string | undefined }) {
  const picture = id === undefined ? undefined : artPath(id);
  return <div className="cardBanner">{picture === undefined ? null : <img src={picture} alt="" draggable={false} />}</div>;
}
