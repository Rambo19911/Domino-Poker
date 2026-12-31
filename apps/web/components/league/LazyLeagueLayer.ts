"use client";

import { useLazyLayer } from "../useLazyLayer";

/** The league's window, with its words in every language, is code of its own, as the screen of Teams is. */
const load = () => import("./LeagueLayer").then(({ LeagueLayer }) => LeagueLayer);

export const useLazyLeagueLayer = (isWanted: boolean, onFailed: () => void) => useLazyLayer(load, isWanted, onFailed);
