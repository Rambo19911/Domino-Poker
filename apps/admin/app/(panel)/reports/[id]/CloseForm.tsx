import { useState } from "react";

import { notDone } from "@/lib/answer";
import { apiCloseReport } from "@/lib/api";
import { usePress } from "@/lib/usePress";

import { StatusLine } from "../../StatusLine";
import { reasonProblem } from "../../switches/switchText";
import { refusalText } from "./refusalText";

/** The page is not asked for again afterwards: that would be one more reading in the audit log. */
export function CloseForm({ id, isClosed, onClosed }: { readonly id: string; readonly isClosed: boolean; readonly onClosed: () => void }) {
  const [reason, setReason] = useState("");
  const { status, press, complain } = usePress();
  if (isClosed) return <StatusLine status={status} />;

  const close = async (): Promise<void> => {
    const problem = reason.trim() === "" ? "A reason is needed." : reasonProblem(reason);
    if (problem !== null) return complain(problem);
    await press(() => apiCloseReport(id, reason.trim()), {
      onDone: ({ isNew }) => {
        onClosed();
        return isNew ? "The report is closed." : "It was closed before. This reason is not kept.";
      },
      // The list tells it without a reading.
      whyNot: notDone("Open Reports to see.", refusalText)
    });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <label>
        Reason (for the audit log)
        <input value={reason} onChange={({ target }) => setReason(target.value)} />
      </label>
      <button type="submit" disabled={status === "busy"}>
        Close the report
      </button>
      <StatusLine status={status} />
    </form>
  );
}
