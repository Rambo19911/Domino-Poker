"use client";

import type { social } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { FriendTexts } from "../../lib/friends/texts";
import { useSocial } from "../../lib/social/useSocial";
import { PlayerAvatar } from "../PlayerAvatar";
import { OnlineSign } from "../ui/OnlineSign";

/** Somebody's picture, with the dot when they are here. Of a stranger it is not known, and then nothing is said of it. */
export function LetterFace({ person, size, words }: { readonly person: social.Person; readonly size: number; readonly words: FriendTexts }) {
  const isHere = useSocial((line) => line?.online.has(person.u) ?? false);
  return (
    <span className="personFace">
      <PlayerAvatar place="cup" src={avatarUrl(person.avatar)} loadout={undefined} listSize={size} />
      {isHere ? <OnlineSign said={words("online")} /> : null}
    </span>
  );
}
