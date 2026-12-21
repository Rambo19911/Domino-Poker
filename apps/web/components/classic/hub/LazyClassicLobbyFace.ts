"use client";

import dynamic from "next/dynamic";

/**
 * The one door from the lobby into Classic Domino: its texts in every language,
 * its coin, branch, rules, leaderboard and statistics are a chunk of their own,
 * asked for only by a lobby that draws Classic (never without its switch). The
 * server draws it too, so the page that arrives already names the chunk.
 */
export const LazyClassicLobbyFace = dynamic(() => import("./ClassicLobbyFace").then((module) => module.ClassicLobbyFace));
