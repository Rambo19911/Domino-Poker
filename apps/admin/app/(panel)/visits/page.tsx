"use client";

import { useState } from "react";

import { onlyOf, shownOf } from "@/lib/answer";
import { apiAnalyticsVisits } from "@/lib/api";
import { useAnswer } from "@/lib/useAnswer";

import { Unanswered } from "../Answered";
import { PageHead } from "../PageHead";
import { VisitsPanel, type VisitsChoice } from "./VisitsPanel";

export default function VisitsPage() {
  const [choice, setChoice] = useState<VisitsChoice>({ days: 7, by: "day", without: "" });
  const { days, without } = choice;
  const asked = `${days} ${without}`;
  const [last] = useAnswer(asked, () => apiAnalyticsVisits(days, without));
  // Another question shows as loading, never as old numbers.
  const known = onlyOf(last, asked);
  return (
    <>
      <PageHead title="Visits" />
      <Unanswered parts={{ visits: known }} />
      <VisitsPanel summary={shownOf(known)} choice={choice} onChoice={setChoice} />
    </>
  );
}
