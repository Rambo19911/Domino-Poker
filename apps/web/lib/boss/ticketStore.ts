import { BOSS_TICKET_STARTS, finishBossTicketSchema, type BossGamePlacement, type BossTicketFinishedAnswer, type BossTicketsAnswer, type BossTicketTier } from "@domino-poker/shared";
import type { z } from "zod";

import type { AuthResult } from "../auth/authApi";
import { ONCE_MORE_MS, RETRY_DELAYS_MS, retryUnanswered, unanswered } from "../auth/retryUnanswered";
import { newUuid } from "../newUuid";
import { fetchOwnProfile } from "../profile/profileApi";
import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "../safeStorage";
import { readErrorBalance } from "../slots/slotsApi";
import { apiBossTickets, apiBuyBossTicket, apiFinishBossTicket, apiStartBossTicket } from "./ticketApi";

/**
 * The boss tickets of one account, and the only way to buy, start and finish one. The server
 * decides; this keeps its last answer, and sees to it that a lost network costs the player
 * nothing: a purchase asked for again is the same purchase, a start is never sent again by
 * itself, and a result stays in the browser until the server has it.
 */
export interface TicketStore {
  readonly get: () => TicketStoreState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly load: () => Promise<void>;
  /** Whether the ticket is the player's now. */
  readonly buy: (tier: BossTicketTier) => Promise<boolean>;
  /** `prepare` brings what the game needs before a start is used up; `begin` shows the game, and says whether it could. */
  readonly start: (prepare: () => Promise<unknown>, begin: (ticket: StartedTicket) => boolean) => Promise<void>;
  /** Keeps the result for the ticket's owner, and sends it if this is their store; if not, theirs does. */
  readonly finish: (ticket: Pick<StartedTicket, "id" | "owner">, placement: BossGamePlacement) => void;
  /** Sends a result that waits, now: the connection may be back. */
  readonly wake: () => void;
  /** Sends the result an earlier page left behind. The function it answers with stops the sending. */
  readonly run: () => () => void;
}

export type OpenTicket = NonNullable<BossTicketsAnswer["open"]>;

export type TicketList =
  | { readonly kind: "unknown" }
  /** The server did not answer, and nothing was known before. */
  | { readonly kind: "failed" }
  /** A server from before the tickets. */
  | { readonly kind: "absent" }
  | { readonly kind: "guest" }
  | { readonly kind: "ready"; readonly open: OpenTicket | null; readonly points: number };

/** `short`: too few coins. */
export type TicketProblem = "short" | "noAnswer" | "notStarted" | "alreadyOpen" | "signedOut" | "limited" | "other";

/** What the last game brought. */
export type TicketResult =
  | { readonly kind: "noPoints" }
  /** Won, and the server does not know it yet. */
  | { readonly kind: "sending" }
  /** `points`: all the player's, with the `awarded` ones. `trophy`: it brought the trophy too. */
  | { readonly kind: "won"; readonly awarded: number; readonly points: number; readonly trophy: boolean }
  /** Won, but the ticket had ended in another window. */
  | { readonly kind: "notCounted" }
  | { readonly kind: "refused" };

export interface TicketStoreState {
  readonly list: TicketList;
  readonly busy: "buy" | "start" | null;
  /** A result waits for the server: until it is there, the list may show a won ticket as used up. */
  readonly pending: boolean;
  readonly problem: TicketProblem | null;
  readonly result: TicketResult | null;
}

/** A ticket whose game begins. */
export interface StartedTicket {
  readonly id: string;
  /** The account that paid for it: the result is theirs, whoever is signed in when the game ends. */
  readonly owner: string;
  readonly tier: BossTicketTier;
  /** Left, this game cannot be started again. */
  readonly lastStart: boolean;
}

type PendingResult = z.infer<typeof finishBossTicketSchema>;

const keyOf = (owner: string): string => `domino-poker-boss-result:${owner}`;
/** Where versions up to 10.2 left the result of a player who was signed out during the game. */
const OWNERLESS_KEY = "domino-poker-boss-result:undefined";

const PROBLEMS: Readonly<Record<string, TicketProblem>> = { insufficient_coins: "short", ticket_open: "alreadyOpen", unauthorized: "signedOut", rate_limited: "limited" };

