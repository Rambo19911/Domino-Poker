"use client";

import { myTeamSchema, type MyTeam } from "@domino-poker/shared";
import { useSyncExternalStore } from "react";

import { LatestAnswer } from "../friends/latestAnswer";

/** What the server says the account is to a team. One for the page: the crest in the lobby and the screen of Teams never show two different answers. */
export const mine = new LatestAnswer<MyTeam>("/teams/mine", myTeamSchema);

const reader = (): string | null => mine.get()?.token ?? null;
const nobody = (): null => null;
/** The token of whoever the team on the screen was told to, for what its parts ask besides. */
export const useReader = (): string | null => useSyncExternalStore(mine.subscribe, reader, nobody);
