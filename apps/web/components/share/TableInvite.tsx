"use client";

import type { RoomView } from "@domino-poker/shared";
import type { ReactNode } from "react";

import type { FriendTexts } from "../../lib/friends/texts";
import type { AppStrings } from "../../lib/i18n";
import { seatsToInvite, tableLink } from "../../lib/mp/roomInvite";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import { SHARING_IMAGES, SITE_NAME } from "../../lib/site";
import { useUpdateState } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Presence } from "../usePresence";
import { ShareButton } from "./ShareButton";
import { ShareWindow } from "./ShareWindow";
import { useOwnCode } from "./useOwnCode";
import { useShare } from "./useShare";

/** What a player needs to invite a friend to a table. */
export interface Inviting {
  readonly audio: AudioSettings;
  readonly words: FriendTexts;
  /** Null: a guest, or not known yet. */
  readonly ownCode: string | null;
}

/** Undefined until the words are there. They and the code are fetched with the lobby, so that the room a host makes has its button at once. */
export function useInviting(audio: AudioSettings, authToken: string | null): Inviting | undefined {
  const { locale } = useUpdateState();
  const words = useFriendWords(true, locale);
  const ownCode = useOwnCode(authToken);
  return words === null ? undefined : { audio, words, ownCode };
}

const NOBODY = { button: () => null, window: null };

/** Inviting friends to a room that waits. `button`: for beside the code, or for a seat; null where there is nobody to invite. */
export function useTableInvite(
  inviting: Inviting | undefined,
  { room, me, labels: t }: { readonly room: RoomView; readonly me: string | undefined; readonly labels: AppStrings }
): { readonly button: (place: "code" | number) => ReactNode; readonly window: ReactNode } {
  const { share, isOpen, close } = useShare();
  if (inviting === undefined) return NOBODY;

  const { audio, words, ownCode } = inviting;
  const seats = seatsToInvite(room, me);
  const shared = { sentence: words("previewTable"), address: tableLink(room.code, ownCode) };
  const press = (): void => {
    audio.play("uiClick");
    share(shared);
  };
  return {
    button: (place) =>
      (place === "code" ? seats.length > 0 : seats.includes(place)) ? (
        <ShareButton className={place === "code" ? "mpRoomButton mpRoomStart" : "mpRoomButton"} label={words("invite")} onPress={press} />
      ) : null,
    window: (
      <Presence open={isOpen}>
        <ShareWindow
          {...shared}
          audio={audio}
          labels={t}
          title={words("inviteTitle")}
          addressName={words("tableLink")}
          image={SHARING_IMAGES.table}
          note={room.entryFee > 0 ? `${SITE_NAME}. ${t.mpEntryFee}: ${room.entryFee}` : words("previewAbout", { game: SITE_NAME })}
          onClose={close}
        />
      </Presence>
    )
  };
}
