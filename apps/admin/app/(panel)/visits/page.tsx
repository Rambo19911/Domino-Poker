"use client";

import { useEffect, useState } from "react";

import { apiAnalyticsVisits, type VisitSummary } from "@/lib/api";
import { PageHead } from "../PageHead";
import { VisitsPanel, type VisitsChoice } from "./VisitsPanel";

export default function VisitsPage() {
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
  return (
    <>
      <PageHead title="Visits" />
      <VisitsPanel summary={isAnswered ? answer.summary : undefined} choice={choice} onChoice={setChoice} />
    </>
  );
}
