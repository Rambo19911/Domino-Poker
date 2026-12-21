"use client";

import dynamic from "next/dynamic";

/**
 * The one door to the first game's hints: their component, their texts in
 * every language and their styles are a chunk of their own, asked for only by
 * a table whose tutorial runs (`useTutorial`): a player's first match.
 */
export const LazyClassicTutorial = dynamic(() => import("./ClassicTutorial").then((module) => module.ClassicTutorial), { ssr: false });
