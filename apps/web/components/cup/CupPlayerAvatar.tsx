"use client";

import { DEFAULT_AVATAR_ID, type cup } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { Avatar } from "../ui/Avatar";

/**
 * A person of the cup's lists: the picture they chose, loaded as it comes near
 * the screen; the default one, and any while it loads, as their initials on a
 * colour of their own, so a long list of new accounts is not one face repeated.
 */
export function CupPlayerAvatar({ player, size, own = false }: { readonly player: cup.LivePlayer; readonly size: number; readonly own?: boolean }) {
  // The avatar-sizes branch adds small pictures (48 and 96 px): pass `size` to avatarUrl here once it lands.
  const src = player.a === DEFAULT_AVATAR_ID ? null : avatarUrl(player.a);
  return <Avatar name={player.n} src={src} size={size} own={own} lazy />;
}
