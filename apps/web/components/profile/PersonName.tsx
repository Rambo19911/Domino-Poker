"use client";

import { accountOf } from "../../lib/profile/player";
import { OpenPlayer } from "./OpenPlayer";
import { usePlayerOpener } from "./PlayerWindows";

/** A person's name where they have no picture, as over a line of a chat: it opens their card when their account is known. */
export function PersonName({ name, publicKey }: { readonly name: string; readonly publicKey: unknown }) {
  const opener = usePlayerOpener()(accountOf(publicKey, { name, avatarSrc: null, loadout: undefined }));
  return opener === undefined ? name : <span className="opensPlayer">{name}<OpenPlayer {...opener} /></span>;
}
