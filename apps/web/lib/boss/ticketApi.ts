import type { BossGamePlacement, BossTicketBoughtAnswer, BossTicketFinishedAnswer, BossTicketsAnswer, BossTicketStartedAnswer, BossTicketTier } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";

/** The server's routes of the boss tickets (`bossTickets.ts` of shared says what each answers). */
const PATH = "/sp/boss-ticket";

/** Without a token it only tells whether the server has tickets at all: 401 when it has, 404 when it has not. */
export function apiBossTickets(token: string | undefined): Promise<AuthResult<BossTicketsAnswer>> {
  return requestJson(PATH, jsonInit("GET", undefined, token));
}

/** Safe to send again with the same uuid: that is the same purchase. */
export function apiBuyBossTicket(token: string, wanted: { readonly tier: BossTicketTier; readonly uuid: string }): Promise<AuthResult<BossTicketBoughtAnswer>> {
  return requestJson(`${PATH}/buy`, jsonInit("POST", wanted, token));
}

/** Never to be sent again by itself: every one the server hears uses up a start. */
export function apiStartBossTicket(token: string, ticketId: string): Promise<AuthResult<BossTicketStartedAnswer>> {
  return requestJson(`${PATH}/start`, jsonInit("POST", { ticketId }, token));
}

/** Safe to send again: a ticket ends once, and answers the same from then on. */
export function apiFinishBossTicket(token: string, result: { readonly ticketId: string; readonly placement: BossGamePlacement }): Promise<AuthResult<BossTicketFinishedAnswer>> {
  return requestJson(`${PATH}/finish`, jsonInit("POST", result, token));
}
