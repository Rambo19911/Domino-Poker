import type { PublicKey, social } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import { formatInstant } from "../text/format";
import { bonusAt, type RingBonus } from "./bonuses";
import { levelWords } from "./newLevel";
import type { TeamTexts } from "./texts";

type LineOf<Kind extends social.TeamLineKind> = Extract<social.TeamLine, { readonly kind: Kind }>;
type Says<Kind extends social.TeamLineKind> = (line: LineOf<Kind>, t: TeamTexts, locale: Locale) => string;

/** What each kind of event says. `null`: it is somebody's words, or a kind this page does not know. The compiler asks for the words of a new one. */
const EVENTS: { readonly [Kind in social.TeamLineKind]: Says<Kind> | null } = {
  text: null,
  request: null,
  unknown: null,
  created: ({ player: { name } }, t) => t("eventCreated", { name }),
  joined: ({ player: { name } }, t) => t("eventJoined", { name }),
  left: ({ player: { name } }, t) => t("eventLeft", { name }),
  removed: ({ player: { name } }, t) => t("eventRemoved", { name }),
  leader: ({ player: { name }, by }, t) => (by === null ? t("eventNewLeader", { name }) : t("eventMadeLeader", { name, by: by.name })),
  granted: ({ player: { name }, by, amount: coins }, t) => (by === null ? t("eventTook", { name, coins }) : t("eventGave", { name, by: by.name, coins })),
  gaveEach: ({ by, amount: coins }, t) => t("eventGaveEach", { by: by.name, coins }),
  declined: ({ player: { name }, amount: coins }, t) => t("eventDeclined", { name, coins }),
  deposit: ({ player: { name }, amount: coins }, t) => t("eventDeposit", { name, coins }),
  invested: ({ player: { name }, amount: coins }, t) => t("eventInvested", { name, coins }),
  level: ({ level }, t) => levelWords(t, level),
  disband: ({ player: { name }, closesAt }, t, locale) => t("eventDisband", { name, when: formatInstant(locale, closesAt, "full") }),
  kept: ({ player: { name }, saved }, t) => t(saved ? "eventKept" : "eventDisbandOff", { name }),
  renamed: (_line, t) => t("eventChanged")
};

/** What has happened, in the reader's own language: the line tells of it in numbers. `null`: it is no event, or one this page does not know. */
export function eventWords(t: TeamTexts, locale: Locale, line: social.TeamLine): string | null {
  const says = EVENTS[line.kind] as Says<typeof line.kind> | null;
  return says === null ? null : says(line as never, t, locale);
}

/** What the crystal has opened with the level a line tells of: such a line has a picture, and `openedWords`. */
export const openedBy = (line: social.TeamLine): RingBonus | undefined => (line.kind === "level" ? bonusAt(line.level) : undefined);

/** The level first, then what all have now, and then to whom that is said. */
export const openedWords = (t: TeamTexts, { bonus }: RingBonus, team: string): readonly [level: string, opened: string, team: string] => [t("eventLevelBonus", { level: bonus.level }), t("eventBonus", { bonus: bonus.name }), t("congratulations", { team })];

/** Written or done by the reader, or about them: the server does not count such a line as unread either. `me`: undefined when nobody knows who that is. */
export function isOwnLine(line: social.TeamLine, me: PublicKey | undefined): boolean {
  const people = ["author" in line ? line.author : null, "player" in line ? line.player : null, "by" in line ? line.by : null];
  return me !== undefined && people.some((person) => person?.u === me);
}
