import type { TeamRow } from "@/lib/api";
import { utc } from "@/lib/format";

/** Whether a team goes on, and since or until when it does not. */
export function TeamState({ team: { closedAt, closesAt } }: { readonly team: Pick<TeamRow, "closedAt" | "closesAt"> }) {
  if (closedAt !== null) return <span className="badge">{`Closed ${utc(closedAt)}`}</span>;
  return closesAt === null ? <span className="badge state-running">Open</span> : <span className="badge state-cancelled">{`Closes ${utc(closesAt)}`}</span>;
}
