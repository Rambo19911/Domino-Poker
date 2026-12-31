import { isDeepStrictEqual } from "node:util";

import { social, type PublicKey } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { LastSeen } from "./LastSeen.js";
import type { SocialLink, SocialListener } from "./SocialGateway.js";

/** What two accounts are to each other: the same from both sides, and at least one of the two. */
export interface Ties {
  readonly friend: boolean;
  /** In the same team. */
  readonly mate: boolean;
}

/** Everybody who may see an account, and whom it may see, by the account's id; without itself. */
export type Circle = ReadonlyMap<string, Ties>;

/** Letters that were not read yet, and strangers' first letters that wait for an answer. */
export type LettersUnread = Pick<social.Unread, "letters" | "requests">;

export interface SocialHubOptions {
  /** Asked once when an account comes and once for each `circleChanged`, one account at a time. */
  readonly circleOf: (userId: string) => Promise<Circle>;
  /** How many ask the account to be friends. Asked when it comes; every change after that has to come as `SOCIAL_FRIEND`. Without it nobody does. */
  readonly asksFor?: ((userId: string) => Promise<number>) | undefined;
  /** What waits for the account in its team. As `asksFor`: every change after that has to come with a message of the team. */
  readonly teamWaits?: ((userId: string) => Promise<social.TeamUnread | undefined>) | undefined;
  /** What waits for the account of its letters. Every change after that has to come by `tellOfLetters`. */
  readonly lettersWait?: ((userId: string) => Promise<LettersUnread | undefined>) | undefined;
  /** Where everybody sits who sits at a table, by the public key. Asked now and then while anybody is online; without it nobody sits. */
  readonly placesOf?: (() => ReadonlyMap<PublicKey, social.Place>) | undefined;
  /** An account has come, or has gone. Nobody waits for what is done then, and it may not throw. */
  readonly onVisit?: ((userId: string) => void) | undefined;
  readonly lastSeen: Pick<LastSeen, "now">;
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly log: (line: string) => void;
}

/** An account is still online so long after its last page went: a page that is loaded anew, a phone that looks away. */
const PATIENCE_MS = 30_000;
/** So often everybody who is there is written down as seen. */
const SEEN_EVERY_MS = 5 * 60_000;
/** So soon a circle is asked for again that the database did not give. */
const READ_AGAIN_MS = 15_000;
/** So often it is looked who has sat down or stood up. */
const PLACES_EVERY_MS = 2_000;

const NOTHING_WAITS: social.Unread = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 };

type LetterNews = Extract<social.ServerMessage, { type: "SOCIAL_LETTER" | "SOCIAL_THREAD" }>;
/** `waits`: what waits of the letters after it, which the message itself does not say. */
interface News {
  readonly message: social.ServerMessage;
  readonly waits?: LettersUnread | undefined;
}

/** An account that is online. */
interface Present {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly since: number;
  /** Its pages; none while its going is waited out. */
  readonly links: Set<SocialLink>;
  /** Those of its circle who are online. Each of them has this one in theirs: only `tie` and `leave` change it. */
  readonly circle: Map<Present, Ties>;
  /** The circle has changed and is not read anew yet: see `isSure`. */
  isCircleOld: boolean;
  /** Where it sits, as it was looked last; `null`: at no table. */
  place: social.Place | null;
  /** Those of its circle whose place it has still to be told. */
  readonly moved: Set<Present>;
  /** What waits for it, as its pages were told last: a page that comes later is told the same. */
  unread: social.Unread;
  /** News that wait until the circle is known, for the first message says who of it is online. `undefined`: it is known. */
  held: News[] | undefined;
  /** The database failed to give its circle, and is left alone with it until then. */
  askAgainAt: number;
  readonly patience: TurnTimerScheduler;
}

