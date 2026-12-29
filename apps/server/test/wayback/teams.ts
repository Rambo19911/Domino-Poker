import { randomUUID } from "node:crypto";

import { TEAM_CONFIG, TEAM_PRICE, type KeptChat, type MyTeam, type TeamHistory } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf, idOf } from "./admin.js";
import type { Rows } from "./database.js";
import { DAY_MS, haveFinished } from "./friends.js";
import type { Account, Server } from "./server.js";

/** What the stories about teams have in common. */

export interface Team {
  readonly id: string;
  readonly name: string;
}
/** A name, and the letters beside it. No two stories have the same. */
export type Signs = readonly [name: string, tag: string];

/** A press of a button in a team. The answer to one that is sent again says `isNew: false`. */
export const press = <Answer = { readonly isNew: boolean }>(server: Server, who: Account, team: Team, what: string, more: object = {}): Promise<Answer> =>
  server.ask<Answer>(who, `/teams/${what}`, { teamId: team.id, ...more });
/** What a page makes for one press. */
export const newPress = (): { readonly pressId: string } => ({ pressId: randomUUID() });

export const mine = (server: Server, who: Account): Promise<MyTeam> => server.ask<MyTeam>(who, "/teams/mine");

async function asLeader(server: Server, who: Account): Promise<Extract<MyTeam, { role: "leader" }>> {
  const team = await mine(server, who);
  if (team.role !== "leader") throw new Error(`${who.name} leads no team: ${team.role}`);
  return team;
}

/** How a leader names a member or an applicant. */
export async function keyOf(server: Server, leader: Account, { name }: Account): Promise<string> {
  const { members, applicants } = await asLeader(server, leader);
  return [...members.map(({ player }) => player), ...applicants].find((player) => player.name === name)!.u;
}

/** The account may put coins into a bank, and has so many more to do it with. */
export async function prepare(server: Server, rows: Rows, who: Account, coins: number): Promise<void> {
  await rows("UPDATE users SET created_at = created_at - $2 WHERE username = $1", [who.name, TEAM_CONFIG.trustDays * DAY_MS]);
  await haveFinished(rows, who, Array.from({ length: TEAM_CONFIG.trustGames }, () => ({ mode: "mp", difficulty: null, daysAgo: 60 })));
  await (await adminOf(server, rows)).pay(who, coins);
}

/** A team that `leader` founds, paid for by the admin, with these members, who come in this order. */
export async function foundTeam(server: Server, rows: Rows, [name, tag]: Signs, leader: Account, mates: readonly Account[] = []): Promise<Team> {
  await (await adminOf(server, rows)).pay(leader, TEAM_PRICE);
  const { teamId } = await server.ask<{ teamId: string }>(leader, "/teams/create", { ...newPress(), name, tag, crest: "3-7-12-4-11-2-v1" });
  const team = { id: teamId, name };
  for (const mate of mates) {
    await press(server, mate, team, "apply");
    await letIn(server, leader, team, mate);
  }
  return team;
}

export const letIn = async (server: Server, leader: Account, team: Team, applicant: Account): Promise<unknown> =>
  press(server, leader, team, "applications/answer", { player: await keyOf(server, leader, applicant), accept: true });

/** A member asks for coins of the bank. Answers the id of the request. */
export const requestCoins = async (server: Server, who: Account, team: Team, amount: number, reason = "for a frame"): Promise<string> =>
  (await press<{ requestId: string }>(server, who, team, "request", { ...newPress(), amount, reason })).requestId;

/** Who leads a team, by the database alone: whoever opens the page of a team has it looked at. */
export const leaderOf = async (rows: Rows, { id }: Team): Promise<string | undefined> =>
  (await rows<{ username: string }>("SELECT u.username FROM teams t JOIN users u ON u.id = t.leader_id WHERE t.id = $1", [id]))[0]?.username;

/** What a member sees of the team, but for who is here just now. */
export async function seenBy(server: Server, who: Account): Promise<object> {
  const team = await mine(server, who);
  if (team.role === "none") return { ended: team.ended && { ...team.ended, at: undefined }, applied: team.applied.map(({ name }) => name), refusedBy: team.refusedBy.map(({ name }) => name) };
  const { name, tag, crest, level, bank, members, requests, closes } = team;
  return {
    ...{ name, tag, crest, level, bank },
    leader: members.filter(({ isLeader }) => isLeader).map(({ player }) => player.name),
    members: members.map(({ player }) => player.name),
    requests: requests.map(({ player, amount, reason }) => [player.name, amount, reason]),
    closes: closes && { by: closes.by?.name ?? null },
    ...(team.role === "leader" ? { applicants: team.applicants.map((applicant) => applicant.name) } : {})
  };
}

/** The books of the bank, the first row first: why, how many coins, what was in it then, whose they were and who moved them. */
export async function booksOf(server: Server, who: Account): Promise<readonly (readonly unknown[])[]> {
  const { rows, next } = await server.ask<TeamHistory>(who, "/teams/history");
  expect(next, "a second page of the books").toBeNull();
  return rows.map(({ reason, delta, balance, member, by }) => [reason, delta, balance, member?.name ?? null, by?.name ?? null]).reverse();
}

