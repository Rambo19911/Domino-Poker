"use client";

import { useState } from "react";

import { onlyOf, shownOf } from "@/lib/answer";
import { apiAnalyticsCoins, apiAnalyticsOverview, type CoinFlowDays } from "@/lib/api";
import { useAnswer } from "@/lib/useAnswer";

import { Unanswered } from "../Answered";
import { Metric } from "../Metric";
import { PageHead } from "../PageHead";
import { CoinsPanel } from "./CoinsPanel";

export default function CoinsPage() {
  const [days, setDays] = useState<CoinFlowDays>(7);
  const [overview] = useAnswer("", apiAnalyticsOverview);
  const [flows] = useAnswer(String(days), () => apiAnalyticsCoins(days));
  const held = overview.view;
  // Another window shows as loading, never as old numbers.
  const coins = onlyOf(flows, String(days));
  const shown = shownOf(coins);

  return (
    <>
      <PageHead title="Coins" />
      <Unanswered parts={{ "all coins": overview, "coins by reason": coins }} />
      <div className="metrics">
        <Metric label="All coins" value={held?.totalCoins ?? null} />
        <Metric label="In players’ purses" value={held === undefined ? null : held.totalCoins - held.bankCoins} href="/players" />
        <Metric label="In team banks" value={held?.bankCoins ?? null} href="/teams" />
      </div>
      <CoinsPanel days={days} rows={shown === null ? null : shown?.rows} onDays={setDays} />
    </>
  );
}
