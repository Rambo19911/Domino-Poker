import { GAME_LANGUAGES, type VisitReport } from "@domino-poker/shared";

import type { CountryResolver } from "../admin/CountryResolver.js";
import { classifyPlatform } from "../admin/platform.js";
import type { VisitCount } from "../storage/VisitStore.js";
import { utcDayKey } from "../time/utcDay.js";

/** What the request itself says of its sender. Read here, and kept nowhere. */
export interface Sender {
  readonly ip: string;
  readonly userAgent: string | undefined;
  readonly acceptLanguage: string | undefined;
}

/** Search engines, link previews, tools. CUBOT is a phone. */
const ROBOT = /(?<!cu)bot\b|crawl|spider|slurp|headless|lighthouse|preview|curl|wget|python|axios|node/iu;

/** A report as a number to add one to; `null` for a robot, which is no visitor. */
export function visitCountOf(report: VisitReport, sender: Sender, countries: CountryResolver, now: number): VisitCount | null {
  const { ip, userAgent, acceptLanguage } = sender;
  if (userAgent === undefined || ROBOT.test(userAgent)) return null;
  return {
    day: utcDayKey(now),
    country: countries.resolve(ip),
    language: firstLanguage(acceptLanguage),
    platform: classifyPlatform(userAgent),
    report
  };
}

/** Browsers name Norwegian by its two written forms. */
const NORWEGIAN = new Set(["nb", "nn"]);

/** The language a browser asks for first: one of the game's, or `other`. */
function firstLanguage(header: string | undefined): string {
  const asked = header?.split(/[,;-]/u)[0]?.trim().toLowerCase() ?? "";
  const language = NORWEGIAN.has(asked) ? "no" : asked;
  return (GAME_LANGUAGES as readonly string[]).includes(language) ? language : "other";
}
