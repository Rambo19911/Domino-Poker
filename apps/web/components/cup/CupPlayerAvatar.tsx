"use client";

import type { cup } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";

/**
 * A round picture of a person in the cup, drawn as every other game draws it:
 * the picture of the account's avatar key, the default preset too, never
 * initials or an empty circle. It keeps its size before it loads and loads as
 * it comes near the screen, for the long lists. Decorative: the name is always
 * written beside it.
 */
export function CupAvatar({ src, size, own = false }: { readonly src: string; readonly size: number; readonly own?: boolean }) {
  return (
    <img
      className="cupAvatar"
      data-own={own || undefined}
      src={src}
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

/** A person of the cup's lists, by the avatar key the live topics carry. */
export function CupPlayerAvatar({ player, size, own = false }: { readonly player: cup.LivePlayer; readonly size: number; readonly own?: boolean }) {
  // The avatar-sizes branch adds small pictures (48 and 96 px): pass `size` to avatarUrl here once it lands.
  return <CupAvatar src={avatarUrl(player.a)} size={size} own={own} />;
}
