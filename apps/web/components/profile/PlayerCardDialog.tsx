"use client";

import { DEFAULT_AVATAR_ID, titleForWins, type PublicKey, type TrophyId } from "@domino-poker/shared";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { shownTitle, titleLabel } from "../../lib/auth/titleLabel";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { KnownOf } from "../../lib/profile/player";
import type { CardView, PlayerCardState } from "../../lib/profile/playerCard";
import type { TurnClock } from "../../lib/profile/tablePlay";
import { usePlayerCard } from "../../lib/profile/usePlayerCard";
import { useEarnedTitle } from "../../lib/store/LoadoutContext";
import { shopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { intlLocale } from "../../lib/text/translate";
import { treeTexts } from "../../lib/tree/texts";
import { treePicture } from "../../lib/tree/treeArt";
import { stepName } from "../../lib/tree/treeView";
import { PatronBadge } from "../cup/PatronBadge";
import { Dialog } from "../Dialog";
import { GlassSwitch } from "../GlassControls";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { useCardActions } from "./CardActions";
import { CardBanner, CardHead } from "./CardHead";
import { CardLeague } from "./CardLeague";
import { CardTeam } from "./CardTeam";
import { TableClock } from "./TableClock";
import { TrophyPicker, TrophyShowcase } from "./Trophies";

const NAME_ID = "player-card-name";

export interface PlayerCardDialogProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Whose card it is. */
  readonly playerKey: PublicKey;
  /**
   * What the place it was opened from knows of the player: shown until the card itself has come,
   * or when it does not. Of the player's own card it knows more than the last answer does.
   */
  readonly known?: KnownOf;
  /** The token of the account that looks at its own card, and so can change it; undefined on the card of another player. */
  readonly ownToken: string | undefined;
  /** It takes the place of another dialog, whose shade stays. */
  readonly inPlace?: boolean;
  /** Of the turn at the table it was opened over. */
  readonly clock?: TurnClock | null | undefined;
  readonly playClick?: (() => void) | undefined;
  /** What can be done about the player at the table it was opened over; undefined away from a table. Under it stands what can be done about them anywhere. */
  readonly actions?: ReactNode;
  readonly onClose: () => void;
}

/**
 * A player's card, as anyone sees it: the banner, the avatar and the name with all they
 * wear, their team, the trophies and four numbers, how they stand in the league, and what the two can be to each other. On
 * their own the player also chooses the trophies, and whether others see the numbers.
 */
export function PlayerCardDialog({ labels: t, locale, playerKey, known, ownToken, inPlace = false, clock, playClick, actions, onClose }: PlayerCardDialogProps) {
  const card = usePlayerCard(playerKey, ownToken);
  const earnedTitle = useEarnedTitle();
  const own = ownToken !== undefined;
  const [picking, setPicking] = useState(false);
  /** The place the trophies were opened from. */
  const [place, setPlace] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const between = useCardActions({ labels: t, locale, person: personOf(playerKey, known, card.state), nameId: NAME_ID, ownToken, isAtTable: actions !== undefined, playClick: () => playClick?.(), onLeave: onClose });
  /** Not when there is nobody (any more), or the list to choose from has the room. */
  const hasFoot = card.state.status !== "missing" && !picking;
  const goBack = (): void => {
    playClick?.();
    setPicking(false);
  };
  const close = (): void => {
    playClick?.();
    onClose();
  };
  const retry = (): void => {
    playClick?.();
    // The button goes away with the words it stands under.
    box.current?.focus({ preventScroll: true });
    void card.load();
  };
  const openTrophies = (from: number): void => {
    playClick?.();
    setPlace(from);
    setPicking(true);
  };
  const toggleTrophy = (id: TrophyId): void => {
    playClick?.();
    card.toggleTrophy(id);
  };
  const showStats = (shown: boolean): void => {
    playClick?.();
    card.showStats(shown);
  };

  const content = (): ReactNode => {
    if (card.state.status !== "ready") return <NoCard labels={t} locale={locale} known={known} earnedTitle={own ? earnedTitle : null} status={card.state.status} onRetry={retry} />;
    const { card: view, unsaved } = card.state;
    const now = own ? known : undefined;
    const loadout = now?.loadout ?? view.loadout;
    const problem = unsaved ? <p className="cardProblem" role="alert">{shopTexts(locale)("saveFailed")}</p> : null;
    return (
      <>
        <CardHead name={now?.name ?? view.username} nameId={NAME_ID} avatarSrc={now?.avatarSrc ?? avatarUrl(view.avatar)} loadout={loadout} title={titleOf(t, { ...view, loadout })} badge={view.patron ? <PatronBadge localeCode={locale} /> : null} tree={<CardTree step={view.tree} locale={locale} />} team={<CardTeam team={view.team} />} />
        {picking && view.own !== null ? (
          <Picker labels={t} locale={locale} shown={view.trophies} earned={view.own.earned} problem={problem} onToggle={toggleTrophy} onBack={goBack} />
        ) : (
          <Face labels={t} locale={locale} view={view} place={place} problem={problem} onShowStats={showStats} onOpen={openTrophies} />
        )}
      </>
    );
  };

  return (
    <>
      <Dialog ariaLabelledBy={NAME_ID} className={`playerCardDialog${inPlace ? " dialogInPlace" : ""}`} onEscape={picking ? goBack : close}>
        <IconButton className="playerCardClose" size="sm" label={t.close} onClick={close}>
          <CloseIcon />
        </IconButton>
        <TableClock labels={t} clock={clock} />
        <div className="playerCard" ref={box} tabIndex={-1} aria-busy={card.state.status === "loading"}>
          {content()}
          {actions}
          {hasFoot ? between.part : null}
        </div>
        {hasFoot ? between.line : null}
      </Dialog>
      {between.window}
    </>
  );
}

