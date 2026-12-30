import { setTimeout as sleep } from "node:timers/promises";

import { parseLightningSetup } from "@domino-poker/core";
import { parseEyeSetup, replaySteps, type MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { matchReviewSchema, RECENT_REVIEWS, reviewDecisions, reviewRounds, type KeptEye, type KeptOpening, type MatchReview, type ReviewSummary } from "@domino-poker/shared";
import { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import type { ReviewMatchRecord, ReviewStore } from "../storage/ReviewStore.js";
import { lightningSeed } from "../store/lightning.js";
import { eyeSeed } from "../teams/eyeTeams.js";

export interface ReviewServiceOptions {
  readonly store: ReviewStore;
  /** How long to wait for a game that has just ended to be written down (ms). */
  readonly waitMs?: number;
  readonly log?: (line: string) => void;
}

const WAIT_MS = 2_000;
const LOOK_EVERY_MS = 200;

/** `MatchSeatRecord` as it was stored; what a review does not need is dropped here. */
const seatsSchema = z
  .array(
    z.object({
      seatIndex: z.int().min(0).max(3),
      corePlayerId: z.string(),
      kind: z.enum(["human", "bot"]),
      displayId: z.string().optional(),
      userId: z.string().optional(),
      name: z.string().optional()
    })
  )
  .length(4);

type StoredSeat = z.infer<typeof seatsSchema>[number];

/** An account's own multiplayer games, once they are over. Of anybody else's game it does not even say that there is one. */
export class ReviewService {
  private readonly store: ReviewStore;
  private readonly waitMs: number;
  private readonly log: (line: string) => void;

  constructor(options: ReviewServiceOptions) {
    this.store = options.store;
    this.waitMs = options.waitMs ?? WAIT_MS;
    this.log = options.log ?? ((line) => console.error(line));
  }

  recent(userId: string): Promise<readonly ReviewSummary[]> {
    return this.store.listRecentReviews(userId, RECENT_REVIEWS);
  }

  /**
   * `undefined`: no such game, not a game of this account, not over, or not readable.
   *
   * The table hears that the game is over before the database does, and the game may be written by
   * another server. So its own player waits here a little; everyone else is answered at once.
   */
  async review(matchId: string, userId: string): Promise<MatchReview | undefined> {
    const until = performance.now() + this.waitMs;
    for (;;) {
      const found = await this.look(matchId, userId);
      if (found !== "on" && found !== "gaps") return found;
      if (performance.now() >= until) {
        if (found === "gaps") this.log(`[review] game ${matchId} is over, but some of its events are missing`);
        return undefined;
      }
      await sleep(LOOK_EVERY_MS);
    }
  }

  /** `on`: not over, as far as the database knows. `gaps`: over, and not all of it is written. */
  private async look(matchId: string, userId: string): Promise<MatchReview | "on" | "gaps" | undefined> {
    const match = await this.store.getReviewMatch(matchId);
    if (match === undefined) return undefined;
    const seats = this.readable(matchId, () => seatsSchema.parse(fromJson(match.players)));
    const own = seats?.find((seat) => seat.userId === userId);
    if (seats === undefined || own === undefined) return undefined;
    if (!match.isOver) return "on";
    const stored = await this.store.getReviewEvents(matchId);
    const opened = match.eyeTeams === null ? [] : await this.store.getReviewEyes(matchId);
    return this.readable(matchId, () => {
      const events = stored.map((event) => fromJson(event) as MultiplayerEvent);
      return isWhole(events) ? reviewOf(matchId, match, seats, own, events, opened) : "gaps";
    });
  }

  /** A stored game that makes no sense is this game's trouble only. The failure itself may quote the row, so only its kind is told. */
  private readable<T>(matchId: string, read: () => T): T | undefined {
    try {
      return read();
    } catch (error) {
      this.log(`[review] game ${matchId} cannot be read (${failureKind(error)})`);
      return undefined;
    }
  }
}

const fromJson = (value: unknown): unknown => (typeof value === "string" ? JSON.parse(value) : value);

/** The events are written one by one, in no certain order. Somebody may still leave after the last one of the game. */
const isWhole = (events: readonly MultiplayerEvent[]): boolean =>
  events.at(-1)?.eventSeq === events.length && events.some(({ type }) => type === "GAME_OVER");

function reviewOf(matchId: string, match: ReviewMatchRecord, seats: readonly StoredSeat[], own: StoredSeat, events: readonly MultiplayerEvent[], opened: readonly KeptOpening[]): MatchReview {
  const steps = replaySteps(events, match.seed, match.rounds, lightningOf(match));
  const eye = eyeOf(match, opened);
  return matchReviewSchema.parse({
    matchId,
    rounds: match.rounds,
    seat: own.seatIndex,
    names: [0, 1, 2, 3].map((index) => nameOf(seats.find(({ seatIndex }) => seatIndex === index))),
    decisions: reviewDecisions(steps, own.corePlayerId, eye),
    playedRounds: reviewRounds(steps, own.corePlayerId, eye)
  });
}

function lightningOf({ seed, lightningSeats }: ReviewMatchRecord) {
  if (lightningSeats === null) return undefined;
  const setup = parseLightningSetup({ seed: lightningSeed(seed), seats: fromJson(lightningSeats) });
  if (setup === undefined) throw new Error("The seats with Lightning make no sense.");
  return setup;
}

/** Which tiles of it a player may read of, `reviewDecisions` and `reviewRounds` decide by the teams. */
function eyeOf({ seed, eyeTeams }: ReviewMatchRecord, opened: readonly KeptOpening[]): KeptEye | undefined {
  if (eyeTeams === null) return undefined;
  const setup = parseEyeSetup({ seed: eyeSeed(seed), teams: fromJson(eyeTeams) });
  if (setup === undefined || opened.some(({ by }) => setup.teams[by] === null)) throw new Error("The teams with Crystal Eye make no sense.");
  return { teams: setup.teams, opened };
}

/** The table numbers its bots by itself. A name goes with its account, so it is told only while the account is there. */
function nameOf(seat: StoredSeat | undefined): string | null {
  if (seat === undefined || seat.kind === "bot") return null;
  return (seat.userId === undefined ? undefined : seat.name) ?? seat.displayId ?? null;
}
