import type { ServerEvent } from "@domino-poker/shared";

import type { CancelledRoom, RoomManager } from "../rooms/RoomManager.js";
import type { MaybePromise } from "../rooms/RoomOwnershipGuard.js";
import type { WalletService } from "../wallet/WalletService.js";

/**
 * How the server stops, for an update or for any other reason (07-contract.md,
 * "Server shutdown"). First the process that computes is ended: systemd tells it of the stop
 * in the same moment, and from then on its end is nobody's fault. What it was at is asked of
 * the databases of the cup and the league, so these two close after it. The order of the rest
 * is what keeps the money right:
 *
 *   1. every multiplayer room ends in memory, timers first, in one go: from
 *      there on no game writes anything;
 *   2. the fees go back, Classic and the cup end their own way, and it is
 *      written down when everybody who is here was last here;
 *   3. players are told, then every socket is closed, then HTTP;
 *   4. the database is closed last.
 *
 * A fee is held in the database until it is returned, and it is returned
 * together with its hold, so wherever the process dies the next one finds
 * exactly the fees that are still owed. Each step has a limit and a failure in
 * one does not keep the next from being done: a database that hangs costs the
 * refund a restart, not the players their notice.
 */

/** Together under systemd's `TimeoutStopSec` (30 s), so it never has to kill the process. */
export const SHUTDOWN_LIMITS_MS = { compute: 2_000, games: 12_000, sockets: 2_000, http: 1_000, stores: 3_000 } as const;

export interface ServerParts {
  /** Whatever could start something new, stopped at once: listening, sweeps, renewals. */
  readonly stopTaking: () => void;
  /** What is worked out in a process of its own. Its job is done again after the next start. */
  readonly compute?: { stop(): Promise<void> } | undefined;
  readonly updates: { stop(): Promise<void> };
  readonly rooms: Pick<RoomManager, "cancelAllRooms">;
  /** Joins, refunds and payouts under way, one of which may be holding a fee it has just taken, and what is still being written of a game that has ended. */
  readonly settled: () => Promise<unknown>;
  readonly wallet: Pick<WalletService, "refundOrphanedEntries"> | undefined;
  readonly releaseLease: ((roomId: string) => MaybePromise<void>) | undefined;
  readonly tell: (clientId: string, event: ServerEvent) => void;
  readonly classic: { stop(): Promise<void> } | undefined;
  readonly cup: { stop(): Promise<void> } | undefined;
  /** Who is online: written down while the lines are still open, for nobody hears of their end. */
  readonly social?: { stop(): Promise<void> } | undefined;
  /** The books of the teams: what is left of them waits for the next start. */
  readonly teams?: { stop(): Promise<void> } | undefined;
  /** The tables of the weekly league: each move is saved already, and the games wait for the next start. */
  readonly league?: { stop(): Promise<void> } | undefined;
  /** Closes every socket, and resolves when they are closed or cut off after `limitMs`. */
  readonly closeSockets: (limitMs: number) => Promise<void>;
  readonly closeHttp: () => Promise<void>;
  readonly closeStores: () => Promise<void>;
  readonly log: (line: string) => void;
}

export async function stopServer(parts: ServerParts): Promise<void> {
  const within = (name: string, limitMs: number, step: () => Promise<unknown>): Promise<void> => bounded(name, limitMs, step, parts.log);
  const { compute, games, sockets, http, stores } = SHUTDOWN_LIMITS_MS;
  parts.stopTaking();
  const cancelled = parts.rooms.cancelAllRooms();
  const nothingIsComputed = within("compute", compute, async () => parts.compute?.stop());
  const afterIt = async (part: { stop(): Promise<void> } | undefined): Promise<void> => {
    await nothingIsComputed;
    await part?.stop();
  };
  await Promise.all([
    nothingIsComputed,
    within("update service", games, () => parts.updates.stop()),
    within("refunds", games, () => returnFees(parts, cancelled)),
    within("classic", games, async () => parts.classic?.stop()),
    within("cup", games, () => afterIt(parts.cup)),
    within("social", games, async () => parts.social?.stop()),
    within("teams", games, async () => parts.teams?.stop()),
    within("league", games, () => afterIt(parts.league))
  ]);
  for (const { roomId, clientIds } of cancelled) {
    for (const clientId of clientIds) {
      parts.tell(clientId, { type: "ROOM_LEFT", roomId, reason: "update" });
    }
  }
  // The transport cuts off whoever is late by itself; the step's own limit is only for a transport that fails to.
  await within("sockets", sockets + 100, () => parts.closeSockets(sockets));
  await within("http", http, parts.closeHttp);
  await within("stores", stores, parts.closeStores);
}

/**
 * Returns every fee held for the cancelled rooms: those of the seats, and those of
 * players who had left a match that now has no winner. It goes by what is held, not
 * by the seats, so a pot that is paid or a fee that is back already is not touched;
 * and only by these rooms, so another server's rooms are not either.
 */
async function returnFees(parts: ServerParts, cancelled: readonly CancelledRoom[]): Promise<void> {
  await parts.settled();
  const roomIds = new Set(cancelled.map((room) => room.roomId));
  const payers = new Map(cancelled.flatMap((room) => room.refunds).map((refund) => [refund.entryId, refund.clientId]));
  const refunded = (await parts.wallet?.refundOrphanedEntries(async (roomId) => !roomIds.has(roomId))) ?? [];
  for (const { entryId, balance } of refunded) {
    const clientId = payers.get(entryId);
    if (clientId !== undefined) {
      parts.tell(clientId, { type: "WALLET_UPDATED", balance });
    }
  }
  parts.log(`[shutdown] ${roomIds.size} rooms cancelled, ${refunded.length} fees returned`);
  // Whatever could not be returned is now free for the next process to return at its start.
  await Promise.all([...roomIds].map((roomId) => parts.releaseLease?.(roomId)));
}

/** Runs a step for at most `limitMs`. Never rejects: what failed or was left behind is logged. */
async function bounded(name: string, limitMs: number, step: () => Promise<unknown>, log: (line: string) => void): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      log(`[shutdown] ${name}: not done in ${limitMs} ms, going on`);
      resolve();
    }, limitMs);
  });
  try {
    await Promise.race([step(), late]);
  } catch (error) {
    log(`[shutdown] ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
  }
}
