"use client";

import { tileEquals, tileLabel, type DominoTile, type RevealedTile } from "@domino-poker/core";
import { crestSetting, crystalBonus, type PublicLoadout } from "@domino-poker/shared";
import { useState } from "react";

import type { Locale } from "../i18n";
import { useNewsWords } from "../notices/useNewsWords";
import { has } from "../slam/strike";
import type { TeamNewsTexts } from "../teams/newsTexts";
import { eyedTiles, NO_EYE, untilStruck, type Eyed, type EyeView, type TouchedBack } from "./view";

/** What a table draws of Crystal Eye. */
export interface ShownEye {
  readonly eyed: readonly Eyed[];
  /** The back this page has pressed itself. */
  readonly touched?: TouchedBack | undefined;
  /** Its words; null while they are on their way. */
  readonly say: TeamNewsTexts | null;
  /** Somebody here has the Eye, as far as anybody can tell: what it is drawn with has to be at hand. */
  readonly mayCome: boolean;
}

export const NO_SHOWN_EYE: ShownEye = { eyed: [], say: null, mayCome: false };

/** What the crest of a team that has the Eye is set in. */
const EYE_SETTING = crestSetting(crystalBonus("reward.eye.crystal")!.level);

/**
 * `revealed`: the tiles Lightning has turned up, and `shown` those of them that the table shows by now. `looks`: what the
 * players wear.
 */
export function useShownEye({ eye = NO_EYE, me, revealed = [], shown, looks, touched, localeCode }: {
  readonly eye: EyeView | undefined;
  /** The seat this page belongs to; undefined for who only watches. */
  readonly me: number | undefined;
  readonly revealed: readonly RevealedTile[] | undefined;
  readonly shown: readonly RevealedTile[];
  readonly looks: readonly (PublicLoadout | undefined)[];
  readonly touched?: TouchedBack | undefined;
  readonly localeCode: string;
}): ShownEye {
  const [last, setLast] = useState(eye);
  // While the table is drawn, not after it: the tile must not be a plain back for one picture.
  const now = untilStruck(last, eye, revealed.filter((one) => !has(shown, one)));
  if (JSON.stringify(now) !== JSON.stringify(last)) setLast(now);
  const eyed = eyedTiles(now, me);
  const mayCome = eye.ownEye !== undefined || eyed.length > 0 || looks.some((look) => look?.crest?.setting === EYE_SETTING);
  return { eyed, touched, say: useNewsWords(localeCode as Locale, mayCome) ?? null, mayCome };
}

export const eyedAt = ({ eyed }: ShownEye, seat: number): readonly Eyed[] => eyed.filter((one) => one.seat === seat);

/** What the hand of another player shows of it (`OtherHand`). */
export const eyeAt = (eye: ShownEye, seat: number) => ({ eyed: eyedAt(eye, seat), say: eye.say, touched: eye.touched?.seat === seat ? eye.touched.back : undefined });

export const ownEyed = ({ eyed }: ShownEye, tile: DominoTile): Eyed | undefined => eyed.find((one) => one.tile !== null && tileEquals(one.tile, tile));

/** What is read and heard of an opened tile. `player`: whose it is; null for the reader's own. */
export function wordsOf(say: TeamNewsTexts, { tile }: Eyed, player: string | null): string {
  if (tile === null) return say("eyeOpenedOther", { name: player ?? "" });
  return player === null ? say("eyeOpenedYours", { tile: tileLabel(tile) }) : say("eyeSeen", { name: player, tile: tileLabel(tile) });
}
