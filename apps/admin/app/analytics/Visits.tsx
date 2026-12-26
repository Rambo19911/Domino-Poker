"use client";

import { useEffect, useState } from "react";

import { apiAnalyticsVisits, type VisitSummary } from "@/lib/api";
import { VisitsPanel, type VisitsChoice } from "./VisitsPanel";

/** The visits' panel with what it asks the server for. Shown only to an admin who is signed in. */
export function Visits() {
  const [choice, setChoice] = useState<VisitsChoice>({ days: 7, by: "day", without: "" });
  /** The last answer and what it was asked for: another question shows as loading, never as old numbers. */
  const [answer, setAnswer] = useState<{ days: number; without: string; summary: VisitSummary | null } | null>(null);
  const { days, without } = choice;

  useEffect(() => {
    let isCurrent = true;
    void apiAnalyticsVisits(days, without).then((summary) => {
      if (isCurrent) setAnswer({ days, without, summary });
    });
    return () => {
      isCurrent = false;
    };
  }, [days, without]);

  const isAnswered = answer?.days === days && answer.without === without;
  return <VisitsPanel summary={isAnswered ? answer.summary : undefined} choice={choice} onChoice={setChoice} />;
}
