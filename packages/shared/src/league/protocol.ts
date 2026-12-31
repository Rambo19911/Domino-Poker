/**
 * The day's game over the games' socket: the `LEAGUE_*` messages. Only a page that named `league1` in HELLO is sent any.
 * Each schema is the whole list of what its message may carry: a field that is not named is dropped as it is read.
 *
 * A page is at the table of its account from `LEAGUE_OPEN` to `LEAGUE_LEAVE` or the end of its connection, together with
 * all other devices of the account that are. Each of them is told every change as the whole view, so nothing has to be
 * asked for again: after a break the page opens once more. What a page asks for shows in such a message, or it is
 * answered with `LEAGUE_ERROR`; a copy of what has counted already is not answered.
 */
import type { PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { z } from "zod";

import { openEyeSchema, requestHintSchema, submitBidSchema, submitMoveSchema, tileSchema } from "../clientMessages.js";
import { eyeErrorCodes } from "../errors.js";

/** What a page names in HELLO `capabilities` to be sent these messages. */
export const LEAGUE_CAPABILITY = "league1";

/** Every message of the league, either way, starts with this; no other message does. */
export const LEAGUE_MESSAGE_PREFIX = "LEAGUE_";

// ---- what a page may send ----

const { requestId } = submitBidSchema.shape;

export const clientMessageSchema = z.discriminatedUnion("type", [
  /** Begins the game of today, or goes on with it, on this device too. */
  z.object({ type: z.literal("LEAGUE_OPEN"), requestId }),
  /** The page looks at the table no more. The game waits. */
  z.object({ type: z.literal("LEAGUE_LEAVE") }),
  /** These four are those of the rooms, but name no table: an account has one. `turnId` is the turn the page saw. */
  submitBidSchema.omit({ roomId: true }).extend({ type: z.literal("LEAGUE_BID") }),
  submitMoveSchema.omit({ roomId: true }).extend({ type: z.literal("LEAGUE_MOVE") }),
  /** A press with Crystal Eye in the own turn, which goes on. The next table has the tile in `eyeTiles`. */
  openEyeSchema.omit({ roomId: true }).extend({ type: z.literal("LEAGUE_OPEN_EYE") }),
  /** Asks the Sage about the tile to play. When the next table says `isHinted`, the page works the tile out by itself. */
  requestHintSchema.omit({ roomId: true }).extend({ type: z.literal("LEAGUE_HINT") })
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---- what a page is sent ----

const whole = z.number().int();
const pip = tileSchema.shape.side1;
const tilesOfSeats = z.array(z.object({ seat: openEyeSchema.shape.seat, tile: tileSchema })).readonly();
const tricks = z.array(z.object({ tile: tileSchema, playerIndex: whole, declaredNumber: pip.optional() })).readonly();

/**
 * The table as the person sees it, always in seat 0: `PlayerSnapshot` of the game says what each field is. A move has no
 * clock, so there is no deadline. The names of the seats are the table's own; the page puts those people read. `ownEyed`
 * is not here: nobody else at the table has Crystal Eye.
 */
const view = z.object({
  gameId: z.string(),
  viewerPlayerId: z.string(),
  phase: z.enum(["bidding", "playing", "roundEnd", "gameEnd"]),
  currentRound: whole,
  totalRounds: whole,
  dealerIndex: whole,
  currentPlayerIndex: whole,
  trickLeaderIndex: whole,
  requiredNumber: whole.optional(),
  leadTile: tileSchema.optional(),
  isTrumpLead: z.boolean(),
  isAceLead: z.boolean(),
  lastRoundWinnerIndex: whole.optional(),
  currentTrick: tricks,
  completedTricks: z.array(tricks).readonly(),
  trickWinners: z.array(whole).readonly(),
  trickValidations: z.array(z.object({ isValid: z.boolean(), actualWinnerIndex: whole, expectedWinnerIndex: whole, errorMessage: z.string().optional() })).readonly(),
  players: z
    .array(
      z.object({
        playerId: z.string(),
        name: z.string(),
        seatIndex: whole,
        isAI: z.boolean(),
        status: z.enum(["active", "active_with_warning", "inactive", "auto_play", "bot"]),
        connectionState: z.enum(["connected", "disconnected"]),
        inactiveScore: whole,
        autoPlayEnabled: z.boolean(),
        bid: whole,
        tricksWon: whole,
        totalScore: whole,
        handCount: whole
      })
    )
    .readonly(),
  eventSeq: whole,
  turnId: z.string().optional(),
  hand: z.array(tileSchema).readonly(),
  revealed: tilesOfSeats.optional(),
  chargedTile: tileSchema.optional(),
  eyed: z.tuple([whole, whole, whole, whole]).readonly().optional(),
  eyeTiles: tilesOfSeats.optional(),
  /** Missing for who began the game without the Eye. */
  ownEye: z.enum(["waiting", "ready", "spent"]).optional(),
  /** How many hints of the Sage were used in this round; missing for none. How many there are in all, `hintsPerRound` tells. */
  hintsUsed: whole.optional(),
  /** The turn that is open has its hint: the page may show it again, after a reload or a press too, and it costs no other. */
  isHinted: z.literal(true).optional()
}) satisfies z.ZodType<Omit<PlayerSnapshot, "deadlineAt">>;

export const leagueErrorCodes = [
  /** A guest, or an account that is deleted. */
  "sign_in",
  /** The message is none of the league's. */
  "bad_request",
  "rate_limited",
  /** The week before is not closed yet, and nothing has begun. Nobody tells the page when it is: it asks again after a while. */
  "counting",
  /** The league is switched off, and the account has not begun the game of today. One that has begun it goes on. */
  "switched_off",
  /** The database does not answer. The page asks again after a while. */
  "unavailable",
  /** What was asked is for a turn that is over, or is not the person's. */
  "stale_turn",
  /** The rules do not take it: a bid or a move, a hint more than the account has. */
  "refused",
  /** A press that opened nothing, with its reason. */
  ...eyeErrorCodes,
  /** There is no table any more, or it is being opened again. `LEAGUE_OPEN` shows whether what was asked has counted. */
  "closed"
] as const;
export type LeagueErrorCode = (typeof leagueErrorCodes)[number];

/** `yyyymmdd`, in UTC. */
const day = z.string();

export const serverMessageSchema = z.discriminatedUnion("type", [
  /** The game of `day` as it stands. Not finished at `dayEndsAt` it is over and counts 0. Both moments are on the server's clock. */
  z.object({ type: z.literal("LEAGUE_TABLE"), day, serverNow: z.number(), dayEndsAt: z.number(), view }),
  /**
   * The game of `day` is over; without `points` the day was over first, and it counts 0. That of yesterday may come when
   * the game of today is open already.
   *
   * It comes once more when what the day brings was not known yet and now is: each time the page reads the day again.
   */
  z.object({ type: z.literal("LEAGUE_OVER"), day, points: whole.optional() }),
  /** To the page that asked, and no other. `requestId` is there when the request had one that could be read. */
  z.object({ type: z.literal("LEAGUE_ERROR"), requestId: z.string().optional(), code: z.enum(leagueErrorCodes) })
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;
