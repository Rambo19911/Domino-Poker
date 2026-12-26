"use client";

import { useEffect, useState } from "react";

import { apiPlayerLogins, type LoginHistoryPage } from "@/lib/api";
import { utc } from "@/lib/format";

import { Pager } from "../../Pager";
import { StackTable } from "../../StackTable";

const PAGE_SIZE = 25;

/** Who signed in to the account, and who tried to. */
export function LoginHistory({ id }: { readonly id: string }) {
  const [page, setPage] = useState(0);
  const [logins, setLogins] = useState<LoginHistoryPage | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void apiPlayerLogins(id, PAGE_SIZE, page * PAGE_SIZE).then((answer) => {
      if (isCurrent) setLogins(answer);
    });
    return () => {
      isCurrent = false;
    };
  }, [id, page]);

  if (logins === null) return <p className="muted">Loading…</p>;
  if (logins.total === 0) return <p className="muted">No login attempts recorded.</p>;
  return (
    <section>
      <h2>Login history</h2>
      <p className="muted">{`${logins.total} total · ${logins.failed} failed`}</p>
      <StackTable
        columns={[
          { label: "Time (UTC)", cell: ({ createdAt }) => <span className="nowrap">{utc(createdAt)}</span> },
          { label: "Result", cell: ({ success }) => (success ? "success" : "failed") },
          { label: "IP", cell: ({ ip }) => ip ?? "—" },
          { label: "Source", cell: ({ source }) => source },
          { label: "Browser", cell: ({ userAgent }) => <span className="small breaks">{userAgent ?? "—"}</span> }
        ]}
        rows={logins.entries}
        keyOf={(attempt) => attempt.id}
        rowClass={({ success }) => (success ? undefined : "rowDanger")}
      />
      <Pager page={page} hasNext={(page + 1) * PAGE_SIZE < logins.total} onPage={setPage} />
    </section>
  );
}
