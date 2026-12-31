"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { rankToBadge, type LeaderboardEntry, type LeaderboardResponse } from "@domino-poker/shared";

import type { AnalystTexts } from "../lib/analyst/texts";
import { useAnalystWeek, type AnalystWeekView } from "../lib/analyst/useAnalystWeek";
import { apiLeaderboard } from "../lib/auth/authApi";
import { avatarUrl } from "../lib/auth/avatarUrl";
import { defaultLocale, isLocale, type AppStrings, type Locale } from "../lib/i18n";
import { accountOf } from "../lib/profile/player";
import { badgeAssetPath } from "../lib/leaderboard/badgeAsset";
import { listedLook } from "../lib/store/listedLook";
import type { AudioSettings } from "../lib/useAudioSettings";
import { AnalystRulesDialog } from "./analyst/AnalystRulesDialog";
import { AnalystWeek } from "./analyst/AnalystWeek";
import { Dialog } from "./Dialog";
import { PlayerAvatar } from "./PlayerAvatar";
import { PlayerName } from "./PlayerName";
import { PlayerWindows, usePlayerOpener } from "./profile/PlayerWindows";
import { CloseIcon } from "./ui/CloseIcon";
import { IconButton } from "./ui/IconButton";
import { ReliefIcon } from "./ui/ReliefIcon";
import { panelId, tabId, Tabs } from "./ui/Tabs";
import { Presence } from "./usePresence";

type LoadState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly data: LeaderboardResponse };

/** The players' table, read as the window opens and at each retry. */
function useLeaderboard(getToken: () => string | undefined): { readonly state: LoadState; readonly retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void apiLeaderboard(getToken()).then((result) => {
      if (cancelled) return;
      setState(result.ok ? { status: "ready", data: result.data } : { status: "error" });
    });
    return () => {
      cancelled = true;
    };
  }, [getToken, reloadKey]);
  return { state, retry: () => setReloadKey((key) => key + 1) };
}

const localeOf = ({ localeCode }: AppStrings): Locale => (isLocale(localeCode) ? localeCode : defaultLocale);

const TABS = "leaderboard";
type Board = "players" | "analyst";
/** What a button does, with its sound. */
type Press = <Args extends readonly unknown[]>(act: (...args: Args) => void) => (...args: Args) => void;

/**
 * Globālais tops (Leaderboard fāze). Ielādē `GET /auth/leaderboard` uz atvēršanos
 * (token opcionāls → `me`). Fiksētu kolonnu grid (rinda nepārbīdās gara nickname dēļ);
 * apakšā "mana vieta" panelis (anonīms / vēl-nav-ranžēts / ārpus top N).
 */
