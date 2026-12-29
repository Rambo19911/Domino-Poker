"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { adminAvatarUrl, apiPlayerOverview, apiPlayerTeam, type PlayerOverview, type TeamSign } from "@/lib/api";
import { amount, teamHref, teamTitle, utc } from "@/lib/format";

import { PageHead } from "../../PageHead";
import { Tabs } from "../../Tabs";
import { AdjustCoinsForm, BanPlayerForm, CorrectStatsForm, DangerZoneForm, EditAccountForm, ResetPasswordForm } from "./forms";
import { InvitationFacts, InvitationsTab, useInvitations, type InvitationsSeen } from "./Invitations";
import { LoginHistory } from "./LoginHistory";

/** One player: the account at the left, and what can be done with it at the right, one thing at a time. */
export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  /** `null`: there is no such player. */
  const [overview, setOverview] = useState<PlayerOverview | null | undefined>(undefined);
  const reload = useCallback(async () => setOverview((await apiPlayerOverview(id)) ?? null), [id]);
  useEffect(() => void reload(), [reload]);

  if (overview === undefined) return <p className="muted">Loading…</p>;
  if (overview === null) {
    return (
      <>
        <PageHead title="Player not found" />
        <Link href="/players">Back to players</Link>
      </>
    );
  }
  return <Player key={id} id={id} overview={overview} onChanged={reload} />;
}

function Player({ id, overview, onChanged }: { readonly id: string; readonly overview: PlayerOverview; readonly onChanged: () => Promise<void> }) {
  const { account, balance, stats } = overview;
  const { username, email, avatar } = account;
  const invitations = useInvitations(id);
  return (
    <>
      <PageHead title={username} />
      <div className="player">
        <AccountCard overview={overview} invitations={invitations} />
        <div className="panel">
          <Tabs
            label="What to do with the account"
            tabs={[
              { key: "edit", label: "Edit", content: <EditAccountForm id={id} username={username} email={email ?? ""} avatar={avatar} onChanged={onChanged} /> },
              { key: "coins", label: "Coins", content: <AdjustCoinsForm id={id} balance={balance} onChanged={onChanged} /> },
              { key: "stats", label: "Stats", content: <CorrectStatsForm id={id} wins={stats?.wins ?? 0} losses={stats?.losses ?? 0} onChanged={onChanged} /> },
              { key: "password", label: "Password", content: <ResetPasswordForm id={id} hasEmail={email !== undefined} /> },
              { key: "ban", label: "Ban", content: <BanPlayerForm id={id} /> },
              { key: "invitations", label: "Invitations", content: <InvitationsTab {...invitations} /> },
              { key: "logins", label: "Logins", content: <LoginHistory id={id} /> },
              { key: "delete", label: "Export, delete", content: <DangerZoneForm id={id} username={username} /> }
            ]}
          />
        </div>
      </div>
    </>
  );
}

function AccountCard({ overview: { account, balance, stats, logins }, invitations }: { readonly overview: PlayerOverview; readonly invitations: InvitationsSeen }) {
  const lastLogin = logins.recent.find(({ success }) => success);
  return (
    <section className="panel">
      <img className="avatarImg" src={adminAvatarUrl(account.avatar, account.id)} alt="" />
      <dl className="kv">
        <dt>Coins</dt>
        <dd>{amount(balance)}</dd>
        <dt>Games online</dt>
        <dd>{stats === null ? "none yet" : `${stats.wins} W / ${stats.losses} L of ${stats.gamesPlayed}`}</dd>
        <dt>Email</dt>
        <dd>{account.email ?? "—"}</dd>
        <dt>Last login</dt>
        <dd>{lastLogin === undefined ? "—" : utc(lastLogin.createdAt)}</dd>
        <dt>Registered</dt>
        <dd>{utc(account.createdAt)}</dd>
        <TeamFact playerId={account.id} />
        <InvitationFacts seen={invitations.seen} />
        <dt>ID</dt>
        <dd>
          <code>{account.id}</code>
        </dd>
      </dl>
    </section>
  );
}

/** Nothing for a player who is in no team. */
function TeamFact({ playerId }: { readonly playerId: string }) {
  const [team, setTeam] = useState<TeamSign | null>(null);
  useEffect(() => void apiPlayerTeam(playerId).then((answer) => setTeam(answer.kind === "view" ? answer.view.team : null)), [playerId]);
  if (team === null) return null;
  return (
    <>
      <dt>Team</dt>
      <dd>
        <Link href={teamHref(team.id)}>{teamTitle(team)}</Link>
      </dd>
    </>
  );
}
