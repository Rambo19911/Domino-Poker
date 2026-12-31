"use client";

import { useLazyLayer } from "../useLazyLayer";

/** The screen of Teams, with its words in every language, is code of its own: no page is heavier for it before somebody goes there. */
const load = () => import("./TeamsLayer").then(({ TeamsLayer }) => TeamsLayer);

export const useLazyTeamsLayer = (isWanted: boolean, onFailed: () => void) => useLazyLayer(load, isWanted, onFailed);
