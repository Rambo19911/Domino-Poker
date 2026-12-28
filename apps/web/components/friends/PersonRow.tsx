"use client";

import type { social } from "@domino-poker/shared";
import { useId, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { accountOf } from "../../lib/profile/player";
import { PlayerAvatar } from "../PlayerAvatar";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";

export interface PersonRowProps {
  readonly person: social.Person;
  /** Under the name: where they are, or what is between them and the reader. */
  readonly line?: string | undefined;
  /** Undefined: not known, and nothing is shown of it. */
  readonly isOnline?: boolean | undefined;
  /** What can be done, at the end of the row. `nameId`: the element with the name, for a button that is of this person. */
  readonly actions?: (nameId: string) => ReactNode;
}

/** Somebody in a list. A press anywhere on the row but on its buttons opens their card (`PlayerWindows` around the list). */
export function PersonRow({ person: { u, name, avatar }, line, isOnline, actions }: PersonRowProps) {
  const nameId = useId();
  const avatarSrc = avatarUrl(avatar);
  const opener = usePlayerOpener()(accountOf(u, { name, avatarSrc, loadout: undefined }));
  return (
    <li className="personRow" data-online={isOnline}>
      <span className="personFace">
        <PlayerAvatar place="cup" src={avatarSrc} loadout={undefined} listSize={44} />
      </span>
      <span className="personWords">
        <b id={nameId}>{name}</b>
        {line === undefined ? null : <small>{line}</small>}
      </span>
      {opener === undefined ? null : <OpenPlayer {...opener} />}
      {actions?.(nameId)}
    </li>
  );
}
