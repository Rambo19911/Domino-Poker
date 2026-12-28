"use client";

import { useContext, useId } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { CallPlace } from "../../lib/friends/callPlace";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { FriendTexts } from "../../lib/friends/texts";
import type { Locale } from "../../lib/i18n";
import type { Table } from "../../lib/shell/useInviteLink";
import type { Call } from "../../lib/social/socialState";
import { useCalls } from "../../lib/social/useSocial";
import { PlayerAvatar } from "../PlayerAvatar";
import { Presence, PresenceContext } from "../usePresence";
import { Sign } from "./YesNo";

export interface CallNoticeProps {
  readonly locale: Locale;
  readonly playClick: () => void;
  /** Over what it stands: friends.css finds it a place there where it covers nothing that can be pressed. Null: it does not come now. */
  readonly place: CallPlace | null;
  readonly onTake: (table: Table) => void;
}

/** How long it takes to go (friends.css). */
const FADES_MS = 250;

/** A friend calls the player to their table: over any screen, until it is answered and for half a minute at the most. After that it is found in the window Friends. */
export function CallNotice({ locale, playClick, place, onTake }: CallNoticeProps) {
  const { calls, note, putAway } = useCalls();
  const call = place === null ? undefined : calls.find(({ isNew }) => isNew);
  const words = useFriendWords(calls.length > 0, locale);
  const isShown = call !== undefined && words !== null;
  const answer = (what: (call: Call) => void) => (): void => {
    if (call === undefined) return;
    playClick();
    what(call);
  };
  const take = ({ code }: Call): void => onTake({ game: "poker", code });
  return (
    <>
      {/* Always on the page: a screen reader tells only what changes in a region it already knows. */}
      <p className="srOnly" role="status">{isShown ? words("callsYou", { name: call.player.name }) : null}</p>
      <Presence open={isShown} exitMs={FADES_MS}>
        {isShown ? (
          <Bar
            key={`${call.player.u} ${call.code}`}
            call={call}
            place={place}
            words={words}
            onNo={answer(putAway)}
            onYes={answer((taken) => {
              note(taken);
              take(taken);
            })}
          />
        ) : null}
      </Presence>
    </>
  );
}

const NAME = "\u0000";

interface BarProps {
  readonly call: Call;
  readonly place: CallPlace | null;
  readonly words: FriendTexts;
  readonly onNo: () => void;
  readonly onYes: () => void;
}

function Bar({ call: { player }, place, words, onNo, onYes }: BarProps) {
  const nameId = useId();
  const [before, after] = words("callsYou", { name: NAME }).split(NAME);
  const isGoing = useContext(PresenceContext) === "closing";
  return (
    <div className="callNotice glass" data-frame="off" data-place={place} data-state={isGoing ? "closing" : "open"} inert={isGoing}>
      <PlayerAvatar place="cup" src={avatarUrl(player.avatar)} loadout={undefined} listSize={40} />
      <p>
        {before}
        <b id={nameId}>{player.name}</b>
        {after}
      </p>
      <Sign is="no" label={words("decline")} nameId={nameId} isBusy={false} onPress={onNo} />
      <Sign is="yes" label={words("accept")} nameId={nameId} isBusy={false} onPress={onYes} />
    </div>
  );
}
