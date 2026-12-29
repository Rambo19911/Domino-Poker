import { useEffect, useState } from "react";

import { apiTeamHistory, type AdminTeam, type TeamMovement } from "@/lib/api";
import { amount, utc } from "@/lib/format";

import { Pager } from "../../Pager";
import { PlayerName } from "../../PlayerName";
import { StackTable } from "../../StackTable";
import { movementText, type MovementText } from "../teamText";

const PAGE_SIZE = 25;

/** The books of the bank, the newest row first. `undefined`: on their way; `null`: no answer. */
export function BankTab({ team: { id, closedAt } }: { readonly team: AdminTeam }) {
  const [page, setPage] = useState(0);
  const [seen, setSeen] = useState<{ readonly rows: readonly TeamMovement[]; readonly hasMore: boolean } | null>();
  useEffect(() => {
    let isCurrent = true;
    void apiTeamHistory(id, PAGE_SIZE, page * PAGE_SIZE).then((answer) => {
      if (isCurrent) setSeen(answer.kind === "view" ? answer.view : null);
    });
    return () => {
      isCurrent = false;
    };
  }, [id, page]);

  if (seen === undefined) return <p className="muted">Loading…</p>;
  if (seen === null) return <p className="muted">Unavailable.</p>;
  if (seen.rows.length === 0) return <p className="muted">No coin has moved yet.</p>;
  return (
    <>
      <StackTable
        columns={[
          { label: "Time (UTC)", cell: ({ at }) => <span className="nowrap">{utc(at)}</span> },
          { label: "What", cell: (row) => movementText(row, closedAt).what },
          { label: "Player", cell: (row) => <Whoever who={movementText(row, closedAt).who} /> },
          { label: "By", cell: (row) => <Whoever who={movementText(row, closedAt).by} /> },
          { label: "Coins", cell: ({ delta }) => `${delta > 0 ? "+" : ""}${amount(delta)}` },
          { label: "Bank after", cell: ({ balance }) => amount(balance) }
        ]}
        rows={seen.rows}
        keyOf={({ at }) => String(at)}
      />
      <Pager page={page} hasNext={seen.hasMore} onPage={setPage} />
    </>
  );
}

const Whoever = ({ who }: { readonly who: MovementText["who"] }) => (typeof who === "string" || who === null ? who : <PlayerName id={who.id} name={who.name} />);
