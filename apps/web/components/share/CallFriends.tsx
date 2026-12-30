"use client";

import type { social } from "@domino-poker/shared";
import { useId } from "react";

import { saidOfCall } from "../../lib/friends/calls";
import type { FriendTexts } from "../../lib/friends/texts";
import { isUnderWay, type Calling, type CallState } from "../../lib/friends/useCalling";
import type { Locale } from "../../lib/i18n";
import { PersonRow } from "../friends/PersonRow";
import { Button } from "../ui/Button";

export interface CallFriendsProps extends Pick<Calling, "stateOf" | "call"> {
  /** As they stand in the window, which may be behind for as long as the hand is at work there. */
  readonly friends: readonly social.Person[];
  readonly words: FriendTexts;
  readonly locale: Locale;
  readonly playClick: () => void;
}

/** The friends who can come to the table at once, each with one button. */
export function CallFriends({ friends, stateOf, call, words, locale, playClick }: CallFriendsProps) {
  const called = friends.filter((friend) => stateOf(friend) === "called");
  return (
    <>
      <p className="srOnly" role="status">{called.map(({ name }) => `${words("called")} ${name}`).join(", ")}</p>
      <ul className="callFriends">
        {friends.map((friend) => {
          const state = stateOf(friend);
          return (
            <PersonRow
              key={friend.u}
              person={friend}
              problem={state === undefined || isUnderWay(state) ? null : saidOfCall(state, words, locale)}
              presence={{ isHere: true, said: words("online") }}
              isPlain
              actions={(nameId) => (
                <CallButton
                  state={state}
                  words={words}
                  nameId={nameId}
                  onPress={() => {
                    playClick();
                    void call(friend);
                  }}
                />
              )}
            />
          );
        })}
      </ul>
    </>
  );
}

/** It stays where it is once it was pressed, with the keyboard on it. */
function CallButton({ state, words, nameId, onPress }: { readonly state: CallState | undefined; readonly words: FriendTexts; readonly nameId: string; readonly onPress: () => void }) {
  const id = useId();
  const isDone = state === "called";
  return (
    <Button
      id={id}
      variant={isDone ? "text" : "primary"}
      aria-labelledby={`${id} ${nameId}`}
      aria-disabled={isUnderWay(state) || undefined}
      aria-busy={state === "busy" || undefined}
      onClick={isUnderWay(state) ? undefined : onPress}
    >
      {words(isDone ? "called" : "callFriend")}
    </Button>
  );
}
