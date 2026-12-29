import { TEAM_CONFIG, type MyTeam, type PublicKey, type social, type TeamBehindLink, type TeamList, type TeamToJoin } from "@domino-poker/shared";

/**
 * What the page of Teams shows: one state, made of all the server has said to the player. A screen switches on `role`
 * and on the words inside it, and never puts two answers together itself. Who may do what is the server's word alone.
 */
export type TeamState =
  /** The server has not answered yet, or does not. */
  | { readonly role: "asking" | "failed" }
  | Guest
  | Outside
  | Member
  | Leader;

export interface Guest {
  readonly role: "guest";
  /** `null`: they came without a leader's link. */
  readonly link: Linked | null;
}

/** An account that is in no team. */
export interface Outside extends Pick<As<"none">, "role" | "ended" | "refusedBy"> {
  /** `null`: they came without a leader's link. */
  readonly link: Linked | null;
  /** The teams whose answer they wait for. That of the link is not here. */
  readonly asked: readonly Offer[];
  readonly list: "asking" | "failed" | Listed;
}

/** The team a leader's link leads to. `gone`: there is none (any more). */
export type Linked = "asking" | "failed" | "gone" | Offer;

export interface Listed {
  /** Those one can ask besides: neither that of the link nor one that was asked. */
  readonly teams: readonly Offer[];
  /** Why the server names no team at all: nobody has founded one, or none has a place. `null`: it names some. */
  readonly empty: "noneYet" | "noPlace" | null;
  /** So many days until the player can ask another team than the one they left. `null`: now. */
  readonly waits: number | null;
}

/** A team one is not in, and the one thing its row or its page says beside it. */
export type Offer = TeamToJoin & Standing;
type Standing =
  /** `asked`: the player waits for its answer, and can take that back. `asleep`: nobody would answer, else one could ask. */
  | { readonly standing: "free" | "asked" | "full" | "asleep" }
  /** So many days until the player can ask it. */
  | { readonly standing: "waits"; readonly days: number };

type As<Role extends MyTeam["role"]> = Extract<MyTeam, { readonly role: Role }>;
type InTeam = As<"member" | "leader">;

/** What the page adds to a team one is in, or says in other words than the server. */
interface Within<Mate> {
  /** Those who are here first, then whoever was here last. */
  readonly members: readonly (Mate & Known)[];
  readonly online: number;
  readonly requests: readonly (InTeam["requests"][number] & { readonly isMine: boolean })[];
  readonly closes: Closing | null;
  /** The team whose leader's link they came by, when it is not their own. */
  readonly otherTeam: TeamToJoin | null;
}

/** What the page adds to a member. */
interface Known {
  readonly isMe: boolean;
  /** Their place among those who are in the team now, by when they joined: 0 is the first. */
  readonly joined: number;
  readonly seen: Seen;
  /** What whoever looks can do about them, or about themselves. */
  readonly deeds: readonly MemberDeed[];
}

/** When a member was here last, in days by the calendar. */
export type Seen =
  | { readonly when: "online" }
  | { readonly when: "today" }
  /** Whoever was never seen since the server writes that down. */
  | { readonly when: "unknown" }
  /** `late`: the team begins to wonder. `gone`: so long that the leader is offered to remove them. */
  | { readonly when: "days"; readonly days: number; readonly tone: "fine" | "late" | "gone" };

/** Coins out of the bank, the lead, or an end to it; `leave` is one's own. */
export type MemberDeed = "give" | "leader" | "remove" | "leave";

type Own<Role extends InTeam["role"], May> = Omit<As<Role>, keyof Within<never> | "may"> & Within<As<Role>["members"][number]> & { readonly may: May };
export type Member = Own<"member", Pick<As<"member">["may"], "request">>;
export type Leader = Own<"leader", Pick<As<"leader">["may"], "pay" | "disband">>;

/** The team is disbanded. */
export type Closing = NonNullable<InTeam["closes"]> & {
  /** Days by the calendar; 0: today. */
  readonly days: number;
  /** The one way in which this player can stop it. A leader who could save the team too takes it back: then nobody has to leave. */
  readonly way: "takeBack" | "save" | null;
};

