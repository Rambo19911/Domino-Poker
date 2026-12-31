import { league, maxIdentifierLength, type PublicKey } from "@domino-poker/shared";
import { z } from "zod";

import { CUP_SLOW_CLIENT_BYTES } from "../cup/CupTables.js";
import { failureKind } from "../cup/failureKind.js";
import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import { eyeRefusal } from "../teams/eyeTeams.js";
import { DAY_MS, dayStartOf } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LeagueAction, LeagueService } from "./LeagueService.js";
import type { LeagueTableOutcome } from "./LeagueTable.js";
import type { LeagueStanding } from "./LeagueTables.js";

/**
 * What an account may send in all, whatever the number of its devices. The numbers are the rooms': a message is as one of
 * a connection there, and an opening, which asks the database, is as the making of a room. A hint, which asks it too, is as
 * one there.
 */
const LIMITS = { message: { burst: 60, refillMs: 50 }, opening: { burst: 5, refillMs: 5_000 }, hint: { burst: 5, refillMs: 2_000 } } as const;
type Limit = keyof typeof LIMITS;

class AccountLimits {
  private readonly accounts = new Map<string, Record<Limit, TokenBucket>>();

  constructor(private readonly clock: Clock) {}

  allows(userId: string, limit: Limit): boolean {
    const now = this.clock();
    const own = this.accounts.get(userId) ?? this.begin(userId, now);
    return takeToken(own[limit], now, LIMITS[limit].burst, LIMITS[limit].refillMs);
  }

  /** Forgets those who may send as much as somebody new, and only those: to connect again gives nobody more. */
  private begin(userId: string, now: number): Record<Limit, TokenBucket> {
    for (const [id, { message, opening, hint }] of this.accounts) {
      if (isFull(message, "message", now) && isFull(opening, "opening", now) && isFull(hint, "hint", now)) this.accounts.delete(id);
    }
    const full = (limit: Limit): TokenBucket => createTokenBucket(LIMITS[limit].burst, now);
    const own = { message: full("message"), opening: full("opening"), hint: full("hint") };
    this.accounts.set(userId, own);
    return own;
  }
}

const isFull = ({ tokens, updatedAt }: TokenBucket, limit: Limit, now: number): boolean => tokens + (now - updatedAt) / LIMITS[limit].refillMs >= LIMITS[limit].burst;

/** The devices of an account that are at its table. */
interface Devices {
  readonly links: Set<ExtensionLink>;
  /** How often they were told something. */
  news: number;
}

export interface LeagueGatewayDeps {
  readonly service: Pick<LeagueService, "open" | "command" | "leave" | "isPlaying">;
  readonly clock: Clock;
  readonly log?: (line: string) => void;
}

/**
 * The league as one of the gateway's extensions: `league/protocol` says what is said. A device is at the table of its
 * account from its `LEAGUE_OPEN` until it leaves or is gone, and the table closes with the last of them.
 */
export class LeagueGateway implements GatewayExtension {
  readonly capability = league.LEAGUE_CAPABILITY;
  readonly messagePrefix = league.LEAGUE_MESSAGE_PREFIX;
  readonly maxBufferedBytes = CUP_SLOW_CLIENT_BYTES;

  private readonly accounts = new Map<string, Devices>();
  private readonly limits: AccountLimits;
  private readonly log: (line: string) => void;

  constructor(private readonly deps: LeagueGatewayDeps) {
    this.limits = new AccountLimits(deps.clock);
    this.log = deps.log ?? ((line) => console.error(line));
  }

  /** For `LeagueService`: tells every device at the table of the account. */
  tell(userId: string, standing: LeagueStanding): void {
    const devices = this.accounts.get(userId);
    if (devices === undefined) return;
    devices.news += 1;
    const payload = this.payloadOf(standing);
    // One that is closed for being too slow leaves the set on the way, which a set allows.
    devices.links.forEach((link) => link.send(payload));
  }

  /** Who has a game open that is not over, as others are told of them. */
  playing(): readonly PublicKey[] {
    return [...this.accounts].flatMap(([userId, { links }]) => {
      const [device] = links;
      return this.deps.service.isPlaying(userId) ? (device?.publicKey ?? []) : [];
    });
  }

  /** Nothing is sent before the page asks: most pages with a connection never look at the league. */
  connected(): void {}

  message(link: ExtensionLink, frame: unknown): void {
    const { requestId } = named.parse(frame);
    void this.answer(link, frame).then((code) => {
      if (code !== undefined) link.send(frameOf({ type: "LEAGUE_ERROR", requestId, code }));
    });
  }

