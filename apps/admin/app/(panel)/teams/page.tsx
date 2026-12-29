"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { apiTeams, type TeamRow } from "@/lib/api";
import { amount, teamHref, teamTitle, utc } from "@/lib/format";

import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { PlayerName } from "../PlayerName";
import { StackTable } from "../StackTable";
import { TeamState } from "./TeamState";

const PAGE_SIZE = 25;

/** What the server said, with what it was asked. `teams: null`: it gave no answer. */
interface Seen {
  readonly typed: string;
  readonly page: number;
  readonly teams: readonly TeamRow[] | null;
  readonly hasMore: boolean;
}

/** All teams, the newest first and the closed ones last. */
export default function TeamsPage() {
  const [typed, setTyped] = useState("");
  const [seen, setSeen] = useState<Seen | null>(null);
  const [isBusy, setIsBusy] = useState(true);

  const load = useCallback(async (words: string, page: number) => {
    setIsBusy(true);
    const answer = await apiTeams(words, PAGE_SIZE, page * PAGE_SIZE);
    setSeen({ typed: words, page, ...(answer.kind === "view" ? answer.view : { teams: null, hasMore: false }) });
    setIsBusy(false);
  }, []);
  useEffect(() => void load("", 0), [load]);

  return (
    <>
      <PageHead title="Teams" />
      <form
        className="searchbar"
        onSubmit={(event) => {
          event.preventDefault();
          void load(typed.trim(), 0);
        }}
      >
        <input aria-label="Search teams" placeholder="Team name, tag, member or ID…" value={typed} onChange={(event) => setTyped(event.target.value)} />
        <button className="secondary" type="submit" disabled={isBusy}>
          Search
        </button>
      </form>
      <div className="panel">
        <TeamsTable teams={seen === null ? undefined : seen.teams} />
      </div>
      {seen === null ? null : <Pager page={seen.page} hasNext={seen.hasMore} busy={isBusy} onPage={(page) => void load(seen.typed, page)} />}
    </>
  );
}

function TeamsTable({ teams }: { readonly teams: readonly TeamRow[] | null | undefined }) {
  if (teams === undefined) return <p className="muted">Loading…</p>;
  if (teams === null) return <p className="muted">Unavailable.</p>;
  if (teams.length === 0) return <p className="muted">No teams found.</p>;
  return (
    <StackTable
      columns={[
        { label: "Team", cell: (team) => <Link href={teamHref(team.id)}>{teamTitle(team)}</Link> },
        { label: "Members", cell: ({ members }) => members },
        { label: "Leader", cell: ({ leader }) => (leader === null ? "—" : <PlayerName {...leader} />) },
        { label: "Bank", cell: ({ bank }) => amount(bank) },
        { label: "Founded (UTC)", cell: ({ createdAt }) => utc(createdAt) },
        { label: "State", cell: (team) => <TeamState team={team} /> }
      ]}
      rows={teams}
      keyOf={({ id }) => id}
    />
  );
}
