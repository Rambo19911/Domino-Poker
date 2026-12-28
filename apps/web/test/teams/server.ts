import { TEAM_REFUSALS, type MyTeam, type TeamList, type TeamToJoin } from "@domino-poker/shared";
import { vi } from "vitest";

import { outside } from "./answers";

/**
 * The server behind Teams, played by a test. Of coins it does what the real one does: the same press moves them once, and is
 * answered as often as it comes.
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
export const server = {
  /** What the reading routes say; null: there is no connection. */
  mine: outside() as MyTeam | null,
  list: { teams: [], isAnyTeam: false, joinAnotherFrom: null } as TeamList | null,
  /** The teams behind the links, by their codes. */
  links: {} as Readonly<Record<string, TeamToJoin | null>>,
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

/** What a press does, once: it puts its `amount`, if it has one, into the bank. */
function press({ pressId, amount }: Came["body"]): object {
  const isNew = pressId === undefined || !server.presses.has(pressId);
  if (isNew && typeof amount === "number") {
    server.purse -= amount;
    server.bank += amount;
  }
  server.presses.add(pressId);
  return { isNew, balance: server.purse };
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
  const said = press(came.body);
  if (fate === "lost") return offline();
  return Response.json(typeof fate === "object" ? fate.says : said);
}

function toQuestion(address: string): Response {
  server.asked.push(address);
  const code = /^by-invite\/(\w+)$/u.exec(address)?.[1];
  const said = address === "mine" ? server.mine : address === "list" ? server.list : code !== undefined ? { team: server.links[code] ?? null } : server.others[address];
  return said === null || said === undefined ? offline() : Response.json(said);
}

/** Puts it where the page finds the game's server, as it is at the start. */
export function startServer(): void {
  Object.assign(server, { mine: outside(), list: { teams: [], isAnyTeam: false, joinAnotherFrom: null }, links: {}, others: {}, waits: [], slow: [], fates: [], asked: [], came: [], ...START, presses: new Set() });
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(address);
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
