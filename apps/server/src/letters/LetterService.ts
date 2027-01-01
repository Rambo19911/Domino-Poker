import { LETTERS_CONFIG, type LetterRefusal, type Letters, type LettersFrom, type MayWrite, type PublicKey, type Reported, type social, type Talk } from "@domino-poker/shared";

import type { ChatModerationService } from "../admin/ChatModerationService.js";
import { failureKind } from "../cup/failureKind.js";
import type { SocialHub } from "../social/SocialHub.js";
import type { LetterStore, NewLetter, TalkReader, Written } from "../storage/LetterStore.js";
import type { ProfileStore } from "../storage/ProfileStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { FirstLetters } from "./FirstLetters.js";
import { mayWrite } from "./mayWrite.js";

export interface LetterServiceOptions {
  readonly store: Pick<LetterStore, "between" | "write" | "list" | "talkOf" | "read" | "readUpTo" | "answer" | "report" | "lettersFrom" | "setLettersFrom" | "metToday">;
  /** Everybody the account has a talk with (`talksOf`). */
  readonly talksOf: (userId: string) => Promise<readonly string[]>;
  readonly accounts: Pick<ProfileStore, "getProfileByKey">;
  /** The words the chats mask. */
  readonly words: Pick<ChatModerationService, "filter">;
  readonly hub: Pick<SocialHub, "isOnline" | "toUser">;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

/** What a player types to another. */
export interface TypedLetter {
  readonly to: PublicKey;
  readonly pressId: string;
  /** Of a length that is allowed. */
  readonly text: string;
}

type Thread = { readonly thread: social.ThreadRow };
type Letter = { readonly letter: social.Letter };

/** The other one, and whether the player may write to them. */
interface Towards {
  readonly userId: string;
  readonly may: MayWrite;
  readonly threadId: string | undefined;
}

/**
 * Letters as the pages see them: people by their public key, and every page of both told of a letter. A no is told to its
 * giver alone: its answers and messages leave the other one with what they had. The words go into no log.
 */
export class LetterService {
  private readonly firstLetters: FirstLetters;
  /** Done when everybody has been told of all that was done so far. */
  private told: Promise<void> = Promise.resolve();

  constructor(private readonly options: LetterServiceOptions) {
    this.firstLetters = new FirstLetters(options.clock);
  }

  async lists(me: string): Promise<Letters> {
    const { store, clock } = this.options;
    const [rows, from = "all"] = await Promise.all([store.list(me, clock()), store.lettersFrom(me)]);
    return { threads: rows.filter((row) => !asks(row)), requests: rows.filter(asks), from };
  }

  /** Whom the player has sat at a table with lately, the last one first: whoever they have blocked is not among them. */
  async metToday(me: string): Promise<{ readonly met: readonly social.Person[] }> {
    const people = await this.options.store.metToday(me, this.options.clock());
    return { met: people.map(({ publicKey: u, name, avatar }) => ({ u, name, avatar })) };
  }

  /** What waits for an account (`SocialHubOptions.lettersWait`). */
  async waits(userId: string): Promise<social.LettersUnread> {
    return unreadIn(await this.options.store.list(userId, this.options.clock()));
  }

  /** `before`: only letters before this number; `null`: the newest ones. `undefined`: there is no such player to write to. */
  async talkWith(me: string, player: PublicKey, before: number | null): Promise<Talk | undefined> {
    const { store, clock } = this.options;
    const now = clock();
    const towards = await this.towards(me, player, now);
    if (typeof towards === "string") return undefined;
    const { may, threadId } = towards;
    const thread = threadId === undefined ? undefined : (await store.list(me, now)).find(({ id }) => id === threadId);
    const letters = thread && (await store.read({ userId: me, threadId: thread.id }, { before, limit: LETTERS_CONFIG.pageLetters }, now));
    return { thread: thread ?? null, letters: [...(letters ?? [])], may };
  }

  async send(me: string, { to, pressId, text }: TypedLetter): Promise<(Letter & Thread) | LetterRefusal> {
    const now = this.options.clock();
    const towards = await this.towards(me, to, now);
    if (typeof towards === "string") return towards;
    const { userId, may } = towards;
    if (may === "closed" || may === "not_allowed") return may;
    // One that waits is asked of the store too: this may be the press that wrote it, sent again.
    const letter: NewLetter = { from: me, to: userId, as: may === "open" ? "open" : "request", sentId: pressId, text: this.options.words.filter(text) };
    const written = await (may === "request" ? this.writeFirst(letter, now) : this.options.store.write(letter, now));
    if (typeof written === "string") return written;
    if (written.isNew) {
      this.tell(me, written.thread, { letter: written.letter, notice: false });
      this.tell(userId, written.other.thread, { letter: { ...written.letter, mine: false }, notice: true });
    }
    return { letter: written.letter, thread: written.thread };
  }

