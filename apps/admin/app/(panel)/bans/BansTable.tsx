import type { Ban } from "@/lib/api";
import { utc } from "@/lib/format";

import { PlayerName } from "../PlayerName";
import { StackTable } from "../StackTable";

type BanStatus = "active" | "expired" | "revoked";

function statusOf({ revokedAt, expiresAt }: Ban, now: number): BanStatus {
  if (revokedAt !== undefined) return "revoked";
  return expiresAt === undefined || expiresAt > now ? "active" : "expired";
}

/** Every ban, the newest first; only one that still holds can be revoked. */
export function BansTable({ bans, now, isBusy = false, onRevoke }: { readonly bans: readonly Ban[]; readonly now: number; readonly isBusy?: boolean; readonly onRevoke: (id: string) => void }) {
  return (
    <StackTable
      columns={[
        { label: "Who", cell: ({ userId, username, ip }) => (userId === undefined ? `ip ${ip}` : <PlayerName id={userId} name={username} />) },
        { label: "Reason", cell: ({ reason }) => reason },
        { label: "Duration", cell: ({ durationLabel }) => durationLabel },
        { label: "Status", cell: (ban) => statusOf(ban, now) },
        { label: "Created (UTC)", cell: ({ createdAt }) => <span className="nowrap">{utc(createdAt)}</span> },
        {
          label: "End it",
          cell: (ban) =>
            statusOf(ban, now) === "active" ? (
              <button type="button" className="secondary" disabled={isBusy} onClick={() => onRevoke(ban.id)}>
                Revoke
              </button>
            ) : null
        }
      ]}
      rows={bans}
      keyOf={({ id }) => id}
      rowClass={(ban) => (statusOf(ban, now) === "active" ? undefined : "muted")}
    />
  );
}
