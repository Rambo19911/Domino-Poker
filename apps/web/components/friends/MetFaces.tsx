"use client";

import type { social } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { PlayerAvatar } from "../PlayerAvatar";

export interface MetFacesProps {
  readonly person: social.Person;
  /** The player's own picture. */
  readonly ownAvatar: string | null;
  /** The diameter of a face; `--face` in the style sheet is the same. */
  readonly size: number;
}

/** Two who are friends now. What it stands in has `data-moves` as long as the player's own face may come to the other one's, and a light go round both. */
export function MetFaces({ person, ownAvatar, size }: MetFacesProps) {
  return (
    <span className="metFaces">
      <i />
      <PlayerAvatar place="cup" src={avatarUrl(person.avatar)} loadout={undefined} listSize={size} />
      <PlayerAvatar place="cup" src={ownAvatar} loadout={undefined} listSize={size} />
    </span>
  );
}