export function LeaderboardDialog({
  audio,
  labels: t,
  getToken,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly getToken: () => string | undefined;
  readonly onClose: () => void;
}) {
  const { state, retry } = useLeaderboard(getToken);
  const [infoOpen, setInfoOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const locale = localeOf(t);
  const analyst = useAnalystWeek(getToken, locale);
  const { words } = analyst;
  const [tab, setTab] = useState<Board>("players");
  const board = analyst.isMissing ? "players" : tab;

  // "?" info pats pazūd pēc 5s (atkārtots klikšķis atiestata taimeri; manuāla aizvēršana to notīra).
  useEffect(() => {
    if (!infoOpen) {
      return undefined;
    }
    const timer = window.setTimeout(() => setInfoOpen(false), 5000);
    return () => window.clearTimeout(timer);
  }, [infoOpen]);

  const press: Press = (act) => (...args) => {
    audio.play("uiClick");
    act(...args);
  };
  const handleClose = press(onClose);
  // The Analyst's rules are a window of their own; what there is to say of the players is a line that goes by itself.
  const isAnalyst = board === "analyst" && words !== undefined;
  const question = isAnalyst
    ? { "aria-label": words("rules"), onClick: press(() => setRulesOpen(true)) }
    : { "aria-label": t.leaderboardInfoLabel, "aria-expanded": infoOpen, onClick: press(() => setInfoOpen((open) => !open)) };

  return (
    <>
      <PlayerWindows labels={t} playClick={() => audio.play("uiClick")} inPlace>
        <Dialog
          ariaLabelledBy="leaderboard-title"
          className="alertDialog leaderboardDialog"
          onEscape={handleClose}
          resetScrollOnMount
        >
          <div className="settingsHeader">
            <h2>
              <TrophyIcon /> <span id="leaderboard-title">{t.leaderboard}</span>
              <button className="leaderboardInfoButton" type="button" {...question}>
                ?
              </button>
            </h2>
            <IconButton className="settingsCloseButton" label={t.close} onClick={handleClose}>
              <CloseIcon />
            </IconButton>
          </div>

          <Boards words={analyst.isMissing ? null : words} label={t.leaderboard} selected={board} onSelect={press(setTab)}>
            {isAnalyst ? (
              <AnalystBoard view={analyst} words={words} labels={t} locale={locale} press={press} />
            ) : (
              <PlayersBoard state={state} hasInfo={infoOpen} labels={t} onRetry={press(retry)} />
            )}
          </Boards>
        </Dialog>
      </PlayerWindows>
      <Presence open={rulesOpen && words !== undefined}>
        {words === undefined ? null : <AnalystRulesDialog audio={audio} labels={t} locale={locale} t={words} onClose={() => setRulesOpen(false)} />}
      </Presence>
    </>
  );
}

/**
 * One of the leaderboard's tables under the tabs. `words`: `undefined` while they are on their way, and the row of tabs has its place
 * already; `null` without the Analyst's table: then there is nothing to choose from. As with Classic Domino's two games, the
 * place of the table never gets lower than it was at a turn, or the window would shrink and take the tabs away from under the finger.
 */
function Boards({ words, label, selected, onSelect, children }: {
  readonly words: AnalystTexts | null | undefined;
  readonly label: string;
  readonly selected: Board;
  readonly onSelect: (board: Board) => void;
  readonly children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  if (words === null) return children;
  if (words === undefined) {
    return (
      <>
        <div className="uiTabs leaderboardTabs" aria-busy="true" />
        {children}
      </>
    );
  }
  return (
    <>
      <Tabs
        base={TABS}
        className="standingsSwitch leaderboardTabs"
        label={label}
        tabs={[{ id: "players", label: words("tabPlayers") }, { id: "analyst", label: words("tabAnalyst") }]}
        selected={selected}
        onSelect={(next) => {
          setHeight(panel.current?.offsetHeight);
          onSelect(next);
        }}
      />
      <div ref={panel} id={panelId(TABS, selected)} role="tabpanel" aria-labelledby={tabId(TABS, selected)} style={{ minHeight: height }}>
        {children}
      </div>
    </>
  );
}

function PlayersBoard({ state, hasInfo, labels: t, onRetry }: { readonly state: LoadState; readonly hasInfo: boolean; readonly labels: AppStrings; readonly onRetry: () => void }) {
  return (
    <>
      <p className="leaderboardRule">{t.leaderboardDescription}</p>
      {hasInfo && state.status === "ready" ? (
        <p className="leaderboardInfo" role="note">
          {t.leaderboardMinGamesInfo.replace("{min}", String(state.data.minGames))}
        </p>
      ) : null}
      {state.status === "ready" ? <LeaderboardTable data={state.data} labels={t} /> : <BoardWait hasFailed={state.status === "error"} labels={t} onRetry={onRetry} />}
    </>
  );
}

function AnalystBoard({ view: { said, show, retry }, words, labels, locale, press }: {
  readonly view: AnalystWeekView;
  readonly words: AnalystTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly press: Press;
}) {
  if (said.status !== "ready") return <BoardWait hasFailed={said.status === "failed"} labels={labels} onRetry={press(retry)} />;
  return <AnalystWeek week={said.week} now={said.now} show={press(show)} t={words} labels={labels} locale={locale} />;
}

/** While a table is on its way, or did not come: then it can be asked for again. */
function BoardWait({ hasFailed, labels: t, onRetry }: { readonly hasFailed: boolean; readonly labels: AppStrings; readonly onRetry: () => void }) {
  if (!hasFailed) return <p className="leaderboardStatus">{t.leaderboardLoading}</p>;
  return (
    <div className="leaderboardStatus">
      <p>{t.leaderboardError}</p>
      <button className="leaderboardRetry" type="button" onClick={onRetry}>
        {t.leaderboardRetry}
      </button>
    </div>
  );
}

function LeaderboardTable({
  data,
  labels: t
}: {
  readonly data: LeaderboardResponse;
  readonly labels: AppStrings;
}) {
  const selfRank = data.me.status === "ranked" ? data.me.entry.rank : null;
  // "Mana vieta" panelis tikai kad spēlētājs NAV redzamajā sarakstā (ārpus top N) vai
  // nav ranžēts/anonīms; ja redzams sarakstā — viņa rinda tiek izcelta (self klase).
  const rankedVisible =
    data.me.status === "ranked" && data.me.entry.rank <= data.entries.length;

  return (
    <>
      {data.entries.length === 0 ? (
        <p className="leaderboardStatus">{t.leaderboardEmpty}</p>
      ) : (
        <div className="leaderboardTable" role="table" aria-label={t.leaderboard}>
          {/* Galvene: īsie saīsinājumi (W/L/G/%) lai tabula ietilpst mobilajā bez
              horizontālā scroll; pilnais nosaukums paliek aria-label/title (a11y). */}
          <div className="leaderboardRow leaderboardHead" role="row">
            <span className="lbRank" role="columnheader">#</span>
            <span className="lbAvatar" role="columnheader" aria-hidden="true" />
            <span className="lbName" role="columnheader">{t.leaderboardColPlayer}</span>
            <span className="lbBadge" role="columnheader" aria-hidden="true" />
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColWins} title={t.leaderboardColWins}>W</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColLosses} title={t.leaderboardColLosses}>L</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColGames} title={t.leaderboardColGames}>G</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColWinRate} title={t.leaderboardColWinRate}>%</span>
            <span className="lbLang" role="columnheader" aria-label={t.leaderboardColLanguage} title={t.leaderboardColLanguage} />
          </div>
          {data.entries.map((entry) => (
            <LeaderboardRow key={entry.rank} entry={entry} self={entry.rank === selfRank} />
          ))}
        </div>
      )}

      {data.me.status === "anonymous" ? (
        <div className="leaderboardSelf" role="note">
          {t.leaderboardAnonymous}
        </div>
      ) : data.me.status === "unranked" ? (
        <div className="leaderboardSelf">
          <strong>{t.leaderboardNotRanked}</strong>{" "}
          {t.leaderboardNotRankedInfo
            .replace("{min}", String(data.minGames))
            .replace("{games}", String(data.me.gamesPlayed))}
        </div>
      ) : !rankedVisible ? (
        <div className="leaderboardSelf">
          <span className="leaderboardSelfLabel">{t.leaderboardYourPosition}</span>
          <div className="leaderboardTable leaderboardSelfTable" role="table" aria-label={t.leaderboardYourPosition}>
            <LeaderboardRow entry={data.me.entry} self />
          </div>
        </div>
      ) : null}
    </>
  );
}