/** Whose card it is, by the name the server has: a list of rooms knows a host only as a number. */
function personOf(u: PublicKey, known: KnownOf | undefined, state: PlayerCardState) {
  const { username: name, avatar } = state.status === "ready" ? state.card : { username: known?.name ?? "", avatar: DEFAULT_AVATAR_ID };
  return { u, name, avatar };
}

/** How high the tree of each step stands on a card, as a part of the full-grown one. */
const GROWN = [[1, 0.5], [2, 0.72], [3, 0.84], [4, 0.93], [5, 1]] as const;

/** The player's Domino Tree; nothing when none is planted. */
function CardTree({ step, locale }: { readonly step: CardView["tree"]; readonly locale: Locale }) {
  const grown = GROWN.find(([each]) => each === step);
  if (grown === undefined) return null;
  const [known, part] = grown;
  const words = treeTexts(locale)("treeOnCard", { name: stepName(known, locale) });
  return <img {...treePicture(`step-${known}`)} className="cardTree" alt={words} title={words} draggable={false} style={{ "--grown": part } as CSSProperties} />;
}

/** What stands in the card's place until it is there, or when it is not. */
function NoCard({ labels: t, locale, known, earnedTitle, status, onRetry }: { readonly labels: AppStrings; readonly locale: Locale; readonly known: KnownOf | undefined; readonly earnedTitle: string | null; readonly status: "loading" | "failed" | "missing"; readonly onRetry: () => void }) {
  const text = shopTexts(locale);
  return (
    <>
      {known === undefined ? (
        <>
          <h2 className="srOnly" id={NAME_ID}>{t.profile}</h2>
          <CardBanner id={undefined} />
        </>
      ) : (
        <CardHead name={known.name} nameId={NAME_ID} avatarSrc={known.avatarSrc} loadout={known.loadout ?? {}} title={shownTitle(known.loadout, earnedTitle)} />
      )}
      {status === "loading" ? (
        <div className="cardWaiting" aria-hidden="true" />
      ) : (
        <div className="cardFailed" role="alert">
          <p>{text("cardLoadFailed")}</p>
          {status === "failed" ? <Button onClick={onRetry}>{text("tryAgain")}</Button> : null}
        </div>
      )}
    </>
  );
}

/** What everyone sees under the name, and on the player's own card the switch. */
function Face({ labels: t, locale, view, place, problem, onOpen, onShowStats }: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly view: CardView;
  readonly place: number | null;
  readonly problem: ReactNode;
  readonly onOpen: (place: number) => void;
  readonly onShowStats: (shown: boolean) => void;
}) {
  const text = shopTexts(locale);
  const { trophies, own } = view;
  const none = own === null ? trophies.length === 0 : own.earned.length === 0;
  return (
    <>
      {none ? <p className="cardNote">{text("cardNoTrophies")}</p> : null}
      {none && own === null ? null : <TrophyShowcase locale={locale} trophies={trophies} focusPlace={place} onOpen={own === null ? null : onOpen} />}
      <div className="cardNumbers">
        <Stats labels={t} locale={locale} stats={view.stats} />
        <CardLeague locale={locale} standing={view.standing} rating={view.rating} />
      </div>
      {problem}
      {own === null ? null : (
        <label className="cardSwitch">
          <span>{text("cardShowStats")}</span>
          <GlassSwitch role="switch" checked={own.publicStats} onChange={(event) => onShowStats(event.target.checked)} />
        </label>
      )}
    </>
  );
}

function Stats({ labels: t, locale, stats }: { readonly labels: AppStrings; readonly locale: Locale; readonly stats: CardView["stats"] }) {
  const text = shopTexts(locale);
  if (stats === "private") return <p className="cardNote">{text("cardStatsPrivate")}</p>;
  const known = stats === "loading" ? undefined : stats;
  const written = (value: number | undefined): string => (value === undefined ? "…" : formatNumber(locale, value));
  const rate = known === undefined ? "…" : new Intl.NumberFormat(intlLocale(locale), { style: "percent", maximumFractionDigits: 0 }).format(known.winRate);
  const numbers = [
    [t.statsWins, written(known?.wins)],
    [t.statsWinRate, rate],
    [t.statsGames, written(known?.games)],
    [text("cardClassicWins"), written(known?.classicWins)]
  ] as const;
  return (
    <dl className="cardStats">
      {numbers.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Picker({ labels: t, locale, shown, earned, problem, onToggle, onBack }: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly shown: readonly TrophyId[];
  readonly earned: readonly TrophyId[];
  readonly problem: ReactNode;
  readonly onToggle: (id: TrophyId) => void;
  readonly onBack: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The place that was pressed is gone.
  useEffect(() => box.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true }), []);
  return (
    <div ref={box}>
      <TrophyPicker locale={locale} shown={shown} earned={earned} onToggle={onToggle} />
      {problem}
      <div className="cardFoot">
        <Button variant="secondary" onClick={onBack}>{t.ok}</Button>
      </div>
    </div>
  );
}

/** The one they wear, or else the one earned, which follows from the wins: with those private it is not told either. */
function titleOf(t: AppStrings, { loadout, stats }: CardView): string | null {
  return shownTitle(loadout, typeof stats === "string" ? null : titleLabel(t, titleForWins(stats.wins)));
}
