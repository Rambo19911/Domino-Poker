import { TEAM_PRICE, TEAM_REFUSALS, type KeptChat, type MyTeam, type Parcel, type social, type TeamList, type TeamToJoin } from "@domino-poker/shared";
import { vi } from "vitest";

import { outside, person } from "./answers";

/**
 * The server behind Teams, played by a test. Of coins and of words it does what the real one does: the same press moves them
 * once, or is one line, and is answered as often as it comes.
 */

/** What becomes of a press on its way. "lost": it is done, and nobody hears of it. "away": it never came. A number: this status instead. */
export type Fate = "lost" | "away" | number | (typeof TEAM_REFUSALS)[number] | { readonly refused: object } | { readonly says: unknown };

export interface Came {
  readonly path: string;
  /** Whose token came with it; null: none. */
  readonly token: string | null;
  readonly body: Readonly<Record<string, unknown>>;
}

const START = { purse: 1_000, bank: 0 };
const NOTHING_SAID: Omit<KeptChat, "teamId"> = { lines: [], requests: [], readSeq: 0 };
export const server = {
  /** What the reading routes say; null: there is no connection. */
  mine: outside() as MyTeam | null,
  list: { teams: [], isAnyTeam: false, joinAnotherFrom: null } as TeamList | null,
  /** The teams behind the links, by their codes. */
  links: {} as Readonly<Record<string, TeamToJoin | null>>,
  /** What is kept of the chat; what is said comes to its end. null: there is no connection. */
  chat: NOTHING_SAID as Omit<KeptChat, "teamId"> | null,
  /** What waits for the player as wrapped boxes; null: there is no connection. */
  parcels: [] as readonly Parcel[] | null,
  /** For any other address. */
  others: {} as Readonly<Record<string, unknown>>,
  /** For how long the next questions wait, one after another. What they are told is what was so when they came. */
  waits: [] as number[],
  /** For how long the answers to the next presses are on their way back, one after another. */
  slow: [] as number[],
  /** What becomes of the next presses, one after another; after them all are done and answered. */
  fates: [] as Fate[],
  /** Every question with its address, and every press, in order. */
  asked: [] as string[],
  came: [] as Came[],
  ...START,
  presses: new Set<unknown>()
};

const sumOf = (items: readonly { readonly amount: number }[]): number => items.reduce((sum, { amount }) => sum + amount, 0);

/** What a press does to the bank and to the purse of who pressed, once: a gift to each goes to all the page knows of, and who gives is one of them. */
function movedBy(path: string, body: Came["body"]): { readonly bank: number; readonly purse: number } {
  const { amount = 0, player, items = [] } = body as { readonly amount?: number; readonly player?: string | null; readonly items?: readonly { readonly amount: number }[] };
  if (path === "create") return { bank: 0, purse: -TEAM_PRICE };
  if (path === "deposit") return { bank: amount, purse: -amount };
  if (path === "invest") return { bank: 0, purse: -amount };
  if (path === "grant") return { bank: -sumOf(items), purse: 0 };
  if (path !== "give") return { bank: 0, purse: 0 };
  const members = server.mine === null || server.mine.role === "none" ? 0 : server.mine.members.length;
  return player === null ? { bank: -amount * members, purse: amount } : { bank: -amount, purse: 0 };
}

/** The line of a press, by the id of that. */
const said = new Map<unknown, social.TeamLine>();

/** Whoever has the token says it. */
function say({ token, body }: Came): object {
  const before = said.get(body.pressId);
  if (before !== undefined) return { line: before, isNew: false };
  const lines = server.chat?.lines ?? [];
  const line: social.TeamLine = { seq: (lines.at(-1)?.seq ?? 0) + 1, at: Date.now(), kind: "text", author: person(token!.split(" ")[2]!), text: String(body.text) };
  server.chat = { ...(server.chat ?? NOTHING_SAID), lines: [...lines, line] };
  said.set(body.pressId, line);
  return { line, isNew: true };
}

/** The words of a line, by its number, in the language that is asked for. */
function translated({ seq, targetLanguage }: Came["body"]): object {
  const line = server.chat?.lines.find((one) => one.seq === seq);
  const text = line === undefined ? "" : "text" in line ? line.text : "reason" in line ? line.reason : "";
  return { translatedText: `${text} (${String(targetLanguage)})`, targetLanguage, detectedSourceLanguage: null };
}

/** A press is known again by its id, and an approval by the requests it is of. */
function press(came: Came): object {
  const { path, body } = came;
  if (path === "chat") return say(came);
  if (path === "chat/read") return { readSeq: body.seq };
  if (path === "chat/translate") return translated(body);
  const name = path === "grant" ? JSON.stringify(body.items) : body.pressId;
  const isNew = name === undefined || !server.presses.has(name);
  if (isNew) {
    const { bank, purse } = movedBy(path, body);
    server.purse += purse;
    server.bank += bank;
  }
  server.presses.add(name);
  return { isNew, balance: server.purse, amount: body.amount, requestId: "request-new", teamId: "team-new", share: 0, closed: false };
}

const offline = (): never => {
  throw new TypeError("no network");
};

function toPress(came: Came): Response {
  server.came.push(came);
  const fate = server.fates.shift();
  if (fate === "away") return offline();
  if (typeof fate === "number") return Response.json({ error: "whatever" }, { status: fate });
  if (typeof fate === "string" && fate !== "lost") return Response.json({ error: fate }, { status: fate === "switched_off" ? 503 : 409 });
  if (typeof fate === "object" && "refused" in fate) return Response.json(fate.refused, { status: 409 });
  const answer = press(came);
  if (fate === "lost") return offline();
  return Response.json(typeof fate === "object" ? fate.says : answer);
}

const chatNow = (): KeptChat | null => (server.chat === null || server.mine === null || server.mine.role === "none" ? null : { teamId: server.mine.teamId, ...server.chat });

function toQuestion(address: string): Response {
  server.asked.push(address);
  const code = /^by-invite\/(\w+)$/u.exec(address)?.[1];
  if (code !== undefined) return Response.json({ team: server.links[code] ?? null });
  const own: Readonly<Record<string, unknown>> = { mine: server.mine, list: server.list, chat: chatNow() };
  const answer = own[address] ?? server.others[address] ?? null;
  return answer === null ? offline() : Response.json(answer);
}

/** Puts it where the page finds the game's server, as it is at the start. */
export function startServer(): void {
  Object.assign(server, { mine: outside(), list: { teams: [], isAnyTeam: false, joinAnotherFrom: null }, links: {}, chat: NOTHING_SAID, parcels: [], others: {}, waits: [], slow: [], fates: [], asked: [], came: [], ...START, presses: new Set() });
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(address);
    if (pathname === "/parcels") {
      server.asked.push("parcels");
      return server.parcels === null ? offline() : Response.json({ parcels: server.parcels });
    }
    if (!pathname.startsWith("/teams/")) return new Promise(() => undefined);
    const path = pathname.slice("/teams/".length);
    const token = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? null;
    const isPress = init.method === "POST";
    const wait = (isPress ? server.slow : server.waits).shift();
    const answer = isPress ? toPress({ path, token, body: JSON.parse(String(init.body)) }) : toQuestion(`${path}${search}`);
    if (wait !== undefined) await new Promise((arrive) => setTimeout(arrive, wait));
    return answer;
  });
}