  disconnected(link: ExtensionLink): void {
    if (link.userId !== undefined) this.leave(link, link.userId);
  }

  /** Why the page does not get what it asked for, if it does not. Never rejects. */
  private async answer(link: ExtensionLink, frame: unknown): Promise<league.LeagueErrorCode | undefined> {
    const { userId } = link;
    if (userId === undefined) return "sign_in";
    if (!this.limits.allows(userId, "message")) return "rate_limited";
    const request = league.clientMessageSchema.safeParse(frame).data;
    if (request === undefined) return "bad_request";
    try {
      return await this.act(link, userId, request);
    } catch (error) {
      this.log(`[league] ${request.type} failed (${failureKind(error)})`);
      return "unavailable";
    }
  }

  private async act(link: ExtensionLink, userId: string, request: league.ClientMessage): Promise<league.LeagueErrorCode | undefined> {
    switch (request.type) {
      case "LEAGUE_OPEN":
        return this.limits.allows(userId, "opening") ? this.open(link, userId) : "rate_limited";
      case "LEAGUE_LEAVE":
        return this.leave(link, userId);
      case "LEAGUE_HINT":
        if (!this.limits.allows(userId, "hint")) return "rate_limited";
    }
    // Two devices may give the same name to different requests, and the table would take the second for a copy.
    const turn = { requestId: `${link.clientId}:${request.requestId}`, turnId: request.turnId };
    return codeOf(await this.deps.service.command(userId, { ...turn, ...actionIn(request) }));
  }

  /** The device is at the table from now on, also when it has to ask again. */
  private async open(link: ExtensionLink, userId: string): Promise<league.LeagueErrorCode | undefined> {
    const devices = this.accounts.get(userId) ?? { links: new Set(), news: 0 };
    this.accounts.set(userId, devices);
    devices.links.add(link);
    for (;;) {
      const { news } = devices;
      const opening = await this.deps.service.open(userId);
      if (!devices.links.has(link)) {
        // All of them have gone meanwhile, and nobody else would close what has just been opened.
        if (!this.accounts.has(userId)) this.deps.service.leave(userId);
        return undefined;
      }
      if (!("day" in opening)) return opening.status === "gone" ? "sign_in" : opening.status;
      // What the page was told meanwhile may be newer than this answer, and must not be covered by it.
      if (news === devices.news) {
        link.send(this.payloadOf(opening));
        return undefined;
      }
    }
  }

  private leave(link: ExtensionLink, userId: string): undefined {
    const devices = this.accounts.get(userId);
    if (devices === undefined || !devices.links.delete(link) || devices.links.size > 0) return;
    this.accounts.delete(userId);
    this.deps.service.leave(userId);
  }

  private payloadOf(standing: LeagueStanding): string {
    const { day } = standing;
    if (standing.status === "over") return frameOf({ type: "LEAGUE_OVER", day, points: standing.points });
    return frameOf({ type: "LEAGUE_TABLE", day, serverNow: this.deps.clock(), dayEndsAt: dayStartOf(day) + DAY_MS, view: standing.view });
  }
}

/** The id of a request, also when the rest of it can not be read. */
const named = z.object({ requestId: z.string().max(maxIdentifierLength).optional().catch(undefined) });

const frameOf = (message: league.ServerMessage): string => JSON.stringify(message);

/** What a page asks for in its turn. */
type TurnRequest = Exclude<league.ClientMessage, { readonly type: "LEAGUE_OPEN" | "LEAGUE_LEAVE" }>;

function actionIn(request: TurnRequest): LeagueAction {
  switch (request.type) {
    case "LEAGUE_BID":
      return { type: "bid", bid: request.bid };
    case "LEAGUE_MOVE":
      return { type: "move", ...request.move };
    case "LEAGUE_OPEN_EYE":
      return { type: "eye", seat: request.seat, back: request.back };
    case "LEAGUE_HINT":
      return { type: "hint" };
  }
}

/** The game's own words for a turn that is not the one the page saw, or not the person's. */
const STALE = ["turn_not_started", "turn_id_mismatch", "wrong_player"];

function codeOf(outcome: LeagueTableOutcome): league.LeagueErrorCode | undefined {
  if (outcome.ok) return undefined;
  if (outcome.reason === "closed") return "closed";
  return STALE.includes(outcome.code) ? "stale_turn" : (eyeRefusal(outcome.code) ?? "refused");
}
