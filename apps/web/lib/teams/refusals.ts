import { TEAM_CONFIG } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { TeamsMessages } from "../locales/teams/types";
import { formatInstant } from "../text/format";
import type { TextParams } from "../text/translate";
import type { Deed, Refused } from "./teamsApi";
import { teamTexts } from "./texts";
import type { NotDone } from "./useDeeds";

/** A text without a number of days or the like. */
type Key = { readonly [Name in keyof TeamsMessages]: TeamsMessages[Name] extends string ? Name : never }[keyof TeamsMessages];
/** A deed, or words for the chat. */
type Pressed = Deed | "chat";
/** Where a word of the server means something else by what was pressed. `otherwise`: for all that is not named. */
type ByDeed = Partial<Readonly<Record<Pressed, Key>>> & { readonly otherwise: Key };

/** What each word of the server says to the player, for every window of Teams. The compiler asks for the words of a new one. */
const SAYS: { readonly [Why in Refused["error"]]: Key | ByDeed } = {
  // The account itself is not there any more.
  gone: {
    apply: "linkTeamGone",
    "apply/cancel": "refusedApplication",
    "applications/answer": "refusedApplication",
    "request/cancel": "refusedGone",
    decline: "refusedGone",
    grant: "refusedGone",
    otherwise: "logInAgain"
  },
  not_member: { leader: "refusedLeft", remove: "refusedLeft", give: "refusedLeft", otherwise: "refusedNotMember" },
  not_leader: "refusedNotLeader",
  in_team: { "applications/answer": "refusedTheyInTeam", otherwise: "refusedInTeam" },
  waits: { "applications/answer": "refusedTheyWait", otherwise: "refusedYouWait" },
  full: { "applications/answer": "refusedFull", otherwise: "linkTeamFull" },
  yourself: "refusedYourself",
  away: "refusedAway",
  too_late: "refusedTooLate",
  not_disbanding: "refusedNotClosing",
  not_yours: "refusedNotYours",

  name_too_short: "lettersFromTo",
  name_too_long: "lettersFromTo",
  name_sign: "nameSign",
  name_two_alphabets: "nameTwoAlphabets",
  name_not_allowed: "refusedNameNotAllowed",
  name_taken: "refusedNameTaken",
  tag_too_short: "lettersFromTo",
  tag_too_long: "lettersFromTo",
  tag_sign: "tagSign",
  tag_two_alphabets: "nameTwoAlphabets",
  tag_not_allowed: "refusedNameNotAllowed",
  tag_taken: "refusedTagTaken",

  insufficient_coins: "refusedCoins",
  insufficient_bank: "refusedBank",
  finished: "refusedFinished",
  not_ready: "notYet",
  wallet_full: "refusedWalletFull",
  payouts_wait: "payoutsWait",
  more_than_asked: "refusedMoreThanAsked",
  one_request: "refusedOneRequest",
  invalid_reason: "refusedReason",
  switched_off: { grant: "payoutsPaused", give: "payoutsPaused", invest: "investPaused", otherwise: "teamsOff" },

  signedOut: "logInAgain",
  tooFast: "tooFast",
  noConnection: "noConnection",
  failed: "failed"
};

/** What a sentence says that the server's word does not bring. */
export interface About {
  /** Whom the press was about: the applicant, or the member. */
  readonly name?: string;
  /** As the team has it now. After such a refusal the page asks anew, so it comes a moment later. */
  readonly payoutsFrom?: number | null;
}

/** Why the server did not do what was pressed, in the player's words. To be made as it is shown, for `about` may come later than the refusal. */
export function refusalText(locale: Locale, deed: Pressed, refused: Refused, about: About = {}): string {
  const says = SAYS[refused.error];
  const key = typeof says === "string" ? says : (says[deed] ?? says.otherwise);
  const params = { ...paramsOf(refused), ...(about.name === undefined ? {} : { name: about.name }) };
  return key === "payoutsWait" ? nothingOutText(locale, about.payoutsFrom ?? null) : teamTexts(locale)(key, params);
}

/** That the bank gives nothing out now: until when, or `null` as long as nobody has said so. */
export const nothingOutText = (locale: Locale, payoutsFrom: number | null): string =>
  payoutsFrom === null ? teamTexts(locale)("payoutsPaused") : teamTexts(locale)("payoutsWait", { when: formatInstant(locale, payoutsFrom, "full") });

/** The same of the last press of a window or a list. One that was about nobody alone names nobody: whom it could not be done for the server says. */
export const notDoneText = (locale: Locale, { deed, refused, about }: NotDone, payoutsFrom: number | null): string =>
  refusalText(locale, deed, refused, { payoutsFrom, ...(about === "" ? {} : { name: about }) });

function paramsOf(refused: Refused): TextParams {
  if (refused.error === "wallet_full") return { name: refused.walletFull.name, coins: refused.walletFull.room };
  return refused.error.startsWith("tag_") ? TEAM_CONFIG.tagLength : TEAM_CONFIG.nameLength;
}
