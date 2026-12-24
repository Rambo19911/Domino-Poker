"use client";

import type { Rules } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { fetchClassicLeaderboard, fetchClassicStats, type StandingsRead } from "../../lib/classic/standingsApi";
import { leaderboardView, standingsWords, type LeaderboardRowView, type LeaderboardView } from "../../lib/classic/standingsView";
import { classicTexts } from "../../lib/classic/texts";
import { FIVES_ON } from "../../lib/fives/fivesSwitch";
import type { AppStrings, Locale } from "../../lib/i18n";
import { accountOf } from "../../lib/profile/player";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { TitledDialog } from "../TitledDialog";
import { TrophyIcon } from "../LeaderboardDialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { PlayerWindows, usePlayerOpener } from "../profile/PlayerWindows";
import { GameStandings } from "./ClassicStatsSection";

/** The signed-in player who looks at the table: their account and its sign-in, for their own numbers, and their name on it. */
export interface BoardViewer {
  readonly id: string;
  readonly name: string;
  readonly getToken: () => string | undefined;
}

type Board =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly entries: readonly classic.ClassicLeaderboardEntry[]; readonly stats: classic.ClassicStats | null };

/** A game's table and the viewer's own numbers in it, read anew for each game, each viewer and each retry. */
function useBoard(rules: Rules, viewer: BoardViewer | null): { readonly board: Board; readonly retry: () => void } {
  const [board, setBoard] = useState<Board>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const viewerId = viewer?.id;
  const getToken = viewer?.getToken;
  useEffect(() => {
    let cancelled = false;
    setBoard({ status: "loading" });
    void Promise.all([fetchClassicLeaderboard(rules), getToken === undefined ? null : fetchClassicStats(getToken(), rules)]).then(([table, own]) => {
      if (!cancelled) setBoard(boardOf(table, own));
    });
    return () => {
      cancelled = true;
    };
  }, [rules, viewerId, getToken, tries]);
  return { board, retry: () => setTries((count) => count + 1) };
}

/** Without the table there is nothing to show; without the viewer's own numbers the table still shows. */
function boardOf(table: StandingsRead<readonly classic.ClassicLeaderboardEntry[]>, own: StandingsRead<classic.ClassicStats> | null): Board {
  if (table.kind !== "ready") return { status: "error" };
  return { status: "ready", entries: table.data, stats: own?.kind === "ready" ? own.data : null };
}

/**
 * Classic Domino's leaderboard: its own table, apart from Domino Poker's. How
 * the rating is counted stands above it always, so an empty table explains
 * itself. A signed-in player short of the games needed is told how many they
 * have; a player whose own numbers did not come still sees the table. A switch
 * under the title turns it to All Fives' table.
 */
export function ClassicLeaderboardDialog({
  audio,
  labels: t,
  locale,
  viewer,
  opensOn = "classic",
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly viewer: BoardViewer | null;
  /** The game whose table shows first. */
  readonly opensOn?: Rules;
  readonly onClose: () => void;
}) {
  const ct = classicTexts(locale);
  const [rules, setRules] = useState(opensOn);
  const { title } = standingsWords(rules, locale);
  const { board, retry } = useBoard(rules, viewer);
  const ready = board.status === "ready" ? board : null;
  const view = leaderboardView(ready?.entries ?? [], viewer === null || ready === null ? null : { name: viewer.name, stats: ready.stats }, ct);

  return (
    <PlayerWindows labels={t} playClick={() => audio.play("uiClick")} inPlace>
      <TitledDialog
        audio={audio}
        labels={t}
        titleId="classic-leaderboard-title"
        icon={<TrophyIcon />}
        title={title}
        description={FIVES_ON ? undefined : view.rule}
        className="leaderboardDialog classicDialog classicLeaderboard"
        onClose={onClose}
      >
        <GameStandings
          base="classic-leaderboard"
          locale={locale}
          rules={rules}
          onRules={(next) => {
            audio.play("uiClick");
            setRules(next);
          }}
        >
          {FIVES_ON ? <p className="leaderboardRule">{view.rule}</p> : null}
          {ready === null ? (
            <BoardWait
              failed={board.status === "error"}
              labels={t}
              onRetry={() => {
                audio.play("uiClick");
                retry();
              }}
            />
          ) : (
            <BoardTable view={view} labels={t} title={title} />
          )}
        </GameStandings>
      </TitledDialog>
    </PlayerWindows>
  );
}

/** While the table is on its way, or did not come: then it can be asked for again. */
function BoardWait({ failed, labels: t, onRetry }: { readonly failed: boolean; readonly labels: AppStrings; readonly onRetry: () => void }) {
  if (!failed) return <p className="leaderboardStatus">{t.leaderboardLoading}</p>;
  return (
    <div className="leaderboardStatus">
      <p>{t.leaderboardError}</p>
      <button className="leaderboardRetry" type="button" onClick={onRetry}>
        {t.leaderboardRetry}
      </button>
    </div>
  );
}

function BoardTable({ view, labels: t, title }: { readonly view: LeaderboardView; readonly labels: AppStrings; readonly title: string }) {
  return (
    <>
      {view.empty === null ? (
        <div className="leaderboardTable" role="table" aria-label={title}>
          {/* Short heads (W, G, %) keep the table on a phone; the whole word is the head's name. */}
          <div className="leaderboardRow leaderboardHead" role="row">
            <span className="lbRank" role="columnheader">#</span>
            <span className="lbAvatar" role="columnheader" />
            <span className="lbName" role="columnheader">{t.leaderboardColPlayer}</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColWins} title={t.leaderboardColWins}>W</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColGames} title={t.leaderboardColGames}>G</span>
            <span className="lbNum" role="columnheader" aria-label={t.leaderboardColWinRate} title={t.leaderboardColWinRate}>%</span>
          </div>
          {view.rows.map((row) => (
            <BoardRow key={row.rank} row={row} />
          ))}
        </div>
      ) : (
        <p className="leaderboardStatus">{view.empty}</p>
      )}
      {view.yours === null ? null : (
        <div className="leaderboardSelf" role="note">
          {view.yours}
        </div>
      )}
    </>
  );
}

function BoardRow({ row }: { readonly row: LeaderboardRowView }) {
  const avatarSrc = avatarUrl(row.avatar);
  const opener = usePlayerOpener()(accountOf(row.publicKey, { name: row.name, avatarSrc, loadout: row.loadout }));
  return (
    <div className={row.own ? "leaderboardRow self" : "leaderboardRow"} role="row" aria-current={row.own ? "true" : undefined}>
      <span className="lbRank" role="cell">{row.rank}</span>
      <span className="lbAvatar" role="cell">
        <PlayerAvatar place="leaderboard" src={avatarSrc} loadout={row.loadout} {...opener} />
      </span>
      <PlayerName variant="compact" loadout={row.loadout} className="lbName" role="cell" title={row.name}>{row.name}</PlayerName>
      <span className="lbNum" role="cell">{row.wins}</span>
      <span className="lbNum" role="cell">{row.games}</span>
      <span className="lbNum" role="cell">{row.rating}</span>
    </div>
  );
}