export function createTicketStore({ getToken, userId, onBalance, refreshBalance }: {
  readonly getToken: () => string | undefined;
  readonly userId: string | undefined;
  readonly onBalance: (balance: number) => void;
  /** Asks the server for the balance: coins went, and the answer that said how many are left was lost. */
  readonly refreshBalance: () => void;
}): TicketStore {
  // One store belongs to one account.
  const token = getToken();
  let state: TicketStoreState = { list: { kind: "unknown" }, busy: null, pending: false, problem: null, result: null };
  const listeners = new Set<() => void>();
  const set = (change: Partial<TicketStoreState>): void => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  /** Moves with every change the server has answered: an older list is then out of date. */
  let changes = 0;
  /** The purchase nobody answered: pressed again, it is the same one. */
  let attempt: { readonly tier: BossTicketTier; readonly uuid: string } | null = null;
  /** A start that may have been counted while its game never came. `starts`: how many there were before it. */
  let unplayed: Pick<OpenTicket, "id" | "starts"> | null = null;

  let pending: PendingResult | null = null;
  let delivering = false;
  let stopped = true;
  let wake = (): void => undefined;

  const wasCounted = (open: OpenTicket | null): open is OpenTicket => unplayed !== null && open?.id === unplayed.id && open.starts > unplayed.starts;

  const listFrom = (answer: AuthResult<BossTicketsAnswer>): TicketList => {
    if (answer.ok) {
      const { open, points } = answer.data;
      return { kind: "ready", open: wasCounted(open) ? { ...open, starts: unplayed!.starts } : open, points };
    }
    if (answer.status === 404) return { kind: "absent" };
    if (token === undefined && answer.status === 401) return { kind: "guest" };
    return state.list.kind === "ready" ? state.list : { kind: "failed" };
  };

  const read = async (): Promise<AuthResult<BossTicketsAnswer>> => {
    const before = changes;
    const answer = await apiBossTickets(token);
    if (before !== changes) return read();
    set({ list: listFrom(answer) });
    if (answer.ok && attempt !== null && answer.data.open?.id === attempt.uuid) {
      attempt = null;
      refreshBalance();
    }
    return answer;
  };

  const setOpen = (open: OpenTicket | null): void => {
    changes += 1;
    if (state.list.kind === "ready") set({ list: { ...state.list, open } });
  };
  const problemOf = ({ status, error }: { readonly status: number; readonly error: string }): TicketProblem => (unanswered(status) ? "noAnswer" : (PROBLEMS[error] ?? "other"));

  /** The list as it is, if the player may do something with it now. */
  const free = (): Extract<TicketList, { kind: "ready" }> | null => (state.busy === null && !state.pending && state.list.kind === "ready" ? state.list : null);

  const buy = async (known: string, tier: BossTicketTier): Promise<TicketProblem | null> => {
    if (attempt?.tier !== tier) attempt = { tier, uuid: newUuid() };
    const wanted = attempt;
    const answer = await retryUnanswered(() => apiBuyBossTicket(known, wanted), ONCE_MORE_MS);
    if (answer.ok) {
      attempt = null;
      const { ticket, balance } = answer.data;
      if (getToken() === known) onBalance(balance);
      setOpen(ticket.status === "open" ? { id: ticket.id, tier: ticket.tier, starts: ticket.starts } : null);
      return null;
    }
    // A plain refusal took no coins, so the next press is a new purchase.
    if (answer.status >= 400 && answer.status < 500) attempt = null;
    const left = readErrorBalance(answer.body);
    if (left !== undefined && getToken() === known) onBalance(left);
    if (answer.error === "ticket_open") {
      refreshBalance();
      await read();
    }
    return problemOf(answer);
  };

  /** The open ticket once the server has counted a start of it, or why there is no game. */
  const countStart = async (known: string, { id, starts }: OpenTicket): Promise<OpenTicket | TicketProblem> => {
    // Of a start before this one nobody said whether it was counted: if it was, it is played now.
    if (unplayed?.id === id) {
      const seen = await read();
      if (!seen.ok) return problemOf(seen);
      if (wasCounted(seen.data.open)) return seen.data.open;
    }
    const answer = await apiStartBossTicket(known, id);
    if (answer.ok) return answer.data.ticket;
    if (!unanswered(answer.status)) {
      await read();
      return problemOf(answer);
    }
    unplayed = { id, starts };
    const seen = await read();
    if (!seen.ok) return problemOf(seen);
    return wasCounted(seen.data.open) ? seen.data.open : "notStarted";
  };

  const settle = (answer: BossTicketFinishedAnswer | null, { placement, ticketId }: PendingResult, trophy: boolean): void => {
    pending = null;
    if (userId !== undefined) removeLocalStorage(keyOf(userId));
    changes += 1;
    const { list } = state;
    const settled = answer !== null && list.kind === "ready" ? { list: { ...list, open: list.open?.id === ticketId ? null : list.open, points: answer.points } } : {};
    set({ ...settled, pending: false, result: resultOf(answer, placement, trophy) });
  };

  const deliver = async (known: string): Promise<void> => {
    if (delivering) return;
    delivering = true;
    /** Whether the player had the trophy before this result; undefined while it is not known. */
    let hadTrophy: boolean | undefined;
    for (let tries = 0; pending !== null && !stopped; tries += 1) {
      const result = pending;
      if (result.placement === 1) hadTrophy ??= (await fetchOwnProfile(known))?.earned.includes("trophy.boss-slayer");
      const answer = await apiFinishBossTicket(known, result);
      if (answer.ok) settle(answer.data, result, hadTrophy === false);
      else if (refusedForGood(answer)) {
        settle(null, result, false);
        void read();
      } else await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, RETRY_DELAYS_MS[Math.min(tries, RETRY_DELAYS_MS.length - 1)]);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    delivering = false;
  };

  const send = (result: PendingResult): void => {
    if (token === undefined) return;
    pending = result;
    set({ pending: true, problem: null, result: result.placement === 1 ? { kind: "sending" } : { kind: "noPoints" } });
    void deliver(token);
  };

  /** A result an earlier page left, or another window has now. */
  const sendKept = (): void => {
    const kept = pending ?? (userId === undefined ? null : keptResult(keyOf(userId)));
    if (kept !== null) send(kept);
  };

  const finish: TicketStore["finish"] = ({ id: ticketId, owner }, placement) => {
    const result = { ticketId, placement };
    writeLocalStorage(keyOf(owner), JSON.stringify(result));
    if (owner === userId) send(result);
  };

  /** A result without an owner is this account's if it is of its open ticket. */
  const claimOwnerless = (): void => {
    const result = keptResult(OWNERLESS_KEY);
    if (result === null || userId === undefined || state.list.kind !== "ready" || state.list.open?.id !== result.ticketId) return;
    finish({ id: result.ticketId, owner: userId }, result.placement);
    removeLocalStorage(OWNERLESS_KEY);
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: async () => {
      set({ problem: null });
      if (pending === null) sendKept();
      await read();
      if (pending === null) claimOwnerless();
    },
    buy: async (tier) => {
      if (token === undefined || free() === null) return false;
      set({ busy: "buy", problem: null, result: null });
      const problem = await buy(token, tier);
      set({ busy: null, problem });
      return problem === null;
    },
    start: async (prepare, begin) => {
      const open = free()?.open ?? null;
      if (token === undefined || userId === undefined || open === null) return;
      set({ busy: "start", problem: null, result: null });
      const counted = await prepare().then(() => countStart(token, open), (): TicketProblem => "noAnswer");
      if (typeof counted === "string") {
        set({ busy: null, problem: counted });
        return;
      }
      const { id, tier, starts } = counted;
      const began = begin({ id, owner: userId, tier, lastStart: starts >= BOSS_TICKET_STARTS });
      unplayed = began ? null : { id, starts: open.starts };
      setOpen({ id, tier, starts: began ? starts : open.starts });
      set({ busy: null });
    },
    finish,
    wake: () => wake(),
    run: () => {
      stopped = false;
      sendKept();
      return () => {
        stopped = true;
        wake();
      };
    }
  };
}

function resultOf(answer: BossTicketFinishedAnswer | null, placement: BossGamePlacement, trophy: boolean): TicketResult {
  if (placement !== 1) return { kind: "noPoints" };
  if (answer === null) return { kind: "refused" };
  return answer.status === "won" ? { kind: "won", awarded: answer.pointsAwarded, points: answer.points, trophy } : { kind: "notCounted" };
}

/** Anything else (no server, one that is rolled back, too many requests) may be answered better later. */
function refusedForGood({ status, error }: { readonly status: number; readonly error: string }): boolean {
  return status === 409 || error === "unknown_ticket";
}

function keptResult(key: string): PendingResult | null {
  try {
    return finishBossTicketSchema.safeParse(JSON.parse(readLocalStorage(key) ?? "null")).data ?? null;
  } catch {
    return null;
  }
}
