import { avatarFilePath, DEFAULT_AVATAR_ID, SMALL_AVATAR_SIZES, type PublicKey } from "@domino-poker/shared";

import { httpBase } from "./authApi";

/**
 * Atrisina avatar vērtību uz attēla URL (Fāze 5 — custom avatari):
 *   - preset id (`avatar-NN`) → Next.js `public/` SVG;
 *   - `'custom'` (paša lietotāja) → serve URL ar paša `publicKey` + versiju;
 *   - `'custom:<key>:<version>'` (serveris iekodē sēdvietām un sarakstiem) → serve URL.
 *
 * `'custom'` bez `ownKey` (nav konteksta) → noklusējuma preset (drošs fallback,
 * nekad nesalūzis attēls).
 */
export function avatarUrl(avatar: string, ownKey?: PublicKey, ownVersion?: number): string {
  if (avatar.startsWith("custom:")) {
    const parts = avatar.split(":");
    const key = parts[1] ?? "";
    const version = parts[2] ?? "";
    return `${httpBase()}/auth/avatar/${encodeURIComponent(key)}?v=${encodeURIComponent(version)}`;
  }
  if (avatar === "custom") {
    if (ownKey !== undefined) {
      return `${httpBase()}/auth/avatar/${encodeURIComponent(ownKey)}?v=${ownVersion ?? ""}`;
    }
    return avatarFilePath(DEFAULT_AVATAR_ID);
  }
  return avatarFilePath(avatar);
}

/**
 * The same picture in the smallest size that is sharp where it is shown `shownPx` wide, on a screen
 * with two pixels to one. Shown large, or a drawing of ours: as it is, so a copy a browser has is used.
 */
export function sizedAvatar(src: string, shownPx: number): string {
  const size = SMALL_AVATAR_SIZES.find((each) => each >= 2 * shownPx);
  return size === undefined || !src.includes("/auth/avatar/") ? src : `${src}&s=${size}`;
}
