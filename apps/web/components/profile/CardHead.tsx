import type { PublicLoadout } from "@domino-poker/shared";

import { artPath } from "../../lib/store/shopArt";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";

/** The top of a player's card: the banner, and over its edge who it is. The store shows a banner on it. */
export function CardHead({ name, nameId, avatarSrc, loadout, title }: {
  readonly name: string;
  /** Where the name is the heading of a dialog. */
  readonly nameId?: string;
  /** Null: not known yet. */
  readonly avatarSrc: string | null;
  readonly loadout: PublicLoadout;
  /** The one shown; null: none. */
  readonly title: string | null;
}) {
  return (
    <div className="cardHead">
      <CardBanner id={loadout.banner} />
      <div className="cardPerson">
        <PlayerAvatar place="lobby" src={avatarSrc} loadout={loadout} />
        <div className="cardWords">
          <PlayerName as={nameId === undefined ? "span" : "h2"} id={nameId} variant="full" loadout={loadout} className="cardName" data-long={name.length > LONG_NAME || undefined}>
            {name}
          </PlayerName>
          {title === null ? null : <span className="cardTitle">{title}</span>}
        </div>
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
