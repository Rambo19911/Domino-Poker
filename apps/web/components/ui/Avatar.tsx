"use client";

import { useState, type CSSProperties } from "react";

/**
 * A round picture of a player. Without a picture, or when the picture does not
 * load, it shows the name's initials on a colour taken from the name; without
 * a name, a plain figure. Decorative: the name is always written beside it.
 */
export function Avatar({
  name,
  src,
  size = 38,
  own = false
}: {
  readonly name: string | null;
  readonly src?: string | null;
  /** Diameter in pixels. */
  readonly size?: number;
  /** The viewer's own avatar: ringed in the accent colour. */
  readonly own?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const picture = src !== undefined && src !== null && src !== failedSrc ? src : null;
  const style = { "--avatar-size": `${size}px`, "--avatar-hue": hueOf(name ?? "") } as CSSProperties;
  return (
    <span className="uiAvatar" data-own={own || undefined} style={style} aria-hidden="true">
      {picture !== null ? (
        <img src={picture} alt="" draggable={false} onError={() => setFailedSrc(picture)} />
      ) : name !== null && initialsOf(name) !== "" ? (
        initialsOf(name)
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="9" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0z" />
        </svg>
      )}
    </span>
  );
}

/** The first two letters or digits of a name, in capitals. */
export function initialsOf(name: string): string {
  return Array.from(name.replace(/[^\p{L}\p{N}]/gu, "")).slice(0, 2).join("").toUpperCase();
}

/** A hue from 0 to 359 that is always the same for the same name. */
export function hueOf(name: string): number {
  let hash = 0;
  for (const letter of name) {
    hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 360;
  }
  return hash;
}
