"use client";

import type { SeasonId } from "@domino-poker/shared";
import { useEffect, useRef } from "react";

import { filmsPlay, isPhoneEitherWay } from "../../components/live/filmsPlay";
import { AUTH_TOKEN_STORAGE_KEY } from "../auth/useAuthUser";
import { whenIdle } from "../idle";
import { picturesMove } from "../live/clips";
import { PHONE_PORTRAIT_QUERY } from "../mobileStage";
import { readLocalStorage } from "../safeStorage";
import { deviceSeason } from "../store/season";
import { NOTHING_WORN } from "../store/LoadoutContext";
import type { UsePlayerStore } from "../store/usePlayerStore";
import type { TeamAhead } from "../teams/crystal";
import { assetsAhead, filmsAhead, type Viewer } from "./assetsAhead";
import { drawnPictures, hallPictures } from "./drawnPictures";
import { createFetchAhead, fetchFromBrowser } from "./fetchAhead";
import { networkIsScarce } from "./network";

const MB = 1024 * 1024;
/** More than all there is to load now: it is there for what will be added. */
export const COMPUTER_BUDGET = 30 * MB;
/** Everything but the end of the list: stickers, gifts and sounds, which a table loads by itself. */
const PHONE_BUDGET = 6.5 * MB;
/** The lobby has shown itself, and has the server's answers. */
const SETTLE_MS = 2_000;

const isPhone = (): boolean => window.matchMedia(PHONE_PORTRAIT_QUERY).matches;
/** What the store knows of a guest looks like a new account. */
const isSignedIn = (): boolean => Boolean(readLocalStorage(AUTH_TOKEN_STORAGE_KEY));
const createAhead = () => createFetchAhead(fetchFromBrowser, isPhone() ? PHONE_BUDGET : COMPUTER_BUDGET);

/** The player's team; `null`: they are in none; `undefined`: nobody knows yet, or Teams is switched off (`useTeamAhead`). */
type OwnTeam = TeamAhead | null | undefined;

/** The player's level in the league; `null`: not known yet; `undefined`: they have no league (`useLeagueAhead`). */
type OwnLevel = number | null | undefined;

const viewerOf = (worn: UsePlayerStore["worn"], season: SeasonId | undefined, team: OwnTeam, league: OwnLevel): Viewer => ({
  hasAccount: isSignedIn(),
  hasTeams: team !== undefined && !isPhoneEitherWay(),
  team: team ?? undefined,
  hasLeague: league !== undefined,
  leagueLevel: league ?? undefined,
  hall: hallPictures(),
  worn: worn?.public ?? NOTHING_WORN,
  sound: worn?.loadout.sound,
  season: season ?? deviceSeason().id,
  drawn: drawnPictures(),
  moves: picturesMove(),
  films: filmsPlay(),
  isPhone: isPhone()
});

/** Code that is not in the page's first load. Must stay the same object. */
export interface CodeAhead {
  /** The game's own, which comes with the tables. */
  readonly game: () => Promise<unknown>;
  /** The screen of Teams, and the words that tell of news from the team. */
  readonly teams: () => Promise<unknown>;
  /** The league's window. */
  readonly league: () => Promise<unknown>;
}

const codeFor = ({ hasTeams, hasLeague }: Viewer, { game, teams, league }: CodeAhead) => [game, ...(hasTeams ? [teams] : []), ...(hasLeague ? [league] : [])];

/**
 * Loads what the player will see and hear next while the lobby is at rest; stops when a game
 * begins, and goes on after it. With another team, or another level of its crystal or in the league, it begins anew, and asks for what is new.
 */
export function useAssetsAhead({ worn, season, status }: Pick<UsePlayerStore, "worn" | "season" | "status">, { team, league }: { readonly team: OwnTeam; readonly league: OwnLevel }, inLobby: boolean, code: CodeAhead): void {
  const ahead = useRef<ReturnType<typeof createAhead> | null>(null);
  const known = status !== "loading";
  const seasonId = season?.id;
  useEffect(() => {
    // The development server would compile the game for it, and has no worker that keeps the files.
    if (!inLobby || !known || process.env.NODE_ENV === "development") return undefined;
    let stop: (() => void) | undefined;
    let cancel: (() => void) | undefined;
    const begin = (): void => {
      cancel = whenIdle(() => {
        if (networkIsScarce()) return;
        ahead.current ??= createAhead();
        const viewer = viewerOf(worn, seasonId, team, league);
        stop = ahead.current.start(assetsAhead(viewer), filmsAhead(viewer));
        for (const load of codeFor(viewer, code)) void load().catch(() => undefined);
      }, SETTLE_MS);
    };
    // Nothing competes with the first show.
    if (document.readyState === "complete") begin();
    else window.addEventListener("load", begin, { once: true });
    return () => {
      window.removeEventListener("load", begin);
      cancel?.();
      stop?.();
    };
  }, [inLobby, known, worn, seasonId, team, league, code]);
}
