import { useState } from "react";

import { apiTeamHistory, type AdminTeam, type TeamMovement } from "@/lib/api";
import { amount, utc } from "@/lib/format";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../../Answered";
import { Pager } from "../../Pager";
import { PlayerName } from "../../PlayerName";
import { StackTable } from "../../StackTable";
import { movementText, type MovementText } from "../teamText";

const PAGE_SIZE = 25;

/** The books of the bank, the newest row first. */
export function BankTab({ team: { id, closedAt } }: { readonly team: AdminTeam }) {
  const [page, setPage] = useState(0);
  const [known] = useAnswer(`${id} ${page}`, () => apiTeamHistory(id, PAGE_SIZE, page * PAGE_SIZE));
  return (
    <>
      <Answered known={known}>{({ rows }) => (rows.length === 0 ? <p className="muted">No coin has moved yet.</p> : <Movements rows={rows} closedAt={closedAt} />)}</Answered>
      <Pager page={page} hasNext={known.view?.hasMore === true} onPage={setPage} />
    </>
  );
}

function Movements({ rows, closedAt }: { readonly rows: readonly TeamMovement[] } & Pick<AdminTeam, "closedAt">) {
  return (
    <StackTable
      columns={[
        { label: "Time (UTC)", cell: ({ at }) => <span className="nowrap">{utc(at)}</span> },
        { label: "What", cell: (row) => movementText(row, closedAt).what },
        { label: "Player", cell: (row) => <Whoever who={movementText(row, closedAt).who} /> },
        { label: "By", cell: (row) => <Whoever who={movementText(row, closedAt).by} /> },
        { label: "Coins", cell: ({ delta }) => `${delta > 0 ? "+" : ""}${amount(delta)}` },
        { label: "Bank after", cell: ({ balance }) => amount(balance) }
      ]}
      rows={rows}
      keyOf={({ at }) => String(at)}
    />
  );
}

const Whoever = ({ who }: { readonly who: MovementText["who"] }) => (typeof who === "string" || who === null ? who : <PlayerName id={who.id} name={who.name} />);
