"use client";

import { FRIENDS_CONFIG, INVITE_COINS, type InvitedFriend, type InvitedFriends, type InviteMarks } from "@domino-poker/shared";
import { memo, type CSSProperties } from "react";

import { sizedAvatar } from "../../lib/auth/avatarUrl";
import { hostThing, stillToCome, type HostThing } from "../../lib/friends/invited";
import type { FriendTexts } from "../../lib/friends/texts";
import { useAreCoinsPromised } from "../../lib/friends/useAreCoinsPromised";
import type { Locale } from "../../lib/i18n";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { artPath, frameArt, framePath } from "../../lib/store/shopArt";
import { TitleWords } from "../PlayerAvatar";
import { Coins } from "./OwnLink";
import { PersonRow } from "./PersonRow";

const { inviteGames, inviteDaysPlayed } = FRIENDS_CONFIG;

export interface InvitedProps {
  /** Null: not known yet, and the place of what is always there is kept. */
  readonly now: InvitedFriends | null;
  /** It will not be known. */
  readonly hasFailed: boolean;
  readonly locale: Locale;
  readonly words: FriendTexts;
  /** The player's own picture. */
  readonly ownAvatar: string | null;
}

/** Under the own link: what the player has to do themselves if they came by one, how far each friend is who came by theirs, and what comes next. */
export const Invited = memo(function Invited({ now, hasFailed, locale, words, ownAvatar }: InvitedProps) {
  const isPhone = useIsPhonePortrait();
  const hasCoins = useAreCoinsPromised();
  if (now === null) return hasFailed ? null : <div className="hostNext" />;
  // A phone has room for those only from whom something is still to come.
  const rows = stillToCome(now.invited).filter(({ state }) => !isPhone || state !== "paid");
  return (
    <>
      {now.own === null || !hasCoins ? null : <OwnMarks marks={now.own} locale={locale} words={words} />}
      {rows.length === 0 ? null : (
        <ul className="invitedRows" aria-label={words("rulesInviteTitle")}>
          {rows.map((friend) => (
            <PersonRow key={friend.player.u} person={friend.player} faceSize={32} under={<FriendMarks friend={friend} waits={hasCoins && friend.state === "waits"} locale={locale} words={words} />} />
          ))}
        </ul>
      )}
      <NextThing {...hostThing(now.played)} played={now.played} words={words} ownAvatar={ownAvatar} />
    </>
  );
});

interface Said {
  readonly locale: Locale;
  readonly words: FriendTexts;
}

function OwnMarks({ marks, locale, words }: Said & { readonly marks: InviteMarks }) {
  return (
    <div className="ownMarks">
      <p>
        <Coins said={(coins) => words("yourBonus", { coins })} count={INVITE_COINS.played} locale={locale} />
      </p>
      <p className="inviteMarks">
        <Marks marks={marks} locale={locale} words={words} />
      </p>
    </div>
  );
}

/** `waits`: for a free place among those the player is paid for. */
function FriendMarks({ friend, waits, locale, words }: Said & { readonly friend: InvitedFriend; readonly waits: boolean }) {
  return (
    <small className="inviteMarks" data-waits={waits || undefined}>
      <Marks marks={friend} locale={locale} words={words} isShort={waits} />
      {waits ? <span>{words("bonusWaits")}</span> : null}
    </small>
  );
}

/** `isShort`: only the signs are seen. The words are there for a screen reader. */
function Marks({ marks: { games, days, online }, locale, words, isShort = false }: Said & { readonly marks: InviteMarks; readonly isShort?: boolean }) {
  const way = { isShort, doneWord: pyramidTexts(locale)("done") };
  return (
    <>
      <Mark done={games} of={inviteGames} says={words("gamesDone", { done: games, games: inviteGames })} {...way} />
      <Mark done={days} of={inviteDaysPlayed} says={words("daysDone", { done: days, days: inviteDaysPlayed })} {...way} />
      <Mark done={Number(online)} of={1} says={words("onlineDone")} {...way} />
    </>
  );
}

/** How much of a piece of the ring is drawn; the rest is the gap before the next. */
const PIECE = 0.76;

interface MarkProps {
  readonly done: number;
  readonly of: number;
  readonly says: string;
  readonly doneWord: string;
  readonly isShort: boolean;
}

/** A ring in as many pieces as there are things to do, lit one by one; in the place of the full one a tick. */
function Mark({ done, of, says, doneWord, isShort }: MarkProps) {
  const isDone = done >= of;
  return (
    <span data-done={isDone || undefined}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {isDone ? <path d="m3.6 8.4 3 3 5.8-6.4" /> : <Ring lit={done} of={of} />}
      </svg>
      <span className={isShort ? "srOnly" : undefined}>{says}</span>
      {isDone ? <span className="srOnly"> {doneWord}</span> : null}
    </span>
  );
}

function Ring({ lit, of }: { readonly lit: number; readonly of: number }) {
  const pieces = of === 1 ? undefined : `${PIECE} ${of - PIECE}`;
  return Array.from({ length: of }, (_, nth) => <circle key={nth} cx="8" cy="8" r="6" pathLength={of} strokeDasharray={pieces} strokeDashoffset={-nth} data-lit={nth < lit || undefined} />);
}

/** What so many friends bring, large, and how far it is; the last one stays, with how many there are by now. */
function NextThing({ thing, need, played, words, ownAvatar }: HostThing & { readonly played: number; readonly words: FriendTexts; readonly ownAvatar: string | null }) {
  const { id, name, kind } = thing;
  const hole = frameArt(id)?.hole;
  return (
    <div className="hostNext" data-kind={kind}>
      <span className="hostPicture" style={{ "--hole": hole } as CSSProperties}>
        {hole === undefined || ownAvatar === null ? null : <img src={sizedAvatar(ownAvatar, 64)} alt="" draggable={false} />}
        <img src={hole === undefined ? artPath(id) : framePath(id, 96)} alt="" draggable={false} />
      </span>
      <p>
        <b>{kind === "title" ? <TitleWords loadout={{ title: id }}>{name}</TitleWords> : name}</b>
        <span>{need === null ? words("rewardCame", { count: played }) : words("untilReward", { have: played, need })}</span>
        {need === null ? null : (
          <i style={{ "--need": need } as CSSProperties}>
            <i style={{ width: `${(played / need) * 100}%` }} />
          </i>
        )}
      </p>
    </div>
  );
}