/**
 * Who is online, and the way to every page of an account.
 *
 * An account is online while it has a page on the social line, and for 30 s after. Its circle alone hears of it:
 * when the first page comes, when the last one is gone for good, and at which table it sits meanwhile. The hub
 * remembers only who of a circle is online too, where they sit, and the numbers of what waits for it. It asks the
 * database when an account comes and when its circle has changed, never for a message.
 */
export class SocialHub implements SocialListener {
  private readonly present = new Map<string, Present>();
  /** Whose circle is to be read, for the first time or anew. */
  private readonly toRead = new Set<Present>();
  /** How many times a circle has changed. */
  private changes = 0;
  private readonly reading: WakeLoop;
  private readonly visits: WakeLoop;
  private readonly places: WakeLoop;

  constructor(private readonly options: SocialHubOptions) {
    this.reading = startWakeLoop(() => this.readCircles(), READ_AGAIN_MS, "social");
    this.visits = startWakeLoop(() => this.writeEverybody(), SEEN_EVERY_MS, "social");
    this.places = startWakeLoop(async () => this.tellPlaces(), PLACES_EVERY_MS, "social");
  }

  connected(link: SocialLink): void {
    const one = this.present.get(link.userId) ?? this.come(link);
    one.patience.cancel();
    one.links.add(link);
    if (one.held === undefined) {
      link.send(this.stateOf(one));
    }
  }

  disconnected(link: SocialLink): void {
    const one = this.present.get(link.userId);
    if (one === undefined || !one.links.delete(link) || one.links.size > 0) {
      return;
    }
    const goneAt = this.options.clock();
    void this.options.lastSeen.now([one.userId]);
    one.patience.schedule(goneAt + PATIENCE_MS, () => this.leave(one, goneAt));
  }

  isOnline(userId: string): boolean {
    return this.present.has(userId);
  }

  /** Whether a page of the account is there to be told something now. One that is online may have none: it is loading the page anew. */
  hears(userId: string): boolean {
    return (this.present.get(userId)?.links.size ?? 0) > 0;
  }

  /** Everybody who is. */
  online(): readonly string[] {
    return [...this.present.keys()];
  }

  /** Since when the account has been online without a break; `undefined`: it is not. */
  onlineSince(userId: string): number | undefined {
    return this.present.get(userId)?.since;
  }

  /** To every page of the account; nobody is told later what they missed. */
  toUser(userId: string, message: social.ServerMessage): void {
    this.tellUser(userId, { message });
  }

  /** As `toUser`, with what waits of the letters from now on: a page that comes later is told that. */
  tellOfLetters(userId: string, message: LetterNews, waits: LettersUnread): void {
    this.tellUser(userId, { message, waits });
  }

  toUsers(userIds: Iterable<string>, message: social.ServerMessage): void {
    for (const userId of userIds) {
      this.toUser(userId, message);
    }
  }

  /**
   * To be called when the change is in the database: a friendship began or ended, somebody joined or left a team,
   * an account was deleted. One of the two accounts is enough, and it does no harm when nothing has changed.
   */
  circleChanged(userId: string): void {
    this.changes += 1;
    const one = this.present.get(userId);
    if (one !== undefined) {
      one.isCircleOld = true;
      this.read(one);
    }
  }

  /** `off`: every part of the game that is off now. To everybody at once, for the line itself may be closed next. */
  switched(off: readonly string[]): void {
    for (const one of this.present.values()) {
      send(one, { message: { type: "SOCIAL_SWITCHES", off } });
    }
  }

  /**
   * The server stops: writes down who is here, and forgets them all. Resolves when nothing asks the database any
   * more. To be called before the lines are closed, for the gateway does not tell of their end then.
   */
  async stop(): Promise<void> {
    const written = this.writeEverybody();
    for (const { patience } of this.present.values()) {
      patience.cancel();
    }
    this.present.clear();
    await Promise.all([written, this.reading.stop(), this.visits.stop(), this.places.stop()]);
  }

