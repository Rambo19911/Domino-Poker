"use client";

import { inviteCodeSchema } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import { useLayerAddress, type LayerAddress } from "../shell/useLayerAddress";
import { SITE_URL } from "../site";
import { TEAMS_HASH, TEAMS_MARKS } from "./brand";

/** Where Teams is in the page's address: `#teams`, or `#team=<code>` for who came by a leader's link. */

/** The address of the team with this code. */
export const teamLinkHash = (code: string): string => `#team=${code}`;

/** The link a leader gives on: whoever comes by it can ask to be let in. */
export const teamLink = (code: string): string => new URL(`/${teamLinkHash(code)}`, SITE_URL).href;

export interface TeamsAddress extends LayerAddress {
  /** The code of the leader's link; null without one. */
  readonly invite: string | null;
}

/**
 * The layer of Teams. A leader's code stays in the address until the layer is closed: whoever registers on the way, or loads
 * the page again, is at the same team then. Unlike the code of a room it gives nothing to who reads it but the right to ask.
 */
export function useTeamsAddress(): TeamsAddress {
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    const follow = (): void => setInvite(codeInAddress());
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, []);
  const address = useLayerAddress(invite === null ? TEAMS_HASH : teamLinkHash(invite), TEAMS_MARKS);
  const { leave } = address;
  const close = useCallback((): void => {
    leave();
    setInvite(null);
  }, [leave]);
  return { ...address, leave: close, invite };
}

/** Anybody can write an address: a code no team can have leaves it, and one in small letters is written as the others are. */
function codeInAddress(): string | null {
  const { hash, pathname, search } = window.location;
  const said = new URLSearchParams(hash.slice(1)).get("team");
  if (said === null) return null;
  const code = inviteCodeSchema.safeParse(said.toUpperCase()).data ?? null;
  const written = code === null ? "" : teamLinkHash(code);
  if (hash !== written) window.history.replaceState(window.history.state, "", pathname + search + written);
  return code;
}
