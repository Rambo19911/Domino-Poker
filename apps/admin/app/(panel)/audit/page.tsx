"use client";

import { useEffect, useState } from "react";

import { apiAudit, type AuditEntry } from "@/lib/api";

import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { AuditTable } from "./AuditTable";

const PAGE_SIZE = 25;

/** Audit History (sk. docs/TODO/admin-panel-plan.md, Fāze 0, sadaļa 22). */
export default function AuditPage() {
  const [page, setPage] = useState(0);
  const [entries, setEntries] = useState<readonly AuditEntry[] | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void apiAudit(PAGE_SIZE, page * PAGE_SIZE).then((answer) => {
      if (isCurrent) setEntries(answer);
    });
    return () => {
      isCurrent = false;
    };
  }, [page]);

  return (
    <>
      <PageHead title="Audit">Every admin action is recorded here.</PageHead>
      <div className="panel">
        {entries === null ? <p className="muted">Loading…</p> : entries.length === 0 ? <p className="muted">No audit entries yet.</p> : <AuditTable entries={entries} />}
      </div>
      <Pager page={page} hasNext={entries?.length === PAGE_SIZE} onPage={setPage} />
    </>
  );
}
