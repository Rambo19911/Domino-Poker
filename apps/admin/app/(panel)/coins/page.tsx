"use client";

import { useEffect, useState } from "react";

import { apiAnalyticsCoins, apiAnalyticsOverview, type AnalyticsOverview, type CoinFlow, type CoinFlowDays } from "@/lib/api";

import { Metric } from "../Metric";
import { PageHead } from "../PageHead";
import { CoinsPanel } from "./CoinsPanel";

export default function CoinsPage() {
  const [held, setHeld] = useState<AnalyticsOverview | null>(null);
  const [days, setDays] = useState<CoinFlowDays>(7);
  /** The last answer and the window it is of: another window shows as loading, never as old numbers. */
  const [coins, setCoins] = useState<{ days: CoinFlowDays; rows: readonly CoinFlow[] | null } | null>(null);

  useEffect(() => void apiAnalyticsOverview().then(setHeld), []);

  useEffect(() => {
    let isCurrent = true;
    void apiAnalyticsCoins(days).then((rows) => {
      if (isCurrent) setCoins({ days, rows });
    });
    return () => {
      isCurrent = false;
    };
  }, [days]);

  return (
    <>
      <PageHead title="Coins" />
      <div className="metrics">
        <Metric label="All coins" value={held?.totalCoins ?? null} />
        <Metric label="In players’ purses" value={held === null ? null : held.totalCoins - held.bankCoins} href="/players" />
        <Metric label="In team banks" value={held?.bankCoins ?? null} href="/teams" />
      </div>
      <CoinsPanel days={days} rows={coins?.days === days ? coins.rows : undefined} onDays={setDays} />
    </>
  );
}
