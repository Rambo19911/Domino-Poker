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
  /** Right behind that line. A long line is cut, this never is. */
  readonly after?: ReactNode;
  /** In the place of the line: more than a sentence. */
  readonly under?: ReactNode;
  readonly faceSize?: number;
  /** In the place of the line: why what the player has just done to them came to nothing. */
  readonly problem?: string | null | undefined;
  /** They wait for the player's yes or no. */
  readonly asks?: boolean | undefined;
  /** Undefined: not known, and nothing is shown of it. */
  readonly isOnline?: boolean | undefined;
  /** The row is there for its buttons alone: a press beside them does not open the card. */
  readonly isPlain?: boolean;
  /** What can be done, at the end of the row. `nameId`: the element with the name, for a button that is of this person. */
  readonly actions?: (nameId: string) => ReactNode;
}

/** Somebody in a list. A press anywhere on the row but on its buttons opens their card (`PlayerWindows` around the list). */
export function PersonRow({ person: { u, name, avatar }, line, after, under, faceSize = 44, problem, asks = false, isOnline, isPlain = false, actions }: PersonRowProps) {
  const nameId = useId();
  const avatarSrc = avatarUrl(avatar);
  const opener = usePlayerOpener()(accountOf(u, { name, avatarSrc, loadout: undefined }));
  return (
    <li className="personRow" data-online={isOnline} data-asks={asks || undefined}>
      <span className="personFace">
        <PlayerAvatar place="cup" src={avatarSrc} loadout={undefined} listSize={faceSize} />
      </span>
      <span className="personWords">
        <b id={nameId}>{name}</b>
        {problem ? (
          <small className="personProblem" role="alert">{problem}</small>
        ) : line === undefined ? (
          under
        ) : (
          <small>
            <span>{line}</span>
            {after}
          </small>
        )}
      </span>
      {isPlain || opener === undefined ? null : <OpenPlayer {...opener} />}
      {actions?.(nameId)}
    </li>
  );
}
