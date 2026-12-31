import { randomUUID } from "node:crypto";

import { crystalIncome, TEAM_CONFIG, TEAM_PRICE, type KeptChat, type MyTeam, type SwitchKey, type TeamHistory } from "@domino-poker/shared";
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

/**
 * What is done in teams while the live release is back. Another story may have switched them or their crystal off until the new
 * one comes again (`leavesOff`): for this alone all is on that the release knows a switch for.
 */
export async function withAllOn(server: Server, rows: Rows, deeds: () => Promise<unknown>): Promise<void> {
  const { off } = await server.send<{ off: readonly SwitchKey[] }>({}, "/switches");
  const admin = await adminOf(server, rows);
  for (const key of off) await admin.turn(key, true);
  await deeds();
  for (const key of off) await admin.turn(key, false);
}

/** Which teams have not let the account in, as it reads it once. */
export async function refusalsOf(server: Server, who: Account): Promise<readonly string[]> {
  const team = await mine(server, who);
  return team.role === "none" ? team.refusedBy.map(({ name }) => name) : [];
}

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
  await expectCrystalsToAddUp(rows);
}

/** What went into a crystal, what it has paid into its bank, and what it has given back. */
async function expectCrystalsToAddUp(rows: Rows): Promise<void> {
  const crystals = await rows(`
    SELECT t.name, t.invested, COALESCE((SELECT SUM(amount) FROM crystal_investments WHERE team_id = t.id), 0) AS given FROM teams t
     WHERE t.invested <> COALESCE((SELECT SUM(amount) FROM crystal_investments WHERE team_id = t.id), 0)`);
  expect(crystals, "crystals that do not hold what was given to them").toEqual([]);
  // The ref of a purse's row begins with the team. An account that is gone has left the crystal's side alone.
  const givers = await rows(`
    SELECT * FROM (SELECT team_id, user_id, COUNT(*) AS times, SUM(amount) AS given FROM crystal_investments WHERE user_id IS NOT NULL GROUP BY team_id, user_id) c
      FULL JOIN (SELECT split_part(ref, ':', 1) AS team_id, user_id, COUNT(*) AS times, -SUM(delta) AS paid FROM coin_ledger WHERE reason = 'crystal_invest' GROUP BY 1, 2) p
        USING (team_id, user_id, times)
     WHERE given IS DISTINCT FROM paid`);
  expect(givers, "coins that are in the books of a purse or of a crystal alone").toEqual([]);

  const days = await rows(`
    SELECT d.team_id, d.day, d.income, l.times, l.coins FROM (SELECT * FROM team_days WHERE income > 0) d
      FULL JOIN (SELECT team_id, ref, COUNT(*) AS times, SUM(delta) AS coins FROM team_ledger WHERE reason = 'income' GROUP BY team_id, ref) l
        ON l.team_id = d.team_id AND l.ref = d.day
     WHERE d.income IS DISTINCT FROM l.coins OR l.times <> 1`);
  expect(days, "days that are not in the books of the bank once, with what they brought").toEqual([]);
  for (const { level, active, income } of await rows<{ level: number; active: number; income: number }>("SELECT DISTINCT level, active, income::integer FROM team_days WHERE income IS NOT NULL")) {
    expect(income, `a day at level ${level} on which ${active} played`).toBe(crystalIncome(level, active));
  }

  const opened = await rows(`
    SELECT p.ref, p.coins, l.delta FROM (SELECT * FROM parcels WHERE opened_at IS NOT NULL AND coins > 0) p
      FULL JOIN (SELECT * FROM coin_ledger WHERE reason IN ('crystal_back', 'invite_bonus', 'league_reward')) l ON l.user_id = p.user_id AND l.ref = p.ref AND l.reason = p.reason
     WHERE p.coins IS DISTINCT FROM l.delta`);
  expect(opened, "boxes that were opened and not paid, or paid and not opened").toEqual([]);
  // Of who is in the team it is known to the coin how much of theirs has come back. Whoever is out of it has had no more than that.
  const back = await rows(`
    SELECT m.user_id, m.back_until, COALESCE(b.coins, 0) AS back FROM team_members m
      LEFT JOIN LATERAL (SELECT SUM(coins) AS coins FROM parcels WHERE user_id = m.user_id AND reason = 'crystal_back' AND split_part(ref, ':', 1) = m.team_id AND created_at >= m.joined_at) b ON TRUE
     WHERE m.back_until <> COALESCE(b.coins, 0) * 10
        OR m.back_until > COALESCE((SELECT SUM(amount) FROM crystal_investments WHERE team_id = m.team_id AND user_id = m.user_id AND created_at >= m.joined_at), 0)`);
  expect(back, "members whose boxes are not a tenth of what they gave").toEqual([]);
  const tooMuch = await rows(`
    SELECT * FROM (SELECT user_id, split_part(ref, ':', 1) AS team_id, SUM(coins) AS back FROM parcels WHERE reason = 'crystal_back' GROUP BY 1, 2) b
     WHERE back * 10 > COALESCE((SELECT SUM(amount) FROM crystal_investments WHERE user_id = b.user_id AND team_id = b.team_id), 0)`);
  expect(tooMuch, "boxes with more than a tenth of what was given").toEqual([]);
}

