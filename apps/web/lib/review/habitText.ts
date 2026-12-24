import type { ShopMessages } from "../locales/shop/types";
import type { Habit } from "./habits";

interface HabitText {
  readonly name: keyof ShopMessages;
  readonly advice: keyof ShopMessages;
}

const TEXTS: Readonly<Record<Habit["kind"], HabitText>> = {
  bidLow: { name: "habitBidLow", advice: "adviceBidLow" },
  bidHigh: { name: "habitBidHigh", advice: "adviceBidHigh" },
  otherNumber: { name: "habitOtherNumber", advice: "adviceOtherNumber" },
  trumpWasted: { name: "habitTrumpWasted", advice: "adviceTrumpWasted" },
  aceNotLed: { name: "habitAceNotLed", advice: "adviceAceNotLed" },
  aceLedInVain: { name: "habitAceInVain", advice: "adviceAceInVain" },
  freeTrickMissed: { name: "habitFreeMissed", advice: "adviceFreeMissed" },
  neededTrickMissed: { name: "habitNeededMissed", advice: "adviceNeededMissed" },
  extraTrickTaken: { name: "habitExtraTrick", advice: "adviceExtraTrick" },
  dangerousTileKept: { name: "habitDangerKept", advice: "adviceDangerKept" },
  opponentHelped: { name: "habitHelped", advice: "adviceHelped" },
  easyToBeat: { name: "habitEasyToBeat", advice: "adviceEasyToBeat" },
  spentTooEarly: { name: "habitTooEarly", advice: "adviceTooEarly" }
};

/** What a habit is called, and what to do about it. */
export const habitText = (kind: Habit["kind"]): HabitText => TEXTS[kind];
