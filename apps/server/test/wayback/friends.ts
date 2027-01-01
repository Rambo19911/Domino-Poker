import { randomUUID } from "node:crypto";

import type { FoundPlayer, FriendDeedDone, FriendLists, OpenedParcel, Parcel, Parcels } from "@domino-poker/shared";
import { expect } from "vitest";

import type { Rows } from "./database.js";
import type { Account, Server } from "./server.js";

/** What the stories about friends, invitations and the boxes with their coins have in common. */

export const DAY_MS = 86_400_000;

/** Who stands on each list of the account, by name. */
export async function listsOf(server: Server, who: Account): Promise<Record<"friends" | "asked" | "asking" | "blocked", readonly string[]>> {
  const { friends, asked, asking, blocked } = await server.ask<FriendLists>(who, "/friends");
  const names = (people: FriendLists["friends"]) => people.map(({ name }) => name);
  return { friends: names(friends), asked: names(asked), asking: names(asking), blocked: names(blocked) };
}

/** `who` finds `whom` by the name and does something about them. */
export async function deed(server: Server, who: Account, what: "ask" | "answer" | "remove" | "block" | "unblock", whom: Account): Promise<FriendDeedDone> {
  const { player } = await server.ask<FoundPlayer>(who, `/friends/find?name=${whom.name}`);
  const more = what === "answer" ? { accept: true } : {};
  return (await server.ask<{ answer: FriendDeedDone }>(who, `/friends/${what}`, { player: player!.u, ...more })).answer;
}

export async function makeFriends(server: Server, one: Account, other: Account): Promise<void> {
  expect(await deed(server, one, "ask", other)).toBe("asked");
  expect(await deed(server, other, "answer", one)).toBe("friends");
}

/** Five finished games on three days, one of them at a table of the server. */
export const playEnough = (rows: Rows, who: Account): Promise<void> =>
  haveFinished(rows, who, [
    { mode: "mp", difficulty: null, daysAgo: 0 },
    { mode: "sp", difficulty: "medium", daysAgo: 0 },
    { mode: "sp", difficulty: "medium", daysAgo: 1 },
    { mode: "sp", difficulty: "medium", daysAgo: 1 },
    { mode: "sp", difficulty: "medium", daysAgo: 2 }
  ]);

interface FinishedGame {
  /** `mp`: at a table of the server. */
  readonly mode: "mp" | "sp";
  readonly difficulty: "medium" | null;
  /** Less than 0: it is yet to come, and `daysGoBy` brings it. */
  readonly daysAgo: number;
}

/** Games an account has finished, as the live release writes them down. */
export async function haveFinished(rows: Rows, who: Account, games: readonly FinishedGame[]): Promise<void> {
  for (const { mode, difficulty, daysAgo } of games) {
    await rows(
      `INSERT INTO player_game_results (id, user_id, mode, difficulty, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at, duration_ms)
       SELECT ${mode === "mp" ? "'mp:' || $1 || ':' || id" : "'sp:' || $1"}, id, $2, $3, 1, 7, 7, 0, 0, $4, 600000 FROM users WHERE username = $5`,
      [randomUUID(), mode, difficulty, Date.now() - daysAgo * DAY_MS, who.name]
    );
  }
}

export const purse = async (server: Server, who: Account): Promise<number> => (await server.ask<{ balance: number }>(who, "/auth/me")).balance;
export const waiting = async (server: Server, who: Account): Promise<readonly Parcel[]> => (await server.ask<Parcels>(who, "/parcels")).parcels;
/** What waits for the account once the server has looked at who has played: it does that as it starts and in every minute. */
export async function boxes(server: Server, who: Account, count: number): Promise<readonly Parcel[]> {
  await expect.poll(async () => (await waiting(server, who)).length, { message: `how many boxes wait for ${who.name}`, timeout: 100_000, interval: 500 }).toBe(count);
  return waiting(server, who);
}
export const open = (server: Server, who: Account, box: Parcel | undefined): Promise<OpenedParcel> => server.ask<OpenedParcel>(who, "/parcels/open", { ref: box!.ref });
