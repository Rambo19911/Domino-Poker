import type { league, OwnProfile, ProfileChoice, PublicProfile, TrophyId } from "@domino-poker/shared";
import { vi } from "vitest";

import { forgetProfile } from "../../lib/profile/profileCache";
import { ownPlayerCard } from "../../lib/profile/playerCard";
import { keyOf, PUBLIC_KEY } from "../publicKey";

export const FULL: PublicProfile = {
  username: "Marta",
  avatar: "avatar-02",
  loadout: { banner: "banner.highroller", frame: "frame.royal-velvet", plate: "plate.gold", title: "title.trump-hunter" },
  trophies: ["trophy.cup-champion", "trophy.vault-master", "trophy.classic-champion", "trophy.win-streak", "trophy.high-roller"],
  stats: { wins: 1128, winRate: 0.4136, games: 2727, classicWins: 27 }
};

export const EMPTY: PublicProfile = { username: "Jana", avatar: "avatar-03", loadout: {}, trophies: [], stats: { wins: 0, winRate: 0, games: 0, classicWins: 0 } };

/** Three weeks in a row on the way up. */
export const IN_LEAGUE: league.LeaguePlayerCard = {
  league: { level: 7, bestLevel: 9 },
  rating: { now: 1184, weeks: [{ week: "20261207", rating: 1120 }, { week: "20261214", rating: 1151 }, { week: "20261221", rating: 1184 }] }
};

/** The game server's side of one player's card. */
export interface ProfileServer {
  /** What the card says when nothing of it is hidden or chosen. */
  profile: PublicProfile;
  own: OwnProfile;
  /** What it tells an account of them and the league; `null`: that question has no answer. */
  league: league.LeaguePlayerCard | null;
  /** Every choice the server was told, in order. */
  readonly saves: ProfileChoice[];
  /** What the next requests are answered with instead. */
  read: "answers" | 404 | 500 | "unreachable" | "nonsense";
  save: "answers" | 400 | 500;
  /** Holds each save until it is let go, one by one. */
  hold: boolean;
  readonly letGo: () => void;
}

export function profileServer(profile: PublicProfile = FULL, own: Partial<OwnProfile> = {}): ProfileServer {
  // Another server: nothing is known of the last one's cards.
  forgetProfile();
  ownPlayerCard(keyOf("someone else"), "another-token");
  const held: (() => void)[] = [];
  const server: ProfileServer = {
    profile,
    own: { publicStats: true, showcase: null, earned: profile.trophies, ...own },
    league: { league: null, rating: null },
    saves: [],
    read: "answers",
    save: "answers",
    hold: false,
    letGo: () => held.shift()?.()
  };
  const seen = (): PublicProfile => {
    const { stats, ...rest } = server.profile;
    const { publicStats, showcase, earned } = server.own;
    return { ...rest, trophies: (showcase ?? earned) as TrophyId[], ...(publicStats ? { stats } : {}) };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url, "http://localhost").pathname;
      const signedIn = new Headers(init.headers).get("authorization") === "Bearer token-1";
      if (init.method === "PUT") {
        server.saves.push(JSON.parse(String(init.body)) as ProfileChoice);
        const choice = server.saves.at(-1)!;
        if (server.hold) await new Promise<void>((resolve) => held.push(resolve));
        if (server.save !== "answers") return Response.json({ error: "not_earned" }, { status: server.save });
        server.own = { ...server.own, ...choice };
        return Response.json(server.own);
      }
      if (server.read === "unreachable") throw new TypeError("offline");
      if (server.read === "nonsense") return Response.json({ username: 7 });
      if (server.read !== "answers") return Response.json({ error: "x" }, { status: server.read });
      if (path === "/profile/me") return signedIn ? Response.json(server.own) : Response.json({ error: "unauthorized" }, { status: 401 });
      // Any account may ask, and nobody else.
      if (path === `/league/player/${PUBLIC_KEY}` && server.league !== null) return new Headers(init.headers).has("authorization") ? Response.json(server.league) : Response.json({ error: "unauthorized" }, { status: 401 });
      if (path === `/profile/${PUBLIC_KEY}`) return Response.json(seen());
      return Response.json({ error: "not_found" }, { status: 404 });
    })
  );
  return server;
}
