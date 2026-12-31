import type { PressStatus } from "@/lib/usePress";

/** What came of the last press of a form. */
export function StatusLine({ status }: { readonly status: PressStatus }) {
  if (status === null) return null;
  return status === "busy" ? <p className="muted">Working…</p> : <p className={status.isDone ? "ok" : "error"}>{status.text}</p>;
}
