"use client";

import { useCallback, useEffect, useState } from "react";
import type { BotLevel, Rules } from "@domino-poker/core/classic";
import type { SoloGameStarted } from "@domino-poker/shared";

import type { AppStrings, Locale } from "../../lib/i18n";
import { askForMatch, sendRecord } from "../../lib/classic/soloRecord";
import type { FivesSettings, SpSettings } from "../../lib/classic/spMatch";
import { classicTexts, type ClassicTexts } from "../../lib/classic/texts";
import type { TutorialPlayer } from "../../lib/classic/tutorial/experience";
import { tutorialUsed } from "../../lib/classic/tutorial/firstMatch";
import { useClassicSp } from "../../lib/classic/useClassicSp";
import { useCrestNews } from "../../lib/profile/useCrestNews";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useCountedGame } from "../../lib/visits/useCountedGame";
import { ClassicTable } from "./ClassicTable";
import type { Person } from "./ClassicSeats";

/** A match's seed, when neither the address nor the server gives one. */
function freshSeed(): string {
  return `sp:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
}

/** Where a match's deals come from. `id`: the server's name for a match it dealt, which gets the plays at the end; `null` for the page's own. */
interface Deal {
  readonly id: string | null;
  readonly seed: string;
}

const asGuest = (): undefined => undefined;

/** The server's deals; without them the page deals the match itself. */
const dealFrom = (dealt: SoloGameStarted | null): Deal => dealt ?? { id: null, seed: freshSeed() };

/**
 * Classic Domino or All Fives against three bots at its table: the match the player set up
 * over the lobby (`ClassicSetupDialog`), dealt at once. "Play again" deals a
 * new match with the same choice; the result stays until the server has
 * answered with its deals, or has not in time.
 */
export function ClassicScreen({
  me,
  player,
  labels,
  locale,
  audio,
  rules = "classic",
  level,
  target,
  seed,
  dealt = null,
  getToken = asGuest,
  ownsLightning = false,
  onResult,
  onExit
}: {
  readonly me: Person;
  /** Who plays: an account, a guest, or not known yet. The tutorial of the first game of Classic asks. */
  readonly player: TutorialPlayer;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly rules?: Rules | undefined;
  /** How strong the bots are, and the points to play to: the setup's choice. */
  readonly level: BotLevel;
  readonly target: number;
  /** The first match's seed, from the address: it wins over the server's deals. */
  readonly seed: string | null;
  /** The first match as the server deals it; `null` when the page deals it itself. */
  readonly dealt?: SoloGameStarted | null;
  /** The account the matches are played for, a guest without it. The same function at every render. */
  readonly getToken?: () => string | undefined;
  /** The player owns Lightning, as far as it is known when a match begins: later changes nothing in that match. */
  readonly ownsLightning?: boolean;
  /** Hears whether the match on the table has its result, so that nothing of it is lost any more: as each one begins, and as it ends. The same function at every render. */
  readonly onResult?: ((hasResult: boolean) => void) | undefined;
  readonly onExit: () => void;
}) {
  const t = classicTexts(locale);
  useCrestNews();
  // The browser's first match of Classic may show the tutorial, which tells nothing of Lightning.
  const hasLightning = (): boolean => ownsLightning && (rules === "fives" || tutorialUsed());
  const matchOf = (deal: Deal) => ({ id: deal.id, settings: { rules, level, target, seed: deal.seed, ownsLightning: hasLightning() } });
  const [{ id, settings }, setMatch] = useState(() => matchOf(seed === null ? dealFrom(dealt) : { id: null, seed }));
  const [asking, setAsking] = useState(false);
  const playAgain = async () => {
    setAsking(true);
    const next = await askForMatch(getToken(), { rules, target, level });
    setAsking(false);
    setMatch(matchOf(dealFrom(next)));
  };
  const sendPlays = useCallback(
    (plays: string) => {
      if (id !== null) void sendRecord(getToken(), { id, plays });
    },
    [id, getToken]
  );
  return (
    <ClassicGame
      key={settings.seed}
      settings={settings}
      me={me}
      player={player}
      t={t}
      labels={labels}
      locale={locale}
      audio={audio}
      onOver={sendPlays}
      onResult={onResult}
      asking={asking}
      onPlayAgain={() => void playAgain()}
      onExit={onExit}
    />
  );
}

/** One match on its table: the hook that plays it, and what the table tells back. */
export function ClassicGame({
  settings,
  me,
  player,
  t,
  labels,
  locale,
  audio,
  onOver,
  onResult,
  asking,
  onPlayAgain,
  onExit
}: {
  readonly settings: SpSettings | FivesSettings;
  readonly me: Person;
  readonly player: TutorialPlayer;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly onOver: (plays: string) => void;
  readonly onResult?: ((hasResult: boolean) => void) | undefined;
  readonly asking: boolean;
  readonly onPlayAgain: () => void;
  readonly onExit: () => void;
}) {
  const { match, act, onDown } = useClassicSp(settings, onOver);
  const hasResult = match.game.phase.kind === "matchOver";
  useCountedGame(match.game.rules, settings.seed, hasResult);
  useEffect(() => {
    onResult?.(hasResult);
  }, [onResult, hasResult]);
  return (
    <ClassicTable
      match={match}
      act={act}
      onDown={onDown}
      me={me}
      player={player}
      t={t}
      labels={labels}
      locale={locale}
      audio={audio}
      asking={asking}
      onPlayAgain={() => {
        audio.play("uiClick");
        onPlayAgain();
      }}
      onLeave={onExit}
    />
  );
}
