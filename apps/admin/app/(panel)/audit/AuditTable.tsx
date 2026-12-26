"use client";

import { useState } from "react";

import type { AuditEntry } from "@/lib/api";
import { utc } from "@/lib/format";

import { PlayerName } from "../PlayerName";
import { StackTable } from "../StackTable";

/** The admin's actions, the newest first, each with what it changed. */
export function AuditTable({ entries }: { readonly entries: readonly AuditEntry[] }) {
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <StackTable
      columns={[
        { label: "Time (UTC)", cell: ({ createdAt }) => <span className="nowrap">{utc(createdAt)}</span> },
        { label: "Action", cell: ({ action }) => action },
        { label: "Target", cell: (entry) => <Target entry={entry} /> },
        { label: "Summary", cell: ({ summary }) => summary },
        { label: "IP", cell: ({ ip }) => ip ?? "—" },
        {
          label: "Change",
          cell: ({ id, diff }) =>
            diff === undefined || diff === null ? null : (
              <button className="secondary" type="button" aria-expanded={opened === id} onClick={() => setOpened(opened === id ? null : id)}>
                {opened === id ? "Hide" : "Show"}
              </button>
            )
        }
      ]}
      rows={entries}
      keyOf={({ id }) => id}
      under={({ id, diff }) => (opened === id ? <code>{JSON.stringify(diff, null, 2)}</code> : null)}
    />
  );
}

function Target({ entry: { targetType, targetId = "", targetName } }: { readonly entry: AuditEntry }) {
  if (targetType === undefined) return "—";
  return targetType === "player" ? <PlayerName id={targetId} name={targetName} /> : `${targetType} ${targetId}`;
}