  private tellUser(userId: string, news: News): void {
    const one = this.present.get(userId);
    if (one?.held !== undefined) {
      one.held.push(news);
    } else if (one !== undefined) {
      send(one, news);
    }
  }

  private come({ userId, publicKey }: SocialLink): Present {
    const one: Present = {
      userId,
      publicKey,
      since: this.options.clock(),
      links: new Set(),
      circle: new Map(),
      isCircleOld: false,
      place: null,
      moved: new Set(),
      unread: NOTHING_WAITS,
      held: [],
      askAgainAt: 0,
      patience: this.options.createScheduler()
    };
    this.present.set(userId, one);
    this.read(one);
    this.options.onVisit?.(userId);
    return one;
  }

  private leave(one: Present, goneAt: number): void {
    this.present.delete(one.userId);
    for (const [other, ties] of one.circle) {
      other.circle.delete(one);
      tell(other, [{ u: one.publicKey, friend: ties.friend, online: false, seenAt: ties.mate ? goneAt : null }]);
    }
    this.options.onVisit?.(one.userId);
  }

  private read(one: Present): void {
    this.toRead.add(one);
    this.reading.kick();
  }

  /** One after another: after a restart everybody comes back at once, and the games need the database too. */
  private async readCircles(): Promise<void> {
    const failed: Present[] = [];
    let why = "";
    // Whoever is added meanwhile gets their turn in the same round.
    for (const one of this.toRead) {
      if (one.askAgainAt > this.options.clock()) {
        continue;
      }
      this.toRead.delete(one);
      try {
        await this.readCircle(one);
      } catch (error) {
        one.askAgainAt = this.options.clock() + READ_AGAIN_MS;
        failed.push(one);
        why = failureKind(error);
      }
    }
    failed.forEach((one) => this.toRead.add(one));
    if (failed.length > 0) {
      this.options.log(`[social] who knows whom could not be read for ${failed.length} of those online, and is asked for again (${why})`);
    }
  }

  private async readCircle(one: Present): Promise<void> {
    if (!this.isHere(one)) {
      return;
    }
    const { changes } = this;
    const isNew = one.held !== undefined;
    const [circle, unread] = await Promise.all([this.options.circleOf(one.userId), isNew ? this.unreadOf(one.userId) : undefined]);
    if (changes !== this.changes) {
      // The answer may be older than the change, whomever that was about.
      this.toRead.add(one);
    } else if (this.isHere(one)) {
      one.unread = unread ?? one.unread;
      this.meet(one, circle);
    }
  }

  private async unreadOf(userId: string): Promise<social.Unread> {
    const { asksFor, teamWaits, lettersWait } = this.options;
    const [friends, team, letters] = await Promise.all([asksFor?.(userId), teamWaits?.(userId), lettersWait?.(userId)]);
    return { ...NOTHING_WAITS, friends: friends ?? 0, ...team, ...letters };
  }

  /** Not only the same account: the same stay. */
  private isHere(one: Present): boolean {
    return this.present.get(one.userId) === one;
  }

  /** `circle` is what the database has now. Both sides hear of every difference, and nobody of anything else. */
  private meet(one: Present, circle: Circle): void {
    one.isCircleOld = false;
    const changes: social.PersonState[] = [];
    for (const other of one.circle.keys()) {
      if (!circle.has(other.userId)) {
        changes.push(tie(one, other, undefined));
      }
    }
    for (const [userId, ties] of circle) {
      const other = this.present.get(userId);
      if (other !== undefined && !isSame(one.circle.get(other), ties)) {
        changes.push(tie(one, other, ties));
      }
    }
    if (one.held === undefined) {
      tell(one, changes);
      return;
    }
    const { held } = one;
    one.held = undefined;
    [{ message: this.stateOf(one) }, ...held].forEach((news) => send(one, news));
  }