export const chatOf = (server: Server, who: Account): Promise<KeptChat> => server.ask<KeptChat>(who, "/teams/chat");

/** Every purse and every bank holds what its books say, and what left the one came into the other. All of them, whoever's story they are in. */
export async function expectCoinsToAddUp(rows: Rows): Promise<void> {
  const purses = await rows(`
    SELECT u.username, b.balance, COALESCE((SELECT SUM(delta) FROM coin_ledger WHERE user_id = b.user_id), 0) AS books
      FROM coin_balances b JOIN users u ON u.id = b.user_id
     WHERE b.balance <> COALESCE((SELECT SUM(delta) FROM coin_ledger WHERE user_id = b.user_id), 0)`);
  expect(purses, "purses that do not hold what their books say").toEqual([]);
  const banks = await rows(`
    SELECT t.name, t.bank, COALESCE((SELECT SUM(delta) FROM team_ledger WHERE team_id = t.id), 0) AS books FROM teams t
     WHERE t.bank <> COALESCE((SELECT SUM(delta) FROM team_ledger WHERE team_id = t.id), 0)`);
  expect(banks, "banks that do not hold what their books say").toEqual([]);
  const steps = await rows(`
    SELECT * FROM (SELECT team_id, reason, delta, balance, SUM(delta) OVER (PARTITION BY team_id ORDER BY created_at) AS books FROM team_ledger) l WHERE balance <> books`);
  expect(steps, "rows of a bank that do not follow from those before").toEqual([]);
  // Of an account that is gone only the bank's side is left, and names nobody.
  const halves = await rows(`
    SELECT b.reason AS out_of_bank, b.delta, p.reason AS in_purse, p.delta AS coins
      FROM (SELECT * FROM team_ledger WHERE member_id IS NOT NULL) b
      FULL JOIN (SELECT * FROM coin_ledger WHERE reason IN ('team_deposit', 'team_grant', 'team_share')) p
        ON p.user_id = b.member_id AND p.ref = b.ref AND p.reason = 'team_' || b.reason
     WHERE b.delta IS DISTINCT FROM -p.delta`);
  expect(halves, "coins that are in the books of a purse or of a bank alone").toEqual([]);
}

type Moments = readonly (readonly [table: string, whose: string, moments: readonly string[]])[];
/** Every moment that is written down of a team, and of a person: in which table, which column says whose it is, and in which columns it stands. */
const OF_TEAMS: Moments = [
  ["teams", "id", ["created_at", "disbands_at", "payouts_from"]],
  ["team_members", "team_id", ["joined_at"]],
  ["team_applications", "team_id", ["created_at", "refused_at"]],
  ["team_requests", "team_id", ["created_at", "decided_at"]],
  ["team_ledger", "team_id", ["created_at"]],
  ["team_messages", "team_id", ["created_at"]]
];
const OF_PEOPLE: Moments = [
  ["users", "id", ["created_at", "last_seen_at"]],
  ["team_departures", "user_id", ["left_at"]],
  ["player_game_results", "user_id", ["completed_at"]]
];

/** So many days go by for these teams and these people: all that was, was so much earlier. */
export async function daysGoBy(rows: Rows, days: number, teams: readonly Team[], people: readonly Account[]): Promise<void> {
  const [teamIds, userIds] = [teams.map(({ id }) => id), await Promise.all(people.map((who) => idOf(rows, who)))];
  for (const [tables, ids] of [[OF_TEAMS, teamIds], [OF_PEOPLE, userIds]] as const) {
    for (const [table, whose, moments] of tables) {
      await rows(`UPDATE ${table} SET ${moments.map((moment) => `${moment} = ${moment} - $2`).join(", ")} WHERE ${whose} = ANY ($1)`, [ids, days * DAY_MS]);
    }
  }
  for (const [table, whose, day] of [["teams", "id", "closed_through"], ["team_days", "team_id", "day"]] as const) {
    await rows(`UPDATE ${table} SET ${day} = to_char(to_date(${day}, 'YYYYMMDD') - $2::integer, 'YYYYMMDD') WHERE ${whose} = ANY ($1)`, [teamIds, days]);
  }
}

/** A game against bots from its start to its end, ten minutes later. Answers what is in the purse then. */
export async function playGame(server: Server, rows: Rows, who: Account): Promise<number> {
  const { gameToken } = await server.ask<{ gameToken: string }>(who, "/sp/start", { difficulty: "medium", rounds: 7 });
  await rows("UPDATE sp_reward_tokens SET issued_at = issued_at - 600000 WHERE token = $1", [gameToken]);
  const { recorded, balance } = await server.ask<{ recorded: boolean; balance: number }>(who, "/sp/complete", { gameToken, placement: 1, bidMet: 7, bidExceeded: 0, bidMissed: 0 });
  expect(recorded, `the game of ${who.name}`).toBe(true);
  return balance;
}
