"use client";

import Link from "next/link";
import { useState } from "react";

import { onlyOf } from "@/lib/answer";
import { apiReports, type ReportRow, type ReportState } from "@/lib/api";
import { utc } from "@/lib/format";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { StackTable, type Column } from "../StackTable";
import { Person, Words } from "./ReportParts";

const PAGE_SIZE = 25;
const STATES = { open: "Open", closed: "Closed" } as const satisfies Record<ReportState, string>;

/** The talks that players reported, the newest first. The letters are asked for only by the page of one report. */
export default function ReportsPage() {
  const [{ state, page }, setAsked] = useState<{ readonly state: ReportState; readonly page: number }>({ state: "open", page: 0 });
  const asked = `${state} ${page}`;
  const [lastKnown] = useAnswer(asked, () => apiReports(state, PAGE_SIZE, page * PAGE_SIZE));
  const known = onlyOf(lastKnown, asked);
  return (
    <>
      <PageHead title="Reports">Talks that players reported. Each reading of the letters is in the audit log.</PageHead>
      <div className="panel">
        <div className="row">
          <div className="toggle">
            {(["open", "closed"] as const).map((one) => (
              <button key={one} type="button" className="secondary" aria-pressed={one === state} onClick={() => setAsked({ state: one, page: 0 })}>
                {STATES[one]}
              </button>
            ))}
          </div>
        </div>
        <Answered known={known}>{({ reports }) => (reports.length === 0 ? <p className="muted">{`No ${state} reports.`}</p> : <ReportsTable reports={reports} state={state} />)}</Answered>
      </div>
      <Pager page={page} hasNext={known.view?.hasMore === true} onPage={(next) => setAsked({ state, page: next })} />
    </>
  );
}

const CLOSED: Column<ReportRow> = { label: "Closed (UTC)", cell: ({ closedAt }) => (closedAt === null ? null : <span className="nowrap">{utc(closedAt)}</span>) };

function ReportsTable({ reports, state }: { readonly reports: readonly ReportRow[]; readonly state: ReportState }) {
  return (
    <StackTable
      columns={[
        { label: "Sent (UTC)", cell: ({ at }) => <span className="nowrap">{utc(at)}</span> },
        { label: "Reported by", cell: ({ reporter }) => <Person who={reporter} /> },
        { label: "Reported", cell: ({ reported }) => <Person who={reported} /> },
        { label: "In these words", cell: ({ reason }) => <Words>{reason}</Words> },
        ...(state === "closed" ? [CLOSED] : []),
        { label: "Letters", cell: ({ id }) => <Link href={`/reports/${encodeURIComponent(id)}`}>Read the letters</Link> }
      ]}
      rows={reports}
      keyOf={({ id }) => id}
    />
  );
}