  private stateOf(one: Present): social.ServerMessage {
    return {
      type: "SOCIAL_STATE",
      now: this.options.clock(),
      online: [...one.circle].map(([other, ties]) => (isSure(one, other) ? personOf(other, ties) : placeLater(one, other, ties))),
      unread: one.unread
    };
  }

  /** Looks where everybody sits now. A page hears of all who have moved in one message, and nothing if nobody has. */
  private tellPlaces(): void {
    if (this.present.size === 0) {
      return;
    }
    const places = this.options.placesOf?.();
    for (const one of this.present.values()) {
      const place = places?.get(one.publicKey) ?? null;
      if (!isDeepStrictEqual(place, one.place)) {
        one.place = place;
        one.circle.forEach((_ties, reader) => reader.moved.add(one));
      }
    }
    this.present.forEach((reader) => tell(reader, takeMoved(reader)));
  }

  /** Resolves when everybody is written down, and whoever went before. */
  private writeEverybody(): Promise<void> {
    return this.options.lastSeen.now([...this.present.values()].filter(({ links }) => links.size > 0).map(({ userId }) => userId));
  }
}

/** What two who are online are to each other from now on, on both sides at once; `undefined`: nothing any more. Tells `other`, and gives what `one` is to hear. */
function tie(one: Present, other: Present, ties: Ties | undefined): social.PersonState {
  if (ties === undefined) {
    one.circle.delete(other);
    other.circle.delete(one);
  } else {
    one.circle.set(other, ties);
    other.circle.set(one, ties);
  }
  tell(other, [personOf(one, ties)]);
  return personOf(other, ties);
}

/** Somebody online, as one who has these ties to them sees them. Who has none sees nobody there, and is not told why. */
function personOf({ publicKey, place }: Pick<Present, "publicKey" | "place">, ties: Ties | undefined): social.PersonState {
  return ties === undefined
    ? { u: publicKey, friend: false, online: false, seenAt: null }
    : { u: publicKey, friend: ties.friend, online: true, place };
}

/** Friends and those in the same team, as one circle. Somebody blocked who is in the team stays in it: else their block would be seen. */
export function circleOf(friends: readonly string[], mates: readonly string[]): Circle {
  return new Map([...friends, ...mates].map((userId) => [userId, { friend: friends.includes(userId), mate: mates.includes(userId) }]));
}

/** Not while the circle of either is read anew: one of them may just have blocked the other, and where they sit is told neither way. */
const isSure = (reader: Present, one: Present): boolean => !reader.isCircleOld && !one.isCircleOld;

/** Online, as it was; the place, if there is one, follows once it is known that the two still know each other. */
function placeLater(reader: Present, one: Present, ties: Ties): social.PersonState {
  if (one.place !== null) {
    reader.moved.add(one);
  }
  return personOf({ publicKey: one.publicKey, place: null }, ties);
}

/** Whose place the reader is to be told now, as they are; the rest wait. Who is not in the circle any more is not told of. */
function takeMoved(reader: Present): social.PersonState[] {
  const now = [...reader.moved].filter((one) => isSure(reader, one));
  now.forEach((one) => reader.moved.delete(one));
  return now.flatMap((one) => {
    const ties = reader.circle.get(one);
    return ties === undefined ? [] : [personOf(one, ties)];
  });
}

const isSame = (one: Ties | undefined, other: Ties): boolean => one?.friend === other.friend && one.mate === other.mate;

/** Who has not had the first message yet reads it all there. */
function tell(one: Present, changes: readonly social.PersonState[]): void {
  if (one.held === undefined && changes.length > 0) {
    send(one, { message: { type: "SOCIAL_PRESENCE", changes } });
  }
}

/** A page that has fallen too far behind leaves `links` before its `send` returns; a set can be gone over all the same. */
function send(one: Present, { message, waits }: News): void {
  one.unread = { ...social.unreadAfter(one.unread, message), ...waits };
  for (const link of one.links) {
    link.send(message);
  }
}