/** What the server has said of something. `hasFailed`: it did not answer the last question. */
export interface Heard<Said> {
  readonly said: Said | null;
  readonly hasFailed: boolean;
}

export interface AllHeard {
  readonly mine: Heard<MyTeam>;
  readonly list: Heard<TeamList>;
  /** `null`: there is no link. */
  readonly link: Heard<TeamBehindLink> | null;
}

/** `me`: `null` is a guest; `undefined`: nobody knows yet who looks. `now`: the days are counted from it. */
export function teamState(me: PublicKey | null | undefined, { mine, list, link }: AllHeard, now: number): TeamState {
  if (me === undefined) return { role: "asking" };
  if (me === null) return { role: "guest", link: linked(link, NONE_ASKED, now) };
  if (mine.said === null) return { role: unheard(mine) };
  return mine.said.role === "none" ? outside(mine.said, list, link, now) : inside(mine.said, me, link, now);
}

const unheard = ({ hasFailed }: Heard<unknown>): "asking" | "failed" => (hasFailed ? "failed" : "asking");

/** The teams that were asked, by their ids. */
type Asked = ReadonlySet<string>;
const NONE_ASKED: Asked = new Set();

function outside({ applied, ...mine }: As<"none">, list: Heard<TeamList>, link: AllHeard["link"], now: number): Outside {
  const asked = new Set(applied.map(({ teamId }) => teamId));
  const front = linked(link, asked, now);
  const isInFront = ({ teamId }: TeamToJoin): boolean => front !== null && typeof front === "object" && front.teamId === teamId;
  return {
    ...mine,
    link: front,
    asked: applied.filter((team) => !isInFront(team)).map((team) => offer(team, asked, now)),
    list: list.said === null ? unheard(list) : listed(list.said, (team) => isInFront(team) || asked.has(team.teamId), now)
  };
}

function linked(link: AllHeard["link"], asked: Asked, now: number): Linked | null {
  if (link === null) return null;
  if (link.said === null) return unheard(link);
  return link.said.team === null ? "gone" : offer(link.said.team, asked, now);
}

/** `isShown`: the team stands elsewhere on the page. */
function listed({ teams, isAnyTeam, joinAnotherFrom }: TeamList, isShown: (team: TeamToJoin) => boolean, now: number): Listed {
  return {
    teams: teams.filter((team) => !isShown(team)).map((team) => offer(team, NONE_ASKED, now)),
    // Of the server's own list: one that is empty only because its teams stand elsewhere has nothing to say.
    empty: teams.length > 0 ? null : isAnyTeam ? "noPlace" : "noneYet",
    waits: joinAnotherFrom !== null && joinAnotherFrom > now ? daysToWait(joinAnotherFrom, now) : null
  };
}

const offer = (team: TeamToJoin, asked: Asked, now: number): Offer => ({ ...team, ...standingOf(team, asked, now) });

function standingOf({ teamId, members, applyFrom, isAwake }: TeamToJoin, asked: Asked, now: number): Standing {
  if (asked.has(teamId)) return { standing: "asked" };
  if (members >= TEAM_CONFIG.maxMembers) return { standing: "full" };
  if (applyFrom !== null && applyFrom > now) return { standing: "waits", days: daysToWait(applyFrom, now) };
  return { standing: isAwake ? "free" : "asleep" };
}

