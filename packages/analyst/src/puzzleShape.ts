import { tileEquals, type DominoTile } from "@domino-poker/core";
import { matchReviewSchema } from "@domino-poker/shared";
import { z } from "zod";

import type { MoveProspect, MoveReason } from "./gameAnalysis.ts";
import { digits } from "./packedReview.ts";

/** A puzzle as it is kept, sent and drawn. Light, so that the page and the server can take it in; `makePuzzle` finds them. */

const decisionSchema = matchReviewSchema.shape.decisions.element;
const tile = decisionSchema.shape.hand.element;
const chance = z.number().min(0).max(1);
const count = z.int().nonnegative();
const pips = z.int().min(0).max(6);

const reasonSchema: z.ZodType<MoveReason> = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("otherNumber"), number: pips, better: pips }),
  z.strictObject({ kind: z.literal("trumpWasted"), trump: tile, lower: tile, took: z.boolean() }),
  z.strictObject({ kind: z.literal("aceNotLed"), ace: tile, holds: chance }),
  z.strictObject({ kind: z.literal("aceLedInVain"), ace: tile, holds: chance }),
  z.strictObject({ kind: z.literal("freeTrickMissed"), because: z.enum(["bidZero", "bidPassed", "bidLost"]), holds: chance }),
  z.strictObject({ kind: z.literal("neededTrickMissed"), needed: count, holds: chance }),
  z.strictObject({ kind: z.literal("extraTrickTaken"), holds: chance }),
  z.strictObject({ kind: z.literal("dangerousTileKept"), tile }),
  z.strictObject({ kind: z.literal("opponentHelped"), seat: z.int().min(0).max(3), needed: count, withTrick: z.boolean(), makes: chance, bestMakes: chance }),
  z.strictObject({ kind: z.literal("easyToBeat"), beaters: count, better: count }),
  z.strictObject({ kind: z.literal("spentTooEarly"), tile })
]);

const prospectSchema: z.ZodType<MoveProspect> = z.strictObject({ points: z.number(), ahead: z.number(), makesBid: chance, takesTrick: chance });

/** What the player knew as they were to choose a tile. They sit at seat 0, and the seats go on to the left. */
export const positionSchema = decisionSchema.omit({ played: true });
export type Position = z.infer<typeof positionSchema>;

export const puzzleSchema = z
  .strictObject({
    /** Of the position alone: the same one, found twice, is one puzzle. */
    id: z.string().regex(/^[0-9a-f]{16}$/u),
    decision: positionSchema,
    /** The answer, from here on. What each of the decision's `legal` moves brings, in that order; */
    options: z.array(prospectSchema),
    /** which of them is best, */
    best: count,
    /** and why each other is worse: at most two reasons, and none for the best. */
    reasons: z.array(z.array(reasonSchema).max(2))
  })
  .refine(({ decision: { legal }, options, reasons }) => options.length === legal.length && reasons.length === legal.length, "Something is told of each move, and of nothing else.")
  .refine(({ options, best }) => options.every(({ ahead }, move) => move === best || ahead < options[best]!.ahead), "One move is the best.")
  .refine(({ best, reasons }) => reasons.every((told, move) => told.length > 0 === (move !== best)), "Every move but the best has a reason.");
export type Puzzle = z.infer<typeof puzzleSchema>;

/** How many tiles there are to choose from. One that can be led by either of its numbers is one tile. */
export const tilesToChoose = ({ legal }: Position): number => legal.reduce<DominoTile[]>((tiles, move) => (tiles.some((one) => tileEquals(one, move.tile)) ? tiles : [...tiles, move.tile]), []).length;

/** 64 bits (FNV-1a) of what the player held, what lay on the table and what everybody had bid: all else follows from these. */
export function positionId({ hand, table, bids }: Position): string {
  const text = [bids.join(""), hand.map(digits).sort().join(""), ...table.map(({ seat, tile, declaredNumber }) => `${seat}${digits(tile)}${declaredNumber ?? ""}`)].join(" ");
  const hash = [...text].reduce((sum, letter) => BigInt.asUintN(64, (sum ^ BigInt(letter.codePointAt(0)!)) * 0x100000001b3n), 0xcbf29ce484222325n);
  return hash.toString(16).padStart(16, "0");
}
