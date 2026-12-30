"use client";

import type { social } from "@domino-poker/shared";
import { useId, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { accountOf } from "../../lib/profile/player";
import { PlayerAvatar } from "../PlayerAvatar";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { OnlineSign } from "../ui/OnlineSign";

export interface PersonRowProps {
  readonly person: social.Person;
  /** Under the name: where they are, or what is between them and the reader. Null: nothing stands there. */
  readonly line?: string | null | undefined;
  /** Right behind that line. A long line is cut, this never is. */
  readonly after?: ReactNode;
  /** In the place of the line: more than a sentence. */
  readonly under?: ReactNode;
  readonly faceSize?: number;
  /** In the place of the line: why what the player has just done to them came to nothing. */
  readonly problem?: string | null | undefined;
  /** They wait for the player's yes or no. */
  readonly asks?: boolean | undefined;
  /** Whether they are here: a dot on their face, or a paler row. `said`: in a word, for who hears the page or points at the row. Undefined: not known, and nothing is shown of it. */
  readonly presence?: { readonly isHere: boolean; readonly said: string } | undefined;
  /** The row is there for its buttons alone: a press beside them does not open the card. */
  readonly isPlain?: boolean;
  /** What can be done, at the end of the row. `nameId`: the element with the name, for a button that is of this person. */
  readonly actions?: (nameId: string) => ReactNode;
}

/** Somebody in a list. A press anywhere on the row but on its buttons opens their card (`PlayerWindows` around the list). */
export function PersonRow({ person: { u, name, avatar }, line, after, under, faceSize = 44, problem, asks = false, presence, isPlain = false, actions }: PersonRowProps) {
  const nameId = useId();
  const avatarSrc = avatarUrl(avatar);
  const opener = usePlayerOpener()(accountOf(u, { name, avatarSrc, loadout: undefined }));
  return (
    <li className="personRow" data-online={presence?.isHere} data-asks={asks || undefined} title={presence && `${name} · ${presence.said}`}>
      <span className="personFace">
        <PlayerAvatar place="cup" src={avatarSrc} loadout={undefined} listSize={faceSize} />
        {presence?.isHere ? <OnlineSign said={presence.said} /> : null}
      </span>
      <span className="personWords">
        <b id={nameId}>{name}</b>
        {presence?.isHere === false ? <span className="srOnly">{presence.said}</span> : null}
        {problem ? (
          <small className="personProblem" role="alert">{problem}</small>
        ) : line == null ? (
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
