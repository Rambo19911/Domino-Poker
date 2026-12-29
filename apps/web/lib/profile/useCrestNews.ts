"use client";

import type { social } from "@domino-poker/shared";
import { useContext } from "react";

import { useSocial, useSocialNews } from "../social/useSocial";
import { OwnedContext } from "../store/OwnedContext";

/** The lines of the team's chat that tell of another crest or setting; of one that a later release writes nothing is known. */
const ON_THE_CREST: ReadonlySet<string> = new Set(["level", "renamed", "unknown"]);

function isCrestNews(message: social.ServerMessage): boolean {
  if (message.type === "SOCIAL_TEAM_LINE") return ON_THE_CREST.has(message.line.kind);
  return message.type === "SOCIAL_TEAM_CHANGED" && (message.what === "self" || message.what === "unknown");
}

/**
 * Where the page itself shows the player's own crest, in the lobby and at a table against bots: it asks anew what they
 * wear once something has changed it. In a room the server tells the look of all four, theirs too.
 */
export function useCrestNews(): void {
  const { load } = useContext(OwnedContext);
  // At the line's first word the page has just asked by itself. A line that is back has missed what was told meanwhile.
  const wasOpen = useSocial((now) => now !== null);
  useSocialNews((message) => {
    if (isCrestNews(message) || (message.type === "SOCIAL_STATE" && wasOpen)) void load();
  });
}