type Moments = readonly (readonly [table: string, whose: string, moments: readonly string[]])[];
/** Every moment that is written down of a team, and of a person: in which table, which column says whose it is, and in which columns it stands. */
const OF_TEAMS: Moments = [
  ["teams", "id", ["created_at", "disbands_at", "payouts_from", "closed_at", "leader_mail_for"]],
  ["team_members", "team_id", ["joined_at"]],
  ["team_applications", "team_id", ["created_at", "refused_at"]],
  ["team_requests", "team_id", ["created_at", "decided_at"]],
  ["team_ledger", "team_id", ["created_at"]],
  ["team_messages", "team_id", ["created_at"]],
  ["crystal_investments", "team_id", ["created_at"]]
];
const OF_PEOPLE: Moments = [
  ["users", "id", ["created_at", "last_seen_at"]],
  ["team_departures", "user_id", ["left_at"]],
  ["crystal_keepers", "user_id", ["created_at"]],
  ["parcels", "user_id", ["created_at", "opened_at"]],
  ["player_game_results", "user_id", ["completed_at"]]
];

/** Every day that is written down of a team. The books of its bank name the day they were paid for by the crystal. */
const DAYS_OF_TEAMS: readonly (readonly [table: string, whose: string, day: string, which?: string])[] = [
  ["teams", "id", "closed_through"],
  ["team_days", "team_id", "day"],
  ["team_members", "team_id", "shown_day"],
  ["team_ledger", "team_id", "ref", "AND reason = 'income'"]
];

/** So many days go by for these teams and these people: all that was, was so much earlier. In one step, for the server goes on meanwhile. */
export async function daysGoBy(rows: Rows, days: number, teams: readonly Team[], people: readonly Account[]): Promise<void> {
  await rows("BEGIN");
  try {
    await putBack(rows, days, teams, people);
    await rows("COMMIT");
  } catch (error) {
    await rows("ROLLBACK");
    throw error;
  }
}

/** The teams first, as the server does: whatever it is doing with one of them is done before, or waits. */
async function putBack(rows: Rows, days: number, teams: readonly Team[], people: readonly Account[]): Promise<void> {
  const [teamIds, userIds] = [teams.map(({ id }) => id), await Promise.all(people.map((who) => idOf(rows, who)))];
  for (const [tables, ids] of [[OF_TEAMS, teamIds], [OF_PEOPLE, userIds]] as const) {
    for (const [table, whose, moments] of tables) {
      await rows(`UPDATE ${table} SET ${moments.map((moment) => `${moment} = ${moment} - $2`).join(", ")} WHERE ${whose} = ANY ($1)`, [ids, days * DAY_MS]);
    }
  }
  for (const [table, whose, day, which = ""] of DAYS_OF_TEAMS) {
    // By way of what is no day: the day before is often still there.
    await rows(`UPDATE ${table} SET ${day} = 'to ' || to_char(to_date(${day}, 'YYYYMMDD') - $2::integer, 'YYYYMMDD') WHERE ${whose} = ANY ($1) ${which}`, [teamIds, days]);
    await rows(`UPDATE ${table} SET ${day} = substr(${day}, 4) WHERE ${whose} = ANY ($1) ${which}`, [teamIds]);
  }
}

/** So many days go by, and on each of them, today first, every one of `players` finishes a game. */
export async function daysOfPlay(rows: Rows, days: number, team: Team, people: readonly Account[], players: readonly Account[]): Promise<void> {
  for (const who of players) await haveFinished(rows, who, Array.from({ length: days }, (_, n) => ({ mode: "sp", difficulty: "medium", daysAgo: -n })));
  await daysGoBy(rows, days, [team], people);
}

/** A game against bots from its start to its end, ten minutes later. Answers what is in the purse then. */
export async function playGame(server: Server, rows: Rows, who: Account): Promise<number> {
  const { gameToken } = await server.ask<{ gameToken: string }>(who, "/sp/start", { difficulty: "medium", rounds: 7 });
  await rows("UPDATE sp_reward_tokens SET issued_at = issued_at - 600000 WHERE token = $1", [gameToken]);
  const { recorded, balance } = await server.ask<{ recorded: boolean; balance: number }>(who, "/sp/complete", { gameToken, placement: 1, bidMet: 7, bidExceeded: 0, bidMissed: 0 });
  expect(recorded, `the game of ${who.name}`).toBe(true);
  return balance;
}
