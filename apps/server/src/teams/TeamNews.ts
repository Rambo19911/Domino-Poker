import type { PublicKey, social } from "@domino-poker/shared";
import { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import type { SocialHub } from "../social/SocialHub.js";
import type { ChatNews, TeamChatStore, ToldLine } from "../storage/TeamChatStore.js";
import type { Hearer, TeamStore } from "../storage/TeamStore.js";
import { noticeFor } from "./noticeFor.js";
import type { WornCrests } from "./WornCrests.js";

const ids = z.array(z.string()).readonly().optional();

/**
 * What a deed has changed: only where to look. What is told is read from the database then, by each server for the pages that
 * are open at it, so these are never anybody's words, and no harm is done by telling it twice.
 */
export const happenedSchema = z.object({
  /** The team with new lines, other members, another leader, or something else that waits for the leader. */
  teamId: z.string().optional(),
  /** Who has become a member or is none any more. */
  moved: ids,
  /** Requests for coins that wait no more. The end of one that ends because its member is out of the team need not be named. */
  ended: ids,
  /** Who has just asked to be let in. */
  applicant: z.string().optional(),
  /** Whom a team has answered, or who has read that on one of their devices. They are in no team, or need not be. */
  outside: ids,
  /** The crystal has paid into the bank. No line of the chat tells that. */
  isPaid: z.boolean().optional(),
  /** Somebody has said something, or read it: nothing else is new in the team. */
  isTalk: z.boolean().optional()
});
export type Happened = z.output<typeof happenedSchema>;

/** The way to the other servers on the same database. */
export interface TeamWire {
  /** Nobody waits for it, and it never throws. */
  send(what: Happened): void;
  /** `hear` gets what the others send. `lost`: some of it may have gone by unheard. */
  start(hear: (what: Happened) => void, lost: () => void): void;
  stop(): Promise<void>;
}

export interface TeamNewsOptions {
  readonly teams: Pick<TeamStore, "hearers" | "hearer" | "applicants">;
  readonly chat: Pick<TeamChatStore, "news">;
  readonly hub: Pick<SocialHub, "isOnline" | "toUser" | "circleChanged">;
  /** What the players wear of their team: looked at before anybody is told, so that a page that asks then sees the new one. */
  readonly worn: Pick<WornCrests, "look">;
  /** Without it there is one server. */
  readonly wire?: TeamWire | undefined;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

const LOOKING = "looking what crest is worn";

type Message = social.ServerMessage;
const NOTHING_WAITS: social.TeamUnread = { team: 0, teamRequests: 0 };

/**
 * Tells the pages of a team's members what is new in it: each only what concerns them, with the numbers that wait for them.
 *
 * Who is told is read from the database each time, together with the number of the last line there was at that moment, and
 * no later line is told by it. So whoever is out of the team never hears of anything that was said after, whichever server
 * put them out. What is remembered here is what the pages of each account that is online were told last; the rest is news.
 */
export class TeamNews {
  /** Everybody online, by the account: in which team they are, and `lastSeq` and all else as they were told it. `null`: in none. */
  private readonly told = new Map<string, Hearer | null>();
  /** Teams that are looked at soon in any case. */
  private readonly due = new Set<string>();
  /** Done when everything is that was begun so far. One after another, for the number that is told last has to be the newest. */
  private last: Promise<unknown> = Promise.resolve();
  private isStopped = false;

  constructor(private readonly options: TeamNewsOptions) {
    options.wire?.start(
      (what) => this.hear(what),
      () => {
        this.later(LOOKING, () => options.worn.look());
        new Set([...this.told.values()].map((one) => one?.teamId)).forEach((teamId) => teamId !== undefined && this.hear({ teamId }));
      }
    );
  }

  /** To be called when the change is in the database. Nobody waits for the telling, and it does no harm when there is nothing to tell. */
  tell(what: Happened): void {
    if (this.isStopped) return;
    this.options.wire?.send(what);
    this.hear(what);
  }

  /** What waits for an account that has just come. Whatever happens in its team from then on, it is told. Asked again in the same stay, it is what was told last. */
  comes(userId: string): Promise<social.TeamUnread> {
    return this.inTurn(async () => {
      const known = this.told.get(userId);
      const member = known === undefined ? await this.options.teams.hearer(userId, this.options.clock()) : known;
      if (this.options.hub.isOnline(userId)) this.told.set(userId, member ?? null);
      return member?.unread ?? NOTHING_WAITS;
    });
  }

  goes(userId: string): void {
    this.told.delete(userId);
  }

  /** `deed` in its turn; if it fails, the log says so. */
  later(what: string, deed: () => Promise<void>): void {
    if (this.isStopped) return;
    this.inTurn(deed).catch((error: unknown) => this.options.log(`[teams] ${what} failed (${failureKind(error)})`));
  }

  /** Resolves when all that has happened so far is told. */
  async settled(): Promise<void> {
    let last: unknown;
    while (last !== this.last) {
      last = this.last;
      await last;
    }
  }

  /** Nothing asks the database any more once it resolves. */
  async stop(): Promise<void> {
    this.isStopped = true;
    await Promise.all([this.settled(), this.options.wire?.stop()]);
  }

  private inTurn<T>(deed: () => Promise<T>): Promise<T> {
    const done = this.last.then(deed);
    this.last = done.catch(() => undefined);
    return done;
  }

  private hear(what: Happened): void {
    const { teamId, moved = [], outside = [], isTalk = false } = what;
    const { hub, worn } = this.options;
    moved.forEach((userId) => hub.circleChanged(userId));
    // Before what follows can be left out: a look that is under way may have asked before this deed.
    if (teamId !== undefined && !isTalk) this.later(LOOKING, () => worn.look(teamId));
    if (teamId !== undefined && isTeamAlone(what)) {
      if (this.due.has(teamId)) return;
      this.due.add(teamId);
    }
    this.later("telling what is new in a team", async () => {
      if (teamId !== undefined) await this.tellTeam(teamId, what);
      outside.forEach((userId) => hub.toUser(userId, changed("self", this.told.get(userId)?.unread ?? NOTHING_WAITS)));
    });
  }

  private async tellTeam(teamId: string, { moved = [], ended = [], applicant, isPaid = false }: Happened): Promise<void> {
    this.due.delete(teamId);
    if (this.told.size === 0) return;
    const { teams, hub, clock } = this.options;
    const members = await teams.hearers(teamId, clock());
    const here = members.filter(({ userId }) => this.told.has(userId)).map((member) => ({ member, before: this.before(member) }));
    const out = this.outOf(teamId, members);
    if (here.length + out.length === 0) return;

    const news = await this.newsOf(teamId, Math.min(...[...here.map(({ before }) => before), ...out].map(({ lastSeq }) => lastSeq)), members[0]?.lastSeq, ended);
    const person = applicant === undefined ? undefined : await this.whoAsks(teamId, applicant);
    here.forEach(({ member, before }) => this.send(member.userId, member, toMember(member, before, news, person, isPaid)));
    out.forEach((one) => this.send(one.userId, null, toWhoIsOut(one, news, members[0]?.backLevel)));
    const movedHere = [...here.filter(({ before }) => before.isNew).map(({ member }) => member), ...out];
    movedHere.filter(({ userId }) => !moved.includes(userId)).forEach(({ userId }) => hub.circleChanged(userId));
  }

  /** `messages` to an account that has not gone meanwhile, and what its pages know after them. */
  private send(userId: string, now: Hearer | null, messages: readonly Message[]): void {
    if (!this.told.has(userId)) return;
    this.told.set(userId, now);
    messages.forEach((message) => this.options.hub.toUser(userId, message));
  }

  /** Whose pages still believe that they are in the team. */
  private outOf(teamId: string, members: readonly Hearer[]): readonly Hearer[] {
    const ids = new Set(members.map(({ userId }) => userId));
    return [...this.told.values()].filter((one): one is Hearer => one?.teamId === teamId && !ids.has(one.userId));
  }

  /** `undefined`: they do not ask any more. */
  private async whoAsks(teamId: string, applicant: string): Promise<Person | undefined> {
    const asks = (await this.options.teams.applicants(teamId, this.options.clock())).find(({ userId }) => userId === applicant);
    return asks && { u: asks.publicKey, name: asks.name, avatar: asks.avatar };
  }

  /** What the pages of a member know of the team. Who is new in it knows nothing before the line that tells of their coming. */
  private before(member: Hearer): Before {
    const known = this.told.get(member.userId);
    return known?.teamId === member.teamId ? { ...known, isNew: false } : { ...member, lastSeq: member.readSeq - 1, isNew: true };
  }

  /** `upTo`: `undefined`, if nobody is in the team any more. */
  private async newsOf(teamId: string, after: number, upTo: number | undefined, ended: readonly string[]): Promise<ChatNews> {
    if (upTo === undefined || (after >= upTo && ended.length === 0)) return { lines: [], ended: [] };
    return this.options.chat.news(teamId, { after, upTo }, ended);
  }
}

/** Nothing is told but which team it is. So it is enough to look there once, however many say it before that. */
const isTeamAlone = ({ ended, applicant, outside = [], isPaid = false }: Happened): boolean => ended === undefined && applicant === undefined && outside.length === 0 && !isPaid;

type Before = Hearer & { readonly isNew: boolean };
type Person = { readonly u: PublicKey; readonly name: string; readonly avatar: string };

const changed = (what: "self" | "applications" | "bank", unread: social.TeamUnread, applicant: Person | null = null): Message => ({ type: "SOCIAL_TEAM_CHANGED", what, applicant, unread });

const lineTo = (reader: Hearer, told: ToldLine, unread: social.TeamUnread): Message => ({ type: "SOCIAL_TEAM_LINE", line: told.line, notice: noticeFor(told, reader), unread });

/** A line alone does not make the lobby ask for the crest again; what is told for this does. */
const isPlaceNew = (member: Hearer, before: Before, fresh: readonly ToldLine[]): boolean =>
  before.isNew || before.isLeader !== member.isLeader || fresh.some(({ line }) => line.kind === "renamed");

function toMember(member: Hearer, before: Before, { lines, ended }: ChatNews, applicant: Person | undefined, isPaid: boolean): readonly Message[] {
  const { userId, isLeader, readSeq, unread } = member;
  const fresh = lines.filter(({ line }) => line.seq > before.lastSeq);
  const messages: Message[] = [
    ...fresh.map((told) => lineTo(member, told, unread)),
    ...ended.flatMap((request) => endOf(request, userId, unread))
  ];
  if (isPlaceNew(member, before, fresh)) messages.push(changed("self", unread));
  if (isLeader && applicant !== undefined) messages.push(changed("applications", unread, applicant));
  if (isPaid) messages.push(changed("bank", unread));
  if (before.readSeq !== readSeq) messages.push({ type: "SOCIAL_TEAM_READ", seq: readSeq, unread });
  // Somebody asks no more to be let in: no line tells that.
  if (messages.length === 0 && before.unread.teamRequests !== unread.teamRequests) messages.push(changed("applications", unread));
  return [...messages, ...boxesOf(before, member.backLevel)];
}

/** To whom the crystal may have given something back since they were told last: whether a box is there their pages ask by themselves. */
const boxesOf = (before: Hearer, backLevel: number | undefined): readonly Message[] => (before.backLevel === backLevel ? [] : [{ type: "SOCIAL_PARCEL" }]);

/** Their own removal is the last line they hear. `backLevel`: that of the team now; `undefined`, if nobody is in it to say so. */
const toWhoIsOut = (one: Hearer, { lines }: ChatNews, backLevel: number | undefined): readonly Message[] => [
  ...lines.filter(({ line, authorId }) => line.kind === "removed" && authorId === one.userId && line.seq > one.lastSeq).map((told) => lineTo(one, told, NOTHING_WAITS)),
  changed("self", NOTHING_WAITS),
  ...boxesOf(one, backLevel)
];

/** The end of a request, for `reader`. A yes or a no is a line of the chat too, and has its notice there. */
function endOf({ requestId, state, granted, answer, askerId }: ChatNews["ended"][number], reader: string, unread: social.TeamUnread): readonly Message[] {
  const about = { type: "SOCIAL_TEAM_REQUEST", requestId, unread } as const;
  const isAsker = askerId === reader;
  switch (state) {
    case "approved":
      return [{ ...about, state, granted: granted!, notice: false }];
    case "declined":
      return [{ ...about, state, answer: isAsker ? answer : null, notice: false }];
    case "expired":
      return [{ ...about, state, notice: isAsker }];
    case "cancelled":
      return [{ ...about, state, notice: false }];
    case "open":
      return [];
  }
}