  /** The player has read up to the letter `seq`: every device of theirs knows it, and the author does not. `undefined`: they have no such talk. */
  async readUpTo(reader: TalkReader, seq: number): Promise<Thread | undefined> {
    const read = await this.options.store.readUpTo(reader, seq, this.options.clock());
    if (read?.isNew === true) this.tell(reader.userId, read.thread);
    return read && { thread: read.thread };
  }

  async answer(reader: TalkReader, accept: boolean): Promise<Thread | undefined> {
    const answered = await this.options.store.answer(reader, accept, this.options.clock());
    if (answered?.isNew === true) {
      this.tell(reader.userId, answered.thread);
      if (accept) this.tell(answered.other.userId, answered.other.thread);
    }
    return answered && { thread: answered.thread };
  }

  /** The player tells the administrator of a talk. The other one does not hear of it. `undefined`: they have no such talk. */
  async report(reader: TalkReader, reason: string): Promise<Reported | undefined> {
    const answer = await this.options.store.report(reader, { reason }, this.options.clock());
    return answer && { answer };
  }

  /** Who may write to the player from now on. */
  async choose(me: string, from: LettersFrom): Promise<{ readonly from: LettersFrom } | "gone"> {
    return (await this.options.store.setLettersFrom(me, from)) ? { from } : "gone";
  }

  /** The player has blocked the other one, or has taken it back: the talk of the two leaves the player's list, or is on it again. The other one hears nothing. */
  blockChanged(me: string, other: string): void {
    this.inTurn(async () => {
      const talk = await this.options.store.talkOf(me, other, this.options.clock());
      if (talk !== undefined) await this.say(me, talk);
    });
  }

  /**
   * The account is about to be deleted, and its talks with it. To be asked while it is there, for then nobody can say any more
   * who had one; what it gives tells them, once it is gone.
   */
  async farewell(userId: string): Promise<() => void> {
    const { hub, store, talksOf, clock } = this.options;
    const readers = (await talksOf(userId)).filter((reader) => hub.isOnline(reader));
    const talks = await Promise.all(readers.map(async (reader) => ({ reader, thread: await store.talkOf(reader, userId, clock()) })));
    return () => {
      for (const { reader, thread } of talks) if (thread !== undefined && thread.state !== "gone") this.tell(reader, thread);
    };
  }

  /** The words of a letter, if the reader is one of its two. */
  async wordsOf(reader: TalkReader, seq: number): Promise<string | undefined> {
    const letters = await this.options.store.read(reader, { before: seq + 1, limit: 1 }, this.options.clock());
    return letters?.find((letter) => letter.seq === seq)?.text;
  }

  private async towards(me: string, player: PublicKey, now: number): Promise<Towards | "yourself" | "gone"> {
    const other = await this.options.accounts.getProfileByKey(player);
    if (other === undefined) return "gone";
    if (other.userId === me) return "yourself";
    const between = await this.options.store.between(me, other.userId, now);
    return between === undefined ? "gone" : { userId: other.userId, may: mayWrite(between), threadId: between.talk?.id };
  }

  /** Counts it before it is written, so that many at once are not more than a day's, and only if this press had not written it before. */
  private async writeFirst(letter: NewLetter, now: number): Promise<Written | LetterRefusal> {
    if (!this.firstLetters.take(letter.from)) return "enough_new";
    let isNew = false;
    try {
      const written = await this.options.store.write(letter, now);
      isNew = typeof written === "object" && written.isNew;
      return written;
    } finally {
      if (!isNew) this.firstLetters.giveBack(letter.from);
    }
  }

  private tell(reader: string, thread: social.ThreadRow, news?: Letter & { readonly notice: boolean }): void {
    this.inTurn(() => this.say(reader, thread, news));
  }

  /** Nobody waits for the telling. One after another, for what is told last has to be the newest. */
  private inTurn(telling: () => Promise<void>): void {
    this.told = this.told
      .then(telling)
      .catch((error: unknown) => this.options.log(`[letters] somebody was not told of a letter (${failureKind(error)})`));
  }

  /** What `reader` is told is read from their own list, with the number of all that waits there. */
  private async say(reader: string, { id, ...before }: social.ThreadRow, news?: Letter & { readonly notice: boolean }): Promise<void> {
    const { hub, store, clock } = this.options;
    if (!hub.isOnline(reader)) return;
    const rows = await store.list(reader, clock());
    const thread = rows.find((row) => row.id === id);
    const unread = unreadIn(rows);
    if (news === undefined) hub.toUser(reader, { type: "SOCIAL_THREAD", thread: thread ?? { ...before, id, state: "gone", unread: 0 }, unread });
    // Off the list: they have just blocked its writer.
    else if (thread !== undefined) hub.toUser(reader, { type: "SOCIAL_LETTER", ...news, thread, unread });
  }
}

const asks = ({ state }: social.ThreadRow): boolean => state === "asks";

/** A stranger's first letter is a request until it is answered, whether it was read or not. */
const unreadIn = (rows: readonly social.ThreadRow[]): social.LettersUnread => ({
  letters: rows.filter((row) => !asks(row)).reduce((sum, { unread }) => sum + unread, 0),
  requests: rows.filter(asks).length
});