function inside(mine: InTeam, me: PublicKey, link: AllHeard["link"], now: number): Member | Leader {
  const linkedTo = link?.said?.team ?? null;
  const all = {
    online: mine.members.filter(({ presence }) => presence.online).length,
    requests: mine.requests.map((request) => ({ ...request, isMine: request.player.u === me })),
    closes: closing(mine, now),
    otherTeam: linkedTo === null || linkedTo.teamId === mine.teamId ? null : linkedTo
  };
  const known = <Mate extends InTeam["members"][number]>(mates: readonly Mate[], can: (mate: Mate, isMe: boolean) => readonly MemberDeed[]) =>
    mates
      .map((mate, joined) => {
        const isMe = mate.player.u === me;
        return { ...mate, isMe, joined, seen: seenAt(mate.presence, now), deeds: can(mate, isMe) };
      })
      .sort((one, other) => daysAway(one.seen) - daysAway(other.seen));
  if (mine.role === "member") return { ...mine, ...all, members: known(mine.members, (_mate, isMe) => (isMe ? ["leave"] : [])), may: { request: mine.may.request } };
  const { pay, disband } = mine.may;
  // An empty bank has nothing to give.
  const canGive = pay && mine.bank > 0;
  return { ...mine, ...all, members: known(mine.members, (mate, isMe) => leadersDeeds(mate, isMe, canGive)), may: { pay, disband } };
}

function leadersDeeds({ canLead, removal }: As<"leader">["members"][number], isMe: boolean, canGive: boolean): readonly MemberDeed[] {
  const can: Readonly<Record<MemberDeed, boolean>> = { give: canGive, leader: canLead, remove: removal !== null, leave: isMe };
  return (["give", "leader", "remove", "leave"] as const).filter((deed) => can[deed]);
}

function seenAt(presence: InTeam["members"][number]["presence"], now: number): Seen {
  if (presence.online) return { when: "online" };
  if (presence.seenAt === null) return { when: "unknown" };
  const days = -daysUntil(presence.seenAt, now);
  return days <= 0 ? { when: "today" } : { when: "days", days, tone: toneOf(days) };
}

const toneOf = (days: number): "fine" | "late" | "gone" => (days >= TEAM_CONFIG.awayDays ? "gone" : days >= TEAM_CONFIG.warnDays ? "late" : "fine");

/** To put members in order. Of whom nothing is known, comes last. */
const daysAway = (seen: Seen): number => (seen.when === "days" ? seen.days : { online: -1, today: 0, unknown: Number.MAX_VALUE }[seen.when]);

function closing(mine: InTeam, now: number): Closing | null {
  if (mine.closes === null) return null;
  return { ...mine.closes, days: Math.max(0, daysUntil(mine.closes.at, now)), way: wayToStop(mine) };
}

function wayToStop(mine: InTeam): Closing["way"] {
  if (mine.role === "leader" && mine.may.takeBack) return "takeBack";
  return mine.may.save ? "save" : null;
}

const DAY_MS = 86_400_000;
const midnightBefore = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
/** By the calendar of who looks: tomorrow is one, whatever the hour. A day on which the clocks are changed is one too. */
const daysUntil = (at: number, now: number): number => Math.round((midnightBefore(at) - midnightBefore(now)) / DAY_MS);
/** Whoever has hours left to wait today reads of one day. */
const daysToWait = (from: number, now: number): number => Math.max(1, daysUntil(from, now));

/** Whether what `message` tells makes the server's last answer, `mine`, old. */
export function isTeamNews(message: social.ServerMessage, mine: MyTeam | null): boolean {
  switch (message.type) {
    // A line that opens again has missed what was told meanwhile.
    case "SOCIAL_STATE":
    case "SOCIAL_TEAM_CHANGED":
    case "SOCIAL_TEAM_REQUEST":
      return true;
    // Whatever stands in the chat and was not written there has changed the team.
    case "SOCIAL_TEAM_LINE":
      return message.line.kind !== "text";
    case "SOCIAL_PRESENCE":
      return message.changes.some((person) => hasComeOrGone(person, mine));
    default:
      return false;
  }
}

/**
 * A member is not where the answer has them. Where they sit is not in it; but whoever has not played today and is at no table
 * now may have just finished a game at one.
 */
function hasComeOrGone(person: social.PersonState, mine: MyTeam | null): boolean {
  if (mine === null || mine.role === "none") return false;
  const isAtNoTable = person.online && person.place === null;
  return mine.members.some(({ player, presence, playedToday }) => player.u === person.u && (presence.online !== person.online || (isAtNoTable && playedToday === false)));
}
