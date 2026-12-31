"use client";

import { useCallback, useEffect, useState } from "react";

import { learn, NOTHING_KNOWN, type Known } from "@/lib/answer";
import { apiPlayers, type PlayerRow } from "@/lib/api";
import { utc } from "@/lib/format";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { PlayerName } from "../PlayerName";
import { StackTable } from "../StackTable";

const PAGE_SIZE = 25;

/**
 * Players search + list (Phase 1.1). Search by id / display name / email; sorted by last
 * successful login (server-side). The list endpoint returns no total, so "has more" is
 * inferred from a full page (PAGE_SIZE rows).
 */
export default function PlayersPage() {
  const [query, setQuery] = useState("");
  // The query that the current results reflect (so paging keeps the active search).
  const [activeQuery, setActiveQuery] = useState("");
  const [page, setPage] = useState(0);
  const [known, setKnown] = useState<Known<{ readonly players: readonly PlayerRow[] }>>(NOTHING_KNOWN);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (q: string, p: number) => {
    setLoading(true);
    // Whoever searches wants the answer to that, and never the players of the search before.
    setKnown(learn(NOTHING_KNOWN, await apiPlayers(q, PAGE_SIZE, p * PAGE_SIZE)));
    setActiveQuery(q);
    setPage(p);
    setLoading(false);
  }, []);

  useEffect(() => void load("", 0), [load]);

  return (
    <>
      <PageHead title="Players" />
      <form
        className="searchbar"
        onSubmit={(e) => {
          e.preventDefault();
          void load(query, 0);
        }}
      >
        <input aria-label="Search players" placeholder="ID, name or email…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="secondary" type="submit" disabled={loading}>
          {loading ? "Searching…" : "Search"}
        </button>
      </form>

      <div className="panel">
        <Answered known={known}>{({ players }) => (players.length === 0 ? <p className="muted">No players found.</p> : <PlayersTable players={players} />)}</Answered>
      </div>
      <Pager page={page} hasNext={known.view?.players.length === PAGE_SIZE} busy={loading} onPage={(next) => void load(activeQuery, next)} />
    </>
  );
}

/** The id is on the player's page: here it only took the room of the rest. */
function PlayersTable({ players }: { readonly players: readonly PlayerRow[] }) {
  return (
    <StackTable
      columns={[
        { label: "Player", cell: ({ id, username }) => <PlayerName id={id} name={username} /> },
        { label: "Email", cell: ({ email }) => email ?? "—" },
        { label: "Last login (UTC)", cell: ({ lastLoginAt }) => (lastLoginAt === undefined ? "never" : utc(lastLoginAt)) },
        { label: "Registered (UTC)", cell: ({ createdAt }) => utc(createdAt) }
      ]}
      rows={players}
      keyOf={({ id }) => id}
    />
  );
}
