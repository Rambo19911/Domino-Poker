import type { PublicKey, social } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import { levelWords } from "../teams/newLevel";
import type { TeamNewsTexts } from "../teams/newsTexts";
import { formatNumber } from "../text/format";
import type { News, Part, Sentence } from "./NoticeQueue";

export interface Reader {
  readonly t: TeamNewsTexts;
  readonly locale: Locale;
  /** The name of the team it happened in. */
  readonly team: string;
}
/** A notice in the words of whoever reads it. */
export interface Say {
  (reader: Reader): Sentence;
  /** It is about the reader (`News.isOwn`). */
  readonly isOwn?: true;
}
const own = (say: Say): Say => Object.assign((reader: Reader) => say(reader), { isOwn: true as const });

/** In a text they keep the place of what stands out there. Nobody can have them in a name. */
const [NAME, COINS] = ["\uE000", "\uE001"];
/** The marks round a name go with it. */
const PLACES = /(\S*\uE000\S*|\uE001)/u;

function sentence(text: string, name: string, coins = ""): Sentence {
  const inPlace = (part: string): Part => {
    if (part === COINS) return { is: "coins", text: coins };
    return part.includes(NAME) ? { is: "name", text: part.replace(NAME, name) } : part;
  };
  return text.split(PLACES).flatMap((part) => (part === "" ? [] : [inPlace(part)]));
}

const about = (key: "wrote" | "wantsToJoin" | "joined" | "left" | "removed" | "newLeader", name: string): Say => ({ t }) => sentence(t(key, { name: NAME }), name);
const aboutTeam = (key: "youAreIn" | "youWereRemoved" | "disbandingOff"): Say => ({ t, team }) => sentence(t(key, { team: NAME }), team);
const aboutCoins = (key: "asksFor" | "received" | "invested", amount: number, name = ""): Say => ({ t, locale }) =>
  sentence(t(key, { name: NAME, coins: COINS }), name, formatNumber(locale, amount));
const received = (amount: number): Say => own(aboutCoins("received", amount));
const aboutMe = (key: "declined" | "expired" | "youAreLeader"): Say => own(({ t }) => [t(key)]);

/** Who has written the player a letter. */
export const sayLetter = (t: TeamNewsTexts, name: string): Sentence => sentence(t("sentLetter", { name: NAME }), name);

const MANY = { teams: "newInTeams", letters: "newLetters", all: "newOfAll" } as const;
/** So many of them at once. */
export const sayMany = (t: TeamNewsTexts): News["many"] => (count, about) => t(MANY[about], { count }).split(/(\d+)/u).flatMap((part, nth) => (part === "" ? [] : [nth % 2 === 1 ? { is: "count", text: part } : part]));

type Kind = social.TeamLineKind;
type Line<K extends Kind = Kind> = { readonly [P in K]: Extract<social.TeamLine, { readonly kind: P }> }[K];

const DAY_MS = 86_400_000;
const untold = (): null => null;

/** What each line of a team's chat is told as, where the server wants it told. What somebody has written is in none of them. */
const LINES: { readonly [K in Kind]: (line: Line<K>, me: PublicKey) => Say | null } = {
  text: ({ author }) => author && about("wrote", author.name),
  joined: ({ player }, me) => (player.u === me ? own(aboutTeam("youAreIn")) : about("joined", player.name)),
  left: ({ player }) => about("left", player.name),
  removed: ({ player }, me) => (player.u === me ? own(aboutTeam("youWereRemoved")) : about("removed", player.name)),
  leader: ({ player }, me) => (player.u === me ? aboutMe("youAreLeader") : about("newLeader", player.name)),
  request: ({ player, amount }) => aboutCoins("asksFor", amount, player.name),
  granted: ({ amount }) => received(amount),
  gaveEach: ({ amount }) => received(amount),
  declined: () => aboutMe("declined"),
  invested: ({ player, amount }) => aboutCoins("invested", amount, player.name),
  level: ({ level }) => ({ t }) => [levelWords(t, level)],
  disband: ({ at, closesAt }) => ({ t, team }) => sentence(t("disbanding", { team: NAME, count: Math.round((closesAt - at) / DAY_MS) }), team),
  kept: () => aboutTeam("disbandingOff"),
  created: untold,
  deposit: untold,
  renamed: untold,
  unknown: untold
};

function sayLine<K extends Kind>(line: Line<K>, me: PublicKey): Say | null {
  const say: (line: Line<K>, me: PublicKey) => Say | null = LINES[line.kind as K];
  return say(line, me);
}

/** How a message of the social line is told `me`; `null`: it is not. The server says whether; the page only finds the words. */
export function sayOf(message: social.ServerMessage, me: PublicKey): Say | null {
  switch (message.type) {
    case "SOCIAL_TEAM_LINE":
      return message.notice ? sayLine(message.line, me) : null;
    case "SOCIAL_TEAM_REQUEST":
      return message.notice && message.state === "expired" ? aboutMe("expired") : null;
    case "SOCIAL_TEAM_CHANGED":
      return message.applicant && about("wantsToJoin", message.applicant.name);
    default:
      return null;
  }
}

/** What this does to the reader's own place: they are in the team from now on, or out of it. */
export function placeAfter(message: social.ServerMessage, me: PublicKey): "in" | "out" | "same" {
  if (message.type !== "SOCIAL_TEAM_LINE") return "same";
  const { line } = message;
  if ((line.kind !== "joined" && line.kind !== "removed") || line.player.u !== me) return "same";
  return line.kind === "joined" ? "in" : "out";
}
