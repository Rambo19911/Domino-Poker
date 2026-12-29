import type { social } from "@domino-poker/shared";

import type { Leader } from "./model";
import type { InTeam } from "./parts";
import type { Press } from "./useTeam";

/** What waits in a team: requests for coins, and whoever wants to join. Who may answer is the server's word (`model.ts`). */

export type CoinRequest = InTeam["requests"][number];
export type Applicant = Leader["applicants"][number];

type EndOf<Told> = Told extends { readonly state: string } ? Omit<Told, "type" | "requestId" | "notice" | "unread"> : never;
/** What became of a request. */
export type RequestEnd = EndOf<Extract<social.ServerMessage, { readonly type: "SOCIAL_TEAM_REQUEST" }>>;

/** The end of a request in what the line has told. */
export function endIn(message: social.ServerMessage): { readonly requestId: string; readonly end: RequestEnd } | null {
  if (message.type !== "SOCIAL_TEAM_REQUEST") return null;
  const { type: _type, requestId, notice: _notice, unread: _unread, ...end } = message;
  return { requestId, end };
}

/** A line of the list. `isOver`: it waits no more, and is still seen. */
export type WaitingRow = { readonly id: string; readonly isOver: boolean } & ({ readonly joins: Applicant } | { readonly asks: CoinRequest });

export const whoWaits = (row: WaitingRow): Applicant => ("asks" in row ? row.asks.player : row.joins);

/** All that waits, whoever wants to join first. A member has their own request on top. */
export function waitingRows(state: InTeam): readonly WaitingRow[] {
  const asks = state.requests.map((request) => ({ id: request.requestId, isOver: false, asks: request }));
  if (state.role === "leader") return [...state.applicants.map((player) => ({ id: player.u, isOver: false, joins: player })), ...asks];
  return asks.sort((one, other) => Number(other.asks.isMine) - Number(one.asks.isMine));
}

/** Under a hand that is at work nothing moves: whatever waits no more keeps its place, and whatever has come since is not there yet. */
export function steadyRows(before: readonly WaitingRow[], wanted: readonly WaitingRow[], isBusy: boolean): readonly WaitingRow[] {
  if (!isBusy || before.length === 0) return wanted;
  const now = new Map(wanted.map((row) => [row.id, row]));
  return before.map((row) => now.get(row.id) ?? { ...row, isOver: true });
}

/** So many coins the bank still has for another press: what is on its way out is counted as gone, for the bank shows it later. */
export function freeCoins({ bank, requests, members }: InTeam, onWay: readonly Press[]): number {
  const isOpen = (id: string): boolean => requests.some(({ requestId }) => requestId === id);
  const taken = ({ deed, body }: Press): number => {
    if (deed === "give") return body.amount * (body.player === null ? members.length : 1);
    return deed === "grant" ? sumOf(body.items.filter(({ requestId }) => isOpen(requestId))) : 0;
  };
  return Math.max(0, onWay.reduce((left, press) => left - taken(press), bank));
}

export const sumOf = (items: readonly { readonly amount: number }[]): number => items.reduce((sum, { amount }) => sum + amount, 0);

/** Whether an answer to this request, or an end to it, is on its way. */
export function isAnswered({ requestId }: CoinRequest, onWay: readonly Press[]): boolean {
  return onWay.some(({ deed, body }) => {
    if (deed === "grant") return body.items.some((item) => item.requestId === requestId);
    return (deed === "decline" || deed === "request/cancel") && body.requestId === requestId;
  });
}
