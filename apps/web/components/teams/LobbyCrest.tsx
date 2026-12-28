"use client";

import { useEffect, useState } from "react";

import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { Locale } from "../../lib/i18n";
import { useSocial } from "../../lib/social/useSocial";
import type { TeamNewsTexts } from "../../lib/teams/newsTexts";
import { ReliefIcon } from "../ui/ReliefIcon";

/** The player's own team, as far as the lobby shows it. */
export interface OwnTeam {
  readonly name: string;
  /** The letters that stand in brackets beside the name. */
  readonly tag: string;
  /** The address of its crest's picture, which is a square. */
  readonly crest: string;
}

/** What is shown to who has no team: the sign of this part of the game, with its name, which is the same in every language. */
const NO_TEAM = { name: "Teams", crest: undefined };

/** The team of the player who looks, null without one. The server does not tell of teams yet. */
function useOwnTeam(): OwnTeam | null {
  return null;
}

/** Where a button stands: on the rim of the player's picture, or first among a phone's small plates. */
type CrestPlace = "rim" | "plate";

/**
 * The way to one's team, drawn alike for whoever has one, has none, or has no account. Both places are on the page, and
 * the style sheet shows one. `onOpen` is told why a guest needs an account for it, or null while those words are on their way.
 */
export function LobbyCrest({ place, isKnown, locale, onOpen }: {
  readonly place: CrestPlace;
  /** Whether the player is a guest or an account is known. Until then the button is an empty place. */
  readonly isKnown: boolean;
  readonly locale: Locale;
  readonly onOpen: (reason: string | null) => void;
}) {
  const team = useOwnTeam();
  const unread = useSocial((now) => now?.unread.team ?? 0);
  const requests = useSocial((now) => now?.unread.teamRequests ?? 0);
  const words = useFriendWords(true, locale);
  return (
    <CrestButton place={place} team={team} unread={unread} requests={requests} isKnown={isKnown} locale={locale} onOpen={() => onOpen(words?.("reasonTeam") ?? null)} />
  );
}

/** The button itself. The number and the dot lie on the picture, so they move nothing. */
export function CrestButton({ place, team, unread, requests, isKnown, locale, onOpen }: {
  readonly place: CrestPlace;
  readonly team: OwnTeam | null;
  /** How much is new in the team, and how much waits for its leader, as the server has counted. */
  readonly unread: number;
  readonly requests: number;
  readonly isKnown: boolean;
  readonly locale: Locale;
  readonly onOpen: () => void;
}) {
  const { name, crest } = team ?? NO_TEAM;
  const said = useSaid(name, unread, requests, locale);
  return (
    <button
      className={place === "rim" ? "lobbyCrest lobbyCrestRim" : "lobbyCrest lobbyCrestPlate"}
      type="button"
      disabled={!isKnown}
      aria-label={said}
      title={team === null ? undefined : `${team.name} [${team.tag}]`}
      data-dot={(unread > 0 && requests === 0) || undefined}
      onClick={onOpen}
    >
      <CrestPicture crest={crest} count={requests} />
      {/* On the rim the player's own name is right below: a team is known there by its crest alone. */}
      {team === null || place === "plate" ? <span className="crestName">{name}</span> : null}
    </button>
  );
}

/** The crest, or without one the sign of Teams; and on it how much waits, if anything does. */
function CrestPicture({ crest, count }: { readonly crest: string | undefined; readonly count: number }) {
  return (
    <span className="crestPicture">
      {crest === undefined ? <ReliefIcon name="teams" /> : <img src={crest} alt="" draggable={false} />}
      {count > 0 ? <b className="crestCount">{count}</b> : null}
    </span>
  );
}

/** What is read aloud: the name, and what waits. Those words come once something does: in all languages they would make the page's first load heavier. */
function useSaid(name: string, unread: number, requests: number, locale: Locale): string {
  const [words, setWords] = useState<TeamNewsTexts | null>(null);
  const isWanted = unread > 0 || requests > 0;
  useEffect(() => {
    if (!isWanted) return;
    // Without a connection the name alone is said.
    import("../../lib/teams/newsTexts").then(({ teamNewsTexts }) => setWords(() => teamNewsTexts(locale)), () => undefined);
  }, [isWanted, locale]);
  if (words === null || !isWanted) return name;
  return requests > 0 ? words("crestWaiting", { team: name, count: requests }) : words("crestNew", { team: name });
}
