"use client";

import { teamTableSchema, type TeamTable } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";

/** What came when the table of the teams was asked for. `none`: Teams is switched off, or the server is from before the table. */
export type TableAnswer = { readonly status: "failed" | "none" } | { readonly status: "ready"; readonly table: TeamTable };

/** The server before the table let only accounts ask, or told of neither rating nor rank. */
const NO_SUCH_TABLE: readonly number[] = [401, 404];

async function fetchTeamTable(token: string | undefined): Promise<TableAnswer> {
  const answer = await requestJson<unknown>("/teams/table", inTime(jsonInit("GET", undefined, token)));
  if (!answer.ok) return { status: NO_SUCH_TABLE.includes(answer.status) || answer.error === "switched_off" ? "none" : "failed" };
  const table = teamTableSchema.safeParse(answer.data).data;
  return table === undefined ? { status: "none" } : { status: "ready", table };
}

const LOADING = { status: "loading" } as const;

export interface TeamTableView {
  readonly said: TableAnswer | typeof LOADING;
  readonly retry: () => void;
}

/** The table of the teams, asked for as soon as the window with its tab is open: whether there is a tab at all is known by the answer. */
export function useTeamTable(getToken: () => string | undefined): TeamTableView {
  const [said, setSaid] = useState<TeamTableView["said"]>(LOADING);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isOver = false;
    void fetchTeamTable(getToken()).then((answer) => {
      if (!isOver) setSaid(answer);
    });
    return () => {
      isOver = true;
    };
  }, [getToken, tries]);
  return {
    said,
    retry: () => {
      setSaid(LOADING);
      setTries(tries + 1);
    }
  };
}
