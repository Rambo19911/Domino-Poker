"use client";

import type { CrestSetting } from "@domino-poker/shared";
import { useContext, useEffect, useState } from "react";

import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { Locale } from "../../lib/i18n";
import { useCrestNews } from "../../lib/profile/useCrestNews";
import { useSocial } from "../../lib/social/useSocial";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { OwnedContext } from "../../lib/store/OwnedContext";
import { useSwitches } from "../../lib/switches/useSwitches";
import { TEAMS_NAME } from "../../lib/teams/brand";
import { crestAddress } from "../../lib/teams/crest";
import type { TeamNewsTexts } from "../../lib/teams/newsTexts";
import type { OwnTeam, TeamOnCrest } from "../../lib/teams/ownTeam";
import { ReliefIcon } from "../ui/ReliefIcon";
import { SettingPicture } from "./SeatCrest";

/** Where a button stands: on the rim of the player's picture, or first among a phone's small plates. */
type CrestPlace = "rim" | "plate";
const LOOK: Readonly<Record<CrestPlace, string>> = { rim: "lobbyCrest lobbyCrestRim", plate: "lobbyCrest lobbyCrestPlate" };

/**
 * The way to one's team, drawn alike for whoever has one, has none, or has no account. Both places are on the page, and
 * the style sheet shows one. With Teams switched off there is none, and no place is kept for it. `onOpen` is told why a
 * guest needs an account for it, or null while those words are on their way.
 */
export function LobbyCrest({ place, own, locale, onOpen }: {
  readonly place: CrestPlace;
  readonly own: TeamOnCrest;
  readonly locale: Locale;
  readonly onOpen: (reason: string | null) => void;
}) {
  const { isOn } = useSwitches();
  const unread = useSocial((now) => now?.unread.team ?? 0);
  const requests = useSocial((now) => now?.unread.teamRequests ?? 0);
  const words = useFriendWords(true, locale);
  const setting = useOwnSetting(place, own.team);
  if (!isOn("teams")) return null;
  return (
    <CrestButton place={place} team={own.team} setting={setting} isNew={unread > 0 || own.hasEnded} requests={requests} isKnown={own.isKnown} locale={locale} onOpen={() => onOpen(words?.("reasonTeam") ?? null)} />
  );
}

/**
 * What the crystal has earned the team's crest, as far as the player's look tells it. The other screens hear nothing of the
 * team: so it is asked for when the lobby comes. On the rim alone: it stands out round the crest, and the small plates stand
 * close together.
 */
function useOwnSetting(place: CrestPlace, team: OwnTeam | null): CrestSetting {
  const { crest } = useLoadout();
  const { load } = useContext(OwnedContext);
  useCrestNews();
  useEffect(() => void load(), [load]);
  return place === "rim" && crest !== undefined && crest.code === team?.crest ? crest.setting : 0;
}

/** The button itself. The number and the dot lie on the picture, so they move nothing. */
export function CrestButton({ place, team, setting, isNew, requests, isKnown, locale, onOpen }: {
  readonly place: CrestPlace;
  readonly team: OwnTeam | null;
  readonly setting: CrestSetting;
  /** There is something they have not read: in the team, or of how their last one ended. */
  readonly isNew: boolean;
  /** How much waits for the leader, as the server has counted. */
  readonly requests: number;
  /** Until it is known who looks, and what team they have, the button is an empty place. */
  readonly isKnown: boolean;
  readonly locale: Locale;
  readonly onOpen: () => void;
}) {
  const name = team?.name ?? TEAMS_NAME;
  const said = useSaid(name, isNew, requests, locale);
  return (
    <button
      className={LOOK[place]}
      type="button"
      disabled={!isKnown}
      aria-label={said}
      title={team === null ? undefined : `${team.name} [${team.tag}]`}
      data-dot={(isNew && requests === 0) || undefined}
      onClick={onOpen}
    >
      <CrestPicture code={team?.crest} setting={setting} count={requests} />
      {/* On the rim the player's own name is right below: a team is known there by its crest alone. */}
      {team === null || place === "plate" ? <span className="crestName">{name}</span> : null}
    </button>
  );
}

/** As wide as the crest is on the rim, the larger of its two places (lobby-club.css): one picture for both. */
const WIDTH = 96;

/** The crest, or without a team the sign of Teams; and on it how much waits, if anything does. */
function CrestPicture({ code, setting, count }: { readonly code: string | undefined; readonly setting: CrestSetting; readonly count: number }) {
  return (
    <span className="crestPicture">
      {code === undefined ? (
        <TeamsSign />
      ) : (
        <>
          <SettingPicture setting={setting} loading="lazy" />
          <Crest code={code} width={WIDTH} />
        </>
      )}
      {count > 0 ? <b className="crestCount">{count}</b> : null}
    </span>
  );
}

const TeamsSign = () => <ReliefIcon name="teams" />;

/** The picture of a crest that is shown `width` pixels of the page wide; where it does not come, the sign of Teams. */
export function Crest({ code, width }: { readonly code: string; readonly width: number }) {
  const address = crestAddress(code, width);
  const [missing, setMissing] = useState<string | null>(null);
  return missing === address ? <TeamsSign /> : <img key={address} src={address} alt="" draggable={false} onError={() => setMissing(address)} />;
}

/** What is read aloud: the name, and what waits. Those words come once something does: in all languages they would make the page's first load heavier. */
function useSaid(name: string, isNew: boolean, requests: number, locale: Locale): string {
  const [words, setWords] = useState<TeamNewsTexts | null>(null);
  const isWanted = isNew || requests > 0;
  useEffect(() => {
    if (!isWanted) return;
    // Without a connection the name alone is said.
    import("../../lib/teams/newsTexts").then(({ teamNewsTexts }) => setWords(() => teamNewsTexts(locale)), () => undefined);
  }, [isWanted, locale]);
  if (words === null || !isWanted) return name;
  return requests > 0 ? words("crestWaiting", { team: name, count: requests }) : words("crestNew", { team: name });
}
