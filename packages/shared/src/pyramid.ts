import { createTile, tileKey, type DominoTile } from "@domino-poker/core";
import { z } from "zod";

import type { PublicKey } from "./avatarCatalog.js";
import type { ListLook } from "./loadout.js";

/** One player in the list of a day's pyramid, as everyone may see it. */
export interface PyramidRow {
  /** From 1. */
  readonly place: number;
  readonly publicKey: PublicKey;
  readonly username: string;
  /** As `publicAvatarKey` makes it. */
  readonly avatar: string;
  /** What the player wears; missing when it could not be read. */
  readonly loadout?: ListLook | undefined;
  /** How often a tile was put into a pocket. */
  readonly parks: number;
  /** From the first look at the deal to the cleared pyramid, by the server's clock. */
  readonly timeMs: number;
}

/** A day's pyramid as the one who asks may see it: the answer to `GET /daily/pyramid` and `POST /daily/pyramid/open`. */
export interface PyramidDay {
  /** `yyyymmdd`, UTC. */
  readonly day: string;
  /** The fewest parks it can be cleared with. */
  readonly par: number;
  readonly pockets: 2;
  readonly serverNow: number;
  /** The midnight at which the day is over. */
  readonly endsAt: number;
  /** As `pyramidDealText` writes it. Only for who has opened it. */
  readonly deal?: string;
  /** `null`: a guest, or an account that has not opened it. */
  readonly run:
    | null
    | { readonly status: "open"; readonly startedAt: number }
    | { readonly status: "cleared"; readonly parks: number; readonly undos: number; readonly timeMs: number; readonly place: number };
  /** The first ten. */
  readonly top: readonly PyramidRow[];
  /** The player's own row, when they have cleared it and are not in `top`. */
  readonly me: PyramidRow | null;
}

/** The body of `POST /daily/pyramid/finish`. A move is as `moveText` of the core writes it; no game is longer than 41. */
export const pyramidFinishSchema = z.object({
  day: z.string().regex(/^\d{8}$/),
  moves: z.array(z.string().regex(/^([tp]\d{1,2}|m\d{1,2}\+\d{1,2})$/)).max(41),
  undos: z.number().int().min(0).max(9_999)
});

export type PyramidFinish = z.infer<typeof pyramidFinishSchema>;

/** The answer to `POST /daily/pyramid/finish`: the day that was sent, and what this call paid. Sent again, the first result and no coins. */
export interface PyramidFinished {
  readonly day: PyramidDay;
  readonly coins: number;
  readonly balance: number;
}

/** Why a finish was refused, as `error` says it. */
export type PyramidRefusal = "not_opened" | "day_over" | "wrong_move" | "not_cleared";

/** A deal as it is kept and sent: 28 tile keys by position, joined by spaces. */
export function pyramidDealText(deal: readonly DominoTile[]): string {
  return deal.map(tileKey).join(" ");
}

/** Reads what `pyramidDealText` wrote. */
export function readPyramidDeal(text: string): DominoTile[] {
  return text.split(" ").map((key) => {
    const [side1, side2] = key.split("-").map(Number);
    return createTile(side1 ?? NaN, side2 ?? NaN);
  });
}
