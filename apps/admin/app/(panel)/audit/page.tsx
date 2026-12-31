"use client";

import { useState } from "react";

import { apiAudit } from "@/lib/api";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { AuditTable } from "./AuditTable";

const PAGE_SIZE = 25;

/** Audit History (sk. docs/TODO/admin-panel-plan.md, Fāze 0, sadaļa 22). */
export default function AuditPage() {
  const [page, setPage] = useState(0);
  const [known] = useAnswer(String(page), () => apiAudit(PAGE_SIZE, page * PAGE_SIZE));

  return (
    <>
      <PageHead title="Audit">Every admin action is recorded here.</PageHead>
      <div className="panel">
        <Answered known={known}>{({ entries }) => (entries.length === 0 ? <p className="muted">No audit entries yet.</p> : <AuditTable entries={entries} />)}</Answered>
      </div>
      <Pager page={page} hasNext={known.view?.entries.length === PAGE_SIZE} onPage={setPage} />
    </>
  );
}
