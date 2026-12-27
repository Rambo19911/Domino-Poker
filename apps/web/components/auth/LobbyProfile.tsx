"use client";

import { isLoser, titleForWins, type RankBadgeId } from "@domino-poker/shared";

import { avatarUrl } from "../../lib/auth/avatarUrl";

import { CoinBalance } from "../CoinBalance";
import { PlayerAvatar, TitleWords } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import type { AuthUser } from "../../lib/auth/authApi";
import { shownTitle, titleLabel } from "../../lib/auth/titleLabel";
import type { AuthStatus } from "../../lib/auth/useAuthUser";
import type { AppStrings } from "../../lib/i18n";
import { useLoadout } from "../../lib/store/LoadoutContext";

/** Ieskaitītā statistika (Fāze 3 padod reālus skaitļus; pagaidām noklusējums 0). */
export interface ProfileStats {
  readonly wins: number;
  readonly losses: number;
}

/**
 * Publiskais profila bloks main-lobby. Redzams TIKAI pēc ielogošanās (anonīmam —
 * nekas; ielogošanās notiek caur topbar login ikonu). Pats bloks ir klikšķināms
 * ieejas punkts uz profila rediģēšanu. Izkārtojumu (desktop: avatars augšā +
 * stats taisnstūris zem; mobilā: kreisie stats | avatars | labie stats) nosaka CSS
 * (`grid-template-areas`), sinhroni ar wheel↔compact pārslēgu.
 */
export function LobbyProfile({
  labels: t,
  status,
  user,
  stats,
  rankBadge,
  balance,
  onOpen
}: {
  readonly labels: AppStrings;
  readonly status: AuthStatus;
  readonly user: AuthUser | null;
  readonly stats?: ProfileStats;
  readonly rankBadge?: RankBadgeId | null;
  /** Zelta monētu bilance (Fāze 1); `null`, ja vēl neielādēta. */
  readonly balance?: number | null;
  readonly onOpen: () => void;
}) {
  const loadout = useLoadout();
  // Anonīmam / ielādes laikā NEKĀDA profila apzīmējuma (sk. lietotāja prasību).
  if (status !== "authenticated" || user === null) {
    return null;
  }

  const wins = stats?.wins ?? 0;
  const losses = stats?.losses ?? 0;
  const games = wins + losses;
  const winRate = games > 0 ? Math.round((wins / games) * 100) : 0;
  const title = shownTitle(loadout, titleLabel(t, titleForWins(wins)));
  const loser = isLoser(wins, losses);

  return (
    <button
      type="button"
      className="lobbyProfile lobbyProfileAuthed"
      lang={t.localeCode}
      onClick={onOpen}
      aria-label={t.profile}
    >
      <span className="lobbyProfileStats lobbyProfileStatsLeft">
        <ProfileStat label={t.statsWins} value={String(wins)} />
        <ProfileStat label={t.statsWinRate} value={`${winRate}%`} />
      </span>
      <span className="lobbyProfileAvatarBlock">
        <PlayerAvatar place="lobby" src={avatarUrl(user.avatar, user.publicKey, user.avatarVersion)} loadout={loadout} rankBadge={rankBadge} />
        <PlayerName variant="full" loadout={loadout} className="lobbyProfileName">{user.username}</PlayerName>
        <span className="lobbyProfileTitle"><TitleWords loadout={loadout}>{title}</TitleWords></span>
        {typeof balance === "number" ? (
          <CoinBalance className="lobbyProfileBalance" value={balance} label={t.balanceLabel} localeCode={t.localeCode} />
        ) : null}
        {loser ? <span className="lobbyProfileLoser">{t.titleLoser}</span> : null}
      </span>
      <span className="lobbyProfileStats lobbyProfileStatsRight">
        <ProfileStat label={t.statsLosses} value={String(losses)} />
        <ProfileStat label={t.statsGames} value={String(games)} />
      </span>
    </button>
  );
}

function ProfileStat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <span className="lobbyProfileStat">
      <span className="lobbyProfileStatValue">{value}</span>
      <span className="lobbyProfileStatLabel">{label}</span>
    </span>
  );
}