function LeaderboardRow({
  entry,
  self = false
}: {
  readonly entry: LeaderboardEntry;
  readonly self?: boolean;
}) {
  const badge = rankToBadge(entry.rank);
  const winPct = Math.round(entry.winRate * 100);
  const look = listedLook(entry);
  const avatarSrc = avatarUrl(entry.avatar);
  const opener = usePlayerOpener()(accountOf(entry.publicKey, { name: entry.username, avatarSrc, loadout: look }));
  return (
    <div className={`leaderboardRow ${self ? "self" : ""}`} role="row">
      <span className="lbRank" role="cell">{entry.rank}</span>
      <span className="lbAvatar" role="cell">
        <PlayerAvatar place="leaderboard" src={avatarSrc} loadout={look} {...opener} />
      </span>
      <PlayerName variant="compact" loadout={look} className="lbName" role="cell" title={entry.username}>
        {entry.username}
      </PlayerName>
      <span className="lbBadge" role="cell">
        {badge ? (
          <img
            className={`lbBadgeImg ${entry.rank === 1 ? "top1" : entry.rank <= 3 ? "top3" : ""}`}
            src={badgeAssetPath(badge)}
            alt=""
            aria-hidden="true"
          />
        ) : null}
      </span>
      <span className="lbNum" role="cell">{entry.wins}</span>
      <span className="lbNum" role="cell">{entry.losses}</span>
      <span className="lbNum" role="cell">{entry.gamesPlayed}</span>
      <span className="lbNum" role="cell">{winPct}%</span>
      <span className="lbLang" role="cell">{entry.language.toUpperCase()}</span>
    </div>
  );
}

export function TrophyIcon() {
  return <ReliefIcon name="trophy" />;
}
