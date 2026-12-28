"use client";

import { useId } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { useCallRows, type CallRow } from "../../lib/friends/useCallRows";
import type { Call } from "../../lib/social/socialState";
import { PlayerAvatar } from "../PlayerAvatar";
import type { FriendRowWays } from "./FriendList";
import { JoinButton } from "./JoinButton";
import { Sign } from "./YesNo";

/** The friends who wait at a table and have called the player to it, over everybody else. */
export function CallRows({ isBusy, ways }: { readonly isBusy: boolean; readonly ways: FriendRowWays }) {
  const { rows, note, putAway } = useCallRows(isBusy);
  if (rows.length === 0) return null;
  return (
    <ul className="friendsCalls">
      {rows.map(({ call, is }) => (
        <Row key={`${call.player.u} ${call.code}`} call={call} is={is} ways={ways} onNote={note} onPutAway={putAway} />
      ))}
    </ul>
  );
}

interface RowProps extends CallRow {
  readonly ways: FriendRowWays;
  readonly onNote: (call: Call) => void;
  readonly onPutAway: (call: Call) => void;
}

function Row({ call, is, ways: { labels, words, playClick, onJoin }, onNote, onPutAway }: RowProps) {
  const nameId = useId();
  const { player, code } = call;
  // It keeps the place for as long as the hand is in the list.
  if (is === "away") return <li className="personRow" aria-hidden="true" />;
  const isOpen = is === "open";
  return (
    <li className="personRow callRow" data-asks={isOpen || undefined}>
      <span className="personFace">
        <PlayerAvatar place="cup" src={avatarUrl(player.avatar)} loadout={undefined} listSize={44} />
      </span>
      <span className="personWords">
        <b id={nameId}>{isOpen ? words("callsYou", { name: player.name }) : words("callGone")}</b>
      </span>
      {isOpen ? (
        <Sign
          is="no"
          label={words("decline")}
          nameId={nameId}
          isBusy={false}
          onPress={() => {
            playClick();
            onPutAway(call);
          }}
        />
      ) : null}
      {isOpen && onJoin !== undefined ? (
        <JoinButton
          label={labels.mpJoin}
          nameId={nameId}
          onPress={() => {
            onNote(call);
            onJoin({ game: "poker", code });
          }}
        />
      ) : null}
    </li>
  );
}
