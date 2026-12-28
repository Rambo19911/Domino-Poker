"use client";

import type { FriendLists, PublicKey, social } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { effectsAllowed } from "../../lib/effects/motion";
import type { Between } from "../../lib/friends/askRows";
import { saidOf, type Deed } from "../../lib/friends/deeds";
import { useAskRows } from "../../lib/friends/useAskRows";
import { useDeed } from "../../lib/friends/useDeed";
import { PlayerAvatar } from "../PlayerAvatar";
import type { FriendRowWays } from "./FriendList";
import { PersonRow } from "./PersonRow";
import { Sign } from "./YesNo";

export interface AskRowsProps {
  readonly lists: FriendLists;
  /** The hand is at work on the rows. */
  readonly isBusy: boolean;
  readonly ways: FriendRowWays;
}

/** Who asks to be friends, and whom the player has asked, over the friends themselves. */
export function AskRows({ lists, isBusy, ways }: AskRowsProps) {
  const { rows, markSeen } = useAskRows(lists, isBusy);
  const met = rows.filter(({ between }) => between === "met").map(({ person: { name } }) => ways.words("nowFriends", { name }));
  return (
    <>
      <p className="srOnly" role="status">{met.join(" ")}</p>
      {rows.length === 0 ? null : (
        <ul className="friendsAsks">
          {rows.map(({ person, between }) => (
            <Row key={person.u} person={person} between={between} ways={ways} markSeen={markSeen} />
          ))}
        </ul>
      )}
    </>
  );
}

interface RowProps {
  readonly person: social.Person;
  readonly between: Between;
  readonly ways: FriendRowWays;
  readonly markSeen: (u: PublicKey) => void;
}

function Row({ person, between, ways, markSeen }: RowProps) {
  if (between === "met") return <MetRow person={person} ways={ways} markSeen={markSeen} />;
  // It keeps the place for as long as the hand is in the list.
  if (between === "gone") return <li className="personRow" aria-hidden="true" />;
  return <AskRow person={person} asks={between === "asks"} ways={ways} />;
}

function AskRow({ person, asks, ways: { labels, words, token, playClick } }: { readonly person: social.Person; readonly asks: boolean; readonly ways: FriendRowWays }) {
  const { send, isBusy, problem } = useDeed(token, person);
  const press = (deed: Deed) => (): void => {
    playClick();
    void send(deed);
  };
  const [no, noWord]: readonly [Deed, string] = asks ? ["decline", words("decline")] : ["remove", labels.cancel];
  return (
    <PersonRow
      person={person}
      asks={asks}
      line={words(asks ? "wantsToBe" : "notAnswered")}
      problem={problem && saidOf(problem, person.name, words)}
      actions={(nameId) => (
        <>
          <Sign is="no" label={noWord} nameId={nameId} isBusy={isBusy} onPress={press(no)} />
          {asks ? <Sign is="yes" label={words("accept")} nameId={nameId} isBusy={isBusy} onPress={press("accept")} /> : null}
        </>
      )}
    />
  );
}

/** For so long it is said that the two are friends now. */
const SAID_MS = 4_000;

/** The moment two become friends: the player's own face comes to the other one's, and a light goes round both, once. */
function MetRow({ person: { u, name, avatar }, ways: { words, ownAvatar }, markSeen }: Omit<RowProps, "between">) {
  const isWatched = useWatched(SAID_MS, useCallback(() => markSeen(u), [markSeen, u]));
  const [moves] = useState(effectsAllowed);
  return (
    <li className="personRow metRow" data-asks="" data-moves={(moves && isWatched) || undefined}>
      <span className="metFaces">
        <i />
        <PlayerAvatar place="cup" src={avatarUrl(avatar)} loadout={undefined} listSize={44} />
        <PlayerAvatar place="cup" src={ownAvatar} loadout={undefined} listSize={44} />
      </span>
      <span className="personWords">
        <b>{words("nowFriends", { name })}</b>
      </span>
    </li>
  );
}

/** Whether the page has been in sight yet, and `done` once it was for `ms`: who sends a link in another tab comes back to see it. */
function useWatched(ms: number, done: () => void): boolean {
  const [isWatched, setIsWatched] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const look = (): void => {
      clearTimeout(timer.current);
      if (document.visibilityState === "hidden") return;
      setIsWatched(true);
      timer.current = setTimeout(done, ms);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      clearTimeout(timer.current);
    };
  }, [ms, done]);
  return isWatched;
}
