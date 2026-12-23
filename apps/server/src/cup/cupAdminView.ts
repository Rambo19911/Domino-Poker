import { cup } from "@domino-poker/shared";
import { z } from "zod";

/**
 * What `GET /admin/cup` answers: the cups the owner looks at on a cup night,
 * and what he may do to each. Every answer is parsed with this schema before it
 * leaves the server, so the admin page never meets a shape it does not know.
 *
 * The seed of a cup is in it only once the cup is paid or refunded, as for
 * everyone (05: the admin cannot see a seed before the end). Addresses are in
 * it, as the admin's player pages show them: this answer is the admin's alone.
 */

const count = z.number().int().nonnegative();
const amount = z.number().int();
const instant = z.number().int().nonnegative();

const permission = z.union([z.strictObject({ allowed: z.literal(true) }), z.strictObject({ allowed: z.literal(false), reason: z.enum(cup.ADMIN_REFUSALS) })]);

const heldFee = z.strictObject({ userId: z.string(), attempt: z.number().int().positive(), amount });
const heldDonation = z.strictObject({ userId: z.string(), donationId: z.string(), amount });
const prize = z.strictObject({ userId: z.string(), place: z.number().int().min(1).max(4), amount });

/** `cup.Settlement` as JSON: what the settlement says of the cup's rows now. */
const settlement = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("pay"), prizes: z.array(prize) }),
  z.strictObject({ kind: z.literal("refund"), fees: z.array(heldFee) }),
  z.strictObject({ kind: z.literal("paid"), pool: amount, prizes: z.array(prize) }),
  z.strictObject({ kind: z.literal("refunded") }),
  z.strictObject({ kind: z.literal("wait"), fees: z.array(heldFee) }),
  z.strictObject({ kind: z.literal("wait_donations"), donations: z.array(heldDonation) }),
  z.strictObject({ kind: z.literal("stop"), problem: z.string() })
]);

const stage = z.strictObject({
  index: count,
  rule: z.enum(["heats", "top2", "win", "final"]),
  players: count,
  tables: count,
  tablesDone: count,
  rounds: count,
  state: z.enum(["pending", "running", "complete"]),
  startsAt: instant.nullable()
});

/** A table of the cup that is live on this server. `stalled`: past what it waits for by more than the margin. */
const liveTable = z.strictObject({
  stage: count,
  tableNo: count,
  moment: z.enum(["countdown", "dealing", "play", "round_result", "over"]),
  round: count,
  watchers: count,
  paused: z.boolean(),
  stalled: z.strictObject({ on: z.string(), overdueMs: count }).nullable()
});

const entry = z.strictObject({
  userId: z.string(),
  /** The name frozen at the start, else the account's name now. */
  name: z.string(),
  state: z.enum(cup.ENTRY_STATES),
  attempt: z.number().int().positive(),
  outStage: count.nullable(),
  finalPlace: z.number().int().min(1).max(4).nullable(),
  prize: amount.nullable(),
  sharedIp: z.strictObject({ ips: z.array(z.string()), with: z.array(z.string()), sameTable: z.array(z.string()) }).nullable()
});

const donation = z.strictObject({
  /** `null` once the account is deleted. */
  userId: z.string().nullable(),
  /** Its own giver's: two givers may have used one id. */
  donationId: z.string(),
  /** The name the account had when it gave. */
  name: z.string(),
  amount,
  state: z.enum(cup.DONATION_STATES),
  at: instant
});

/**
 * The donations whose coins were taken, the oldest first, and where the coins are. What is in none of
 * the three (`pending`) was taken by a server that stopped, and is put into the pool or returned next.
 */
const donations = z.strictObject({ given: amount, inPool: amount, burned: amount, returned: amount, list: z.array(donation) });

export const adminCupSchema = z.strictObject({
  id: z.string(),
  state: z.enum(cup.CUP_STATES),
  localStart: z.string(),
  timeZone: z.string(),
  startsAt: instant,
  rev: count,
  entryFee: amount,
  guarantee: amount,
  /** Fees the cup holds a place for (registered, checked in; from the start the field and the no-shows). */
  entries: count,
  checkedIn: count,
  noShows: count,
  fieldSize: count.nullable(),
  prizePool: amount,
  prizes: z.array(amount),
  halted: z.string().nullable(),
  cancelReason: z.enum(cup.CUP_CANCEL_REASONS).nullable(),
  seedCommitment: z.string().nullable(),
  seed: z.string().nullable(),
  /** What the ledger holds for the cup: fees held (count and coins), fees returned, prizes paid. */
  money: z.strictObject({ feesHeld: count, held: amount, refunded: amount, prizesPaid: amount }),
  /** Absent for a cup nobody has given to. */
  donations: donations.optional(),
  stages: z.array(stage),
  live: z.array(liveTable),
  settlement: settlement.nullable(),
  entryList: z.array(entry),
  actions: z.strictObject({ resume: permission, retrySettlement: permission, cancel: permission })
});

const eventKind = z.enum(["stop", "stall", "failure", "wait", "recovery", "info"]);

export const adminCupOverviewSchema = z.strictObject({
  now: instant,
  conductor: z.strictObject({
    /** Who holds the lease; `null` if no server ever conducted. */
    owner: z.string().nullable(),
    /** The lease is this server's. */
    here: z.boolean(),
    aliveAt: instant.nullable(),
    expiresAt: instant.nullable(),
    /** The time since the conductor last wrote it was alive, as a running cup lives through it. */
    outage: z.enum(["none", "paused", "too_long"])
  }),
  journal: z.strictObject({
    since: instant,
    counts: z.strictObject({ stop: count, stall: count, failure: count, wait: count, recovery: count }),
    recent: z.array(z.strictObject({ at: instant, kind: eventKind, line: z.string(), repeats: z.number().int().positive() }))
  }),
  /** The latest first: the current cup and the ones before it. */
  cups: z.array(adminCupSchema)
});

export type AdminCupView = z.infer<typeof adminCupSchema>;
export type AdminCupOverview = z.infer<typeof adminCupOverviewSchema>;
