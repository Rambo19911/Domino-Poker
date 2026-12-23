"use client";

import type { cup, PublicLoadout } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { accountOf } from "../../lib/profile/player";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { PlayerAvatar } from "../PlayerAvatar";
import type { PlayerOpener } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";

interface CupAvatarProps extends Partial<PlayerOpener> {
  readonly src: string;
  readonly size: number;
  /** The one who looks: ringed in the accent, unless they wear a frame. */
  readonly own?: boolean;
  readonly loadout?: PublicLoadout | undefined;
}

/**
 * A round picture of a person in the cup, drawn as every other game draws it:
 * the picture of the account's avatar key, the default preset too, never
 * initials or an empty circle. It keeps its size before it loads and loads as
 * it comes near the screen, for the long lists. A frame is a ring of its colour.
 * Decorative: the name is always written beside it.
 */
export function CupAvatar({ src, size, own = false, loadout, ...opener }: CupAvatarProps) {
  return <PlayerAvatar place="cup" src={src} loadout={loadout} listSize={size} isOwn={own} {...opener} />;
}

/** The one at this screen, as they look now. */
export function CupOwnAvatar({ src, size }: { readonly src: string; readonly size: number }) {
  return <CupAvatar src={src} size={size} loadout={useLoadout()} own />;
}

/**
 * A person of the cup's lists, by the avatar key the live topics carry; only the champions' list says what they wear.
 * It opens their card, but for one drawn on something that is a button itself (`isPicture`).
 */
export function CupPlayerAvatar({ player, size, own = false, isPicture = false }: {
  readonly player: cup.LivePlayer & Pick<cup.ChampionRow, "loadout">;
  readonly size: number;
  readonly own?: boolean;
  readonly isPicture?: boolean;
}) {
  const openerOf = usePlayerOpener();
  // The avatar-sizes branch adds small pictures (48 and 96 px): pass `size` to avatarUrl here once it lands.
  const src = avatarUrl(player.a);
  const opener = isPicture ? undefined : openerOf(accountOf(player.u, { name: player.n, avatarSrc: src, loadout: player.loadout }));
  return <CupAvatar src={src} size={size} own={own} loadout={player.loadout} {...opener} />;
}

/** The room of the picture of one whose account is deleted, so that the names stand in line: there is no picture. */
export function GoneAvatar({ size }: { readonly size: number }) {
  return <span className="cupGone" style={{ width: size, height: size }} aria-hidden="true" />;
}
