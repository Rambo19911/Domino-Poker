"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { adminCrestUrl, apiTeam, type AdminTeam, type Answer, type TeamMember } from "@/lib/api";
import { amount, teamTitle, utc } from "@/lib/format";

import { PageHead } from "../../PageHead";
import { PlayerName } from "../../PlayerName";
import { StackTable } from "../../StackTable";
import { Tabs } from "../../Tabs";
import { TeamState } from "../TeamState";
import { BankTab } from "./BankTab";
import { NameTab } from "./NameTab";

/** One team: what it is at the left, and who and what is in it at the right. Only how it is called and looks can be changed. */
export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  const [answer, setAnswer] = useState<Answer<AdminTeam>>();
  const reload = useCallback(async () => setAnswer(await apiTeam(id)), [id]);
  useEffect(() => void reload(), [reload]);

  if (answer === undefined) return <p className="muted">Loading…</p>;
  if (answer.kind === "view") return <Team key={id} team={answer.view} onChanged={reload} />;
  return (
    <>
      <PageHead title={answer.kind === "refused" ? "Team not found" : "Team"} />
      {answer.kind === "refused" ? null : <p className="muted">{answer.kind === "away" ? "The server does not answer." : "You are signed out."}</p>}
      <Link href="/teams">Back to teams</Link>
    </>
  );
}

function Team({ team, onChanged }: { readonly team: AdminTeam; readonly onChanged: () => Promise<void> }) {
  const { members, requests, applicants } = team;
  return (
    <>
      <PageHead title={teamTitle(team)} />
      <div className="player">
        <TeamCard team={team} />
        <div className="panel">
          <Tabs
            label="What to look at"
            tabs={[
              { key: "members", label: `Members (${members.length})`, content: <MembersTab team={team} /> },
              { key: "bank", label: "Bank", content: <BankTab team={team} /> },
              { key: "requests", label: `Requests (${requests.length + applicants.length})`, content: <RequestsTab team={team} /> },
              { key: "name", label: "Name and crest", content: <NameTab team={team} onChanged={onChanged} /> }
            ]}
          />
        </div>
      </div>
    </>
  );
}

function TeamCard({ team }: { readonly team: AdminTeam }) {
  const { id, crest, members, leaderId, bank, others, burned, payoutsFrom, level, createdAt } = team;
  const leader = members.find((member) => member.id === leaderId);
  const inAll = (coins: "putIn" | "got"): string => amount(members.reduce((sum, member) => sum + member[coins], others[coins]));
  return (
    <section className="panel">
      <img className="avatarImg" src={adminCrestUrl(crest)} alt="" />
      <dl className="kv">
        <dt>State</dt>
        <dd>
          <TeamState team={team} />
        </dd>
        <dt>Leader</dt>
        <dd>{leader === undefined ? "—" : <PlayerName id={leader.id} name={leader.name} />}</dd>
        <dt>Bank</dt>
        <dd>{amount(bank)}</dd>
        <dt>Put in</dt>
        <dd>{inAll("putIn")}</dd>
        <dt>Given out</dt>
        <dd>{inAll("got")}</dd>
        {burned === 0 ? null : (
          <>
            <dt>Burned</dt>
            <dd>{amount(burned)}</dd>
          </>
        )}
        {payoutsFrom === null ? null : (
          <>
            <dt>Gives nothing out before</dt>
            <dd>{utc(payoutsFrom)}</dd>
          </>
        )}
        <dt>Crystal level</dt>
        <dd>{level}</dd>
        <dt>Founded</dt>
        <dd>{utc(createdAt)}</dd>
        <dt>Chat</dt>
        <dd>Private: only its members read it</dd>
        <dt>ID</dt>
        <dd>
          <code>{id}</code>
        </dd>
      </dl>
    </section>
  );
}

function MembersTab({ team: { members, leaderId, others } }: { readonly team: AdminTeam }) {
  // Whoever has left is told of only by the coins they moved.
  const rows: readonly (TeamMember | typeof others)[] = others.putIn + others.got === 0 ? members : [...members, others];
  if (rows.length === 0) return <p className="muted">Nobody is in it.</p>;
  const of = (row: TeamMember | typeof others): TeamMember | undefined => ("id" in row ? row : undefined);
  return (
    <StackTable
      columns={[
        { label: "Player", cell: (row) => <Member member={of(row)} leaderId={leaderId} /> },
        { label: "Joined (UTC)", cell: (row) => when(of(row)?.joinedAt) },
        { label: "Last seen (UTC)", cell: (row) => when(of(row)?.lastSeenAt) },
        { label: "Put in", cell: ({ putIn }) => amount(putIn) },
        { label: "Got", cell: ({ got }) => amount(got) }
      ]}
      rows={rows}
      keyOf={(row) => of(row)?.id ?? "others"}
    />
  );
}

/** `null`: it never was. */
const when = (at: number | null | undefined): string => (at === null ? "never" : at === undefined ? "" : utc(at));

function Member({ member, leaderId }: { readonly member: TeamMember | undefined; readonly leaderId: string | null }) {
  if (member === undefined) return <span className="muted">Players who are in it no more</span>;
  return (
    <>
      <PlayerName id={member.id} name={member.name} /> {member.id === leaderId ? <span className="badge">Leader</span> : null}
      {member.isBanned ? <span className="badge state-halted">Banned</span> : null}
    </>
  );
}

/** Neither what a request is for nor what was said about it: that is between the players. */
function RequestsTab({ team: { requests, applicants } }: { readonly team: AdminTeam }) {
  return (
    <div className="columns">
      <section>
        <h2>For coins from the bank</h2>
        {requests.length === 0 ? (
          <p className="muted">None.</p>
        ) : (
          <StackTable
            columns={[
              { label: "Player", cell: ({ id, name }) => <PlayerName id={id} name={name} /> },
              { label: "Coins", cell: (request) => amount(request.amount) },
              { label: "Asked (UTC)", cell: ({ at }) => utc(at) }
            ]}
            rows={requests}
            keyOf={({ id }) => id}
          />
        )}
      </section>
      <section>
        <h2>To join</h2>
        {applicants.length === 0 ? (
          <p className="muted">None.</p>
        ) : (
          <ul className="attention">
            {applicants.map(({ id, name }) => (
              <li key={id}>
                <PlayerName id={id} name={name} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
