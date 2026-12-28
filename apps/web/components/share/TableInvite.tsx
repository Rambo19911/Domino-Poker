"use client";

import type { RoomView, social } from "@domino-poker/shared";
import type { ReactNode } from "react";

import type { FriendTexts } from "../../lib/friends/texts";
import { useCalling, type Calling } from "../../lib/friends/useCalling";
import { useSteady, useSteadyHand } from "../../lib/friends/useSteadyOrder";
import type { AppStrings, Locale } from "../../lib/i18n";
import { seatsToInvite, tableLink } from "../../lib/mp/roomInvite";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import { SHARING_IMAGES, SITE_NAME } from "../../lib/site";
import { useUpdateState } from "../../lib/update/UpdateContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { CallFriends } from "./CallFriends";
import { ShareButton, ShareSign } from "./ShareButton";
import { ShareWindow } from "./ShareWindow";
import { useOwnCode } from "./useOwnCode";
import { useShare } from "./useShare";

/** What a player needs to invite a friend to a table. */
export interface Inviting {
  readonly audio: AudioSettings;
  readonly words: FriendTexts;
  readonly locale: Locale;
  /** The account's; null: a guest, who has no friends to call. */
  readonly token: string | null;
  /** Null: a guest, or not known yet. */
  readonly ownCode: string | null;
}

/** Undefined until the words are there. They and the code are fetched with the lobby, so that the room a host makes has its button at once. */
export function useInviting(audio: AudioSettings, authToken: string | null): Inviting | undefined {
  const { locale } = useUpdateState();
  const words = useFriendWords(true, locale);
  const ownCode = useOwnCode(authToken);
  return words === null ? undefined : { audio, words, locale, token: authToken, ownCode };
}

const NOBODY = { button: () => null, window: null };
const NOT_KNOWN: Pick<Inviting, "token" | "locale"> = { token: null, locale: "en" };

const NO_FRIENDS: readonly social.Person[] = [];

/** Those who can be called to a room with a seat for them. Nobody comes and none goes while the `hand` is over them. */
function useFriendsToCall({ token, locale }: Pick<Inviting, "token" | "locale">, room: string, hasSeat: boolean): Calling & Pick<ReturnType<typeof useSteadyHand>, "hand"> {
  const calling = useCalling(token, room, locale);
  const { isBusy, hand } = useSteadyHand();
  return { ...calling, friends: useSteady(hasSeat ? calling.friends : NO_FRIENDS, isBusy), hand };
}

/** The line under the picture of the link: whether it costs anything. */
const aboutTable = ({ entryFee }: RoomView, words: FriendTexts, { mpEntryFee }: AppStrings): string =>
  entryFee > 0 ? `${SITE_NAME}. ${mpEntryFee}: ${entryFee}` : words("previewAbout", { game: SITE_NAME });

/** To the list of the phone itself. */
function OwnList({ label, isFirst, onPress }: { readonly label: string; readonly isFirst: boolean; readonly onPress: () => void }) {
  return (
    <Button className="shareOwnList" variant={isFirst ? "primary" : "secondary"} onClick={onPress}>
      <ShareSign />
      {label}
    </Button>
  );
}

/** Inviting friends to a room that waits: those who are here with a call, everybody else with the link. `button`: for beside the code, or for a seat; null where there is nobody to invite. */
export function useTableInvite(
  inviting: Inviting | undefined,
  { room, me, labels: t }: { readonly room: RoomView; readonly me: string | undefined; readonly labels: AppStrings }
): { readonly button: (place: "code" | number) => ReactNode; readonly window: ReactNode } {
  const { share, open, isOpen, hasList, close } = useShare();
  const seats = seatsToInvite(room, me);
  const { friends, stateOf, call, hand } = useFriendsToCall(inviting ?? NOT_KNOWN, room.id, seats.length > 0);
  if (inviting === undefined) return NOBODY;

  const { audio, words, locale, ownCode } = inviting;
  const shared = { sentence: words("previewTable"), address: tableLink(room.code, ownCode) };
  const playClick = (): void => audio.play("uiClick");
  const hasFriends = friends.length > 0;
  const press = (way: () => void) => (): void => {
    playClick();
    way();
  };
  return {
    button: (place) =>
      (place === "code" ? seats.length > 0 : seats.includes(place)) ? (
        <ShareButton className={place === "code" ? "mpRoomButton mpRoomStart" : "mpRoomButton"} label={words("invite")} onPress={press(hasFriends ? open : () => share(shared))} />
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
          note={aboutTable(room, words, t)}
          hand={hand}
          nearer={hasFriends ? <CallFriends friends={friends} stateOf={stateOf} call={call} words={words} locale={locale} playClick={playClick} /> : undefined}
          ownList={hasList ? <OwnList label={words("share")} isFirst={!hasFriends} onPress={press(() => share(shared))} /> : undefined}
          onClose={close}
        />
      </Presence>
    )
  };
}
