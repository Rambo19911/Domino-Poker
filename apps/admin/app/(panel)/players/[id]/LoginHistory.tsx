"use client";

import { useState } from "react";

import { apiPlayerLogins, type LoginHistoryPage } from "@/lib/api";
import { utc } from "@/lib/format";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../../Answered";
import { Pager } from "../../Pager";
import { StackTable } from "../../StackTable";

const PAGE_SIZE = 25;

/** Who signed in to the account, and who tried to. */
export function LoginHistory({ id }: { readonly id: string }) {
  const [page, setPage] = useState(0);
  const [known] = useAnswer(`${id} ${page}`, () => apiPlayerLogins(id, PAGE_SIZE, page * PAGE_SIZE));
  return (
    <section>
      <Answered known={known}>{(logins) => (logins.total === 0 ? <p className="muted">No login attempts recorded.</p> : <Logins {...logins} />)}</Answered>
      <Pager page={page} hasNext={known.view !== undefined && (page + 1) * PAGE_SIZE < known.view.total} onPage={setPage} />
    </section>
  );
}

function Logins({ total, failed, entries }: LoginHistoryPage) {
  return (
    <>
      <h2>Login history</h2>
      <p className="muted">{`${total} total · ${failed} failed`}</p>
      <StackTable
        columns={[
          { label: "Time (UTC)", cell: ({ createdAt }) => <span className="nowrap">{utc(createdAt)}</span> },
          { label: "Result", cell: ({ success }) => (success ? "success" : "failed") },
          { label: "IP", cell: ({ ip }) => ip ?? "—" },
          { label: "Source", cell: ({ source }) => source },
          { label: "Browser", cell: ({ userAgent }) => <span className="small breaks">{userAgent ?? "—"}</span> }
        ]}
        rows={entries}
        keyOf={(attempt) => attempt.id}
        rowClass={({ success }) => (success ? undefined : "rowDanger")}
      />
    </>
  );
}
