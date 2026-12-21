"use client";

import type { classic } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { fetchClassicLeaderboard, fetchClassicStats } from "../../lib/classic/standingsApi";
import { leaderboardView, type LeaderboardRowView, type LeaderboardView } from "../../lib/classic/standingsView";
import { classicTexts } from "../../lib/classic/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { TitledDialog } from "../TitledDialog";
import { TrophyIcon } from "../LeaderboardDialog";

/** The signed-in player who looks at the table: their account, for their own numbers, and their name on it. */
export interface BoardViewer {
  readonly id: string;
  readonly name: string;
}

type Board =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly entries: readonly classic.ClassicLeaderboardEntry[]; readonly stats: classic.ClassicStats | null };

/**
 * Classic Domino's leaderboard: its own table, apart from Domino Poker's. How
 * the rating is counted stands above it always, so an empty table explains
 * itself. A signed-in player short of the games needed is told how many they
 * have; a player whose own numbers did not come still sees the table.
 */
export function ClassicLeaderboardDialog({
  audio,
  labels: t,
  locale,
  viewer,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly viewer: BoardViewer | null;
  readonly onClose: () => void;
}) {
  const ct = classicTexts(locale);
  const [board, setBoard] = useState<Board>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const viewerId = viewer?.id;

  useEffect(() => {
    let cancelled = false;
    setBoard({ status: "loading" });
    void Promise.all([fetchClassicLeaderboard(), viewerId === undefined ? null : fetchClassicStats(viewerId)]).then(([table, own]) => {
      if (cancelled) return;
      setBoard(table.kind === "ready" ? { status: "ready", entries: table.data, stats: own?.kind === "ready" ? own.data : null } : { status: "error" });
    });
    return () => {
      cancelled = true;
    };
  }, [viewerId, tries]);

  const view = leaderboardView(
    board.status === "ready" ? board.entries : [],
    viewer === null || board.status !== "ready" ? null : { name: viewer.name, stats: board.stats },
    ct
  );

  return (
    <TitledDialog
      audio={audio}
      labels={t}
      titleId="classic-leaderboard-title"
      icon={<TrophyIcon />}
      title={ct("lbTitle")}
      description={view.rule}
      className="leaderboardDialog classicDialog classicLeaderboard"
      onClose={onClose}
    >
      {board.status === "loading" ? (
        <p className="leaderboardStatus">{t.leaderboardLoading}</p>
      ) : board.status === "error" ? (
        <div className="leaderboardStatus">
          <p>{t.leaderboardError}</p>
          <button
            className="leaderboardRetry"
            type="button"
            onClick={() => {
              audio.play("uiClick");
              setTries((count) => count + 1);
            }}
          >
            {t.leaderboardRetry}
          </button>
        </div>
      ) : (
        <BoardTable view={view} labels={t} title={ct("lbTitle")} />
      )}
    </TitledDialog>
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
  return (
    <div className={row.own ? "leaderboardRow self" : "leaderboardRow"} role="row" aria-current={row.own ? "true" : undefined}>
      <span className="lbRank" role="cell">{row.rank}</span>
      <span className="lbAvatar" role="cell">
        <img className="lbAvatarImg" src={avatarUrl(row.avatar)} alt="" />
      </span>
      <span className="lbName" role="cell" title={row.name}>{row.name}</span>
      <span className="lbNum" role="cell">{row.wins}</span>
      <span className="lbNum" role="cell">{row.games}</span>
      <span className="lbNum" role="cell">{row.rating}</span>
    </div>
  );
}
