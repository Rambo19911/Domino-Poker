import { LETTERS_CONFIG, type MayWrite, type PublicKey, type social, type Talk } from "@domino-poker/shared";

import { Kept } from "../social/Kept";
import type { NoAnswer } from "../friends/deeds";
import { answerLetter, fetchTalk, readLetters, sendLetter, translateLetter, type NotSent } from "./lettersApi";
import { askLetters, noteThread } from "./useLetters";

type State = social.ThreadRow["state"];

export interface TalkNow {
  /** Without a gap, in the order of their numbers; `null`: not known yet. */
  readonly letters: readonly social.Letter[] | null;
  /** `null`: nobody has written yet. */
  readonly threadId: string | null;
  /** How it stands to the player; `null`: nobody has written yet, or it is not known. `gone`: it has left their list. */
  readonly state: State | null;
  /** Whether the player may write; `null`: not known yet. */
  readonly may: MayWrite | null;
  /** Up to which letter the player had read as the server was asked. */
  readonly readSeq: number;
  /** The first letter of all is among them. */
  readonly isWhole: boolean;
  /** The last question was not answered. What is known stays. */
  readonly hasFailed: boolean;
}

const NOTHING: TalkNow = { letters: null, threadId: null, state: null, may: null, readSeq: 0, isWhole: false, hasFailed: false };

const isFull = (page: readonly social.Letter[]): boolean => page.length >= LETTERS_CONFIG.pageLetters;

type Known = readonly social.Letter[] | null;
const firstOf = (letters: Known): number => letters?.[0]?.seq ?? 0;
const lastOf = (letters: Known): number => letters?.at(-1)?.seq ?? 0;

/** Of what is known, the letters before this one, if none is missing between. */
const upTo = (known: readonly social.Letter[], first: number): readonly social.Letter[] => (lastOf(known) >= first - 1 ? known.filter(({ seq }) => seq < first) : []);

/** What is known, after the server has told its newest letters. Those before them stay if none is missing between, and those that have come since. */
export function withNewest(now: TalkNow, { thread, letters: page, may }: Talk): TalkNow {
  const { id, readSeq, state } = thread ?? { id: null, readSeq: 0, state: now.threadId === null ? null : "gone" };
  const known = now.threadId === id ? (now.letters ?? []) : [];
  const before = upTo(known, firstOf(page));
  // A letter does not change: the one the page has stays the same object.
  const same = new Map(known.map((letter) => [letter.seq, letter]));
  return {
    letters: [...before, ...page.map((letter) => same.get(letter.seq) ?? letter), ...known.filter(({ seq }) => seq > lastOf(page))],
    threadId: id,
    state,
    may,
    readSeq,
    isWhole: before.length > 0 ? now.isWhole : !isFull(page),
    hasFailed: false
  };
}

/** The letters of the player and one other, for as long as they are looked at. */
export class TalkOfTwo extends Kept<TalkNow> {
  private questions = 0;
  private answered = 0;
  private isTurningBack = false;

  /** `thread`: as the player's list has it, so that a request is one before the server has answered. */
  constructor(
    private readonly token: string,
    private readonly other: PublicKey,
    thread?: social.ThreadRow
  ) {
    super(thread === undefined ? NOTHING : { ...NOTHING, threadId: thread.id, state: thread.state });
  }

  /** Asks for the newest letters. What is known stays meanwhile. */
  async ask(): Promise<void> {
    const nth = ++this.questions;
    const talk = await fetchTalk(this.token, this.other);
    if (nth < this.answered) return;
    if (talk === null) return this.become({ ...this.get(), hasFailed: true });
    this.answered = nth;
    this.become(withNewest(this.get(), talk));
  }

  /** The reader has come near the first letter that is there: those before it. */
  async turnBack(): Promise<void> {
    const { letters, threadId, isWhole } = this.get();
    const first = firstOf(letters);
    if (first === 0 || isWhole || this.isTurningBack) return;
    this.isTurningBack = true;
    const talk = await fetchTalk(this.token, this.other, first);
    this.isTurningBack = false;
    const now = this.get();
    // Meanwhile it may have begun anew, or a gap has let the older ones go.
    const isSame = now.threadId === threadId && firstOf(now.letters) === first;
    if (talk !== null && isSame) this.become({ ...now, letters: [...talk.letters, ...now.letters!], isWhole: !isFull(talk.letters) });
  }

  hear(message: social.ServerMessage): void {
    if (message.type === "SOCIAL_LETTER" && message.thread.with.u === this.other) this.add(message.letter, message.thread);
    if (message.type === "SOCIAL_THREAD" && message.thread.with.u === this.other) this.stands(message.thread);
    // A friend may write where a stranger may not. And the line has opened again: what was said meanwhile was missed.
    if ((message.type === "SOCIAL_FRIEND" && message.player.u === this.other) || message.type === "SOCIAL_STATE") void this.ask();
  }

  /** `null`: it has gone. `id`: of this press; the same one again is the same letter. */
  async say(text: string, id: string): Promise<NotSent | null> {
    const sent = await sendLetter(this.token, { to: this.other, pressId: id, text });
    if (typeof sent === "string") return sent;
    this.add(sent.letter, sent.thread);
    noteThread(this.token, sent.thread);
    return null;
  }

  /** The player's yes or no to a request. Only the first answer counts, and another page may have given it: the talk is then as that one has it. `null`: it has arrived. */
  async answer(accept: boolean): Promise<NoAnswer | null> {
    const { threadId } = this.get();
    if (threadId === null) return "failed";
    const answered = await answerLetter(this.token, { threadId, accept });
    if (answered === "gone") {
      this.become({ ...this.get(), state: "gone" });
      askLetters(this.token);
    } else if (typeof answered === "string") return answered;
    else {
      this.stands(answered);
      noteThread(this.token, answered);
    }
    return null;
  }

  /** The player has seen all up to this letter. */
  async read(seq: number): Promise<void> {
    const { threadId } = this.get();
    if (threadId === null) return;
    const thread = await readLetters(this.token, { threadId, seq });
    if (thread !== null) noteThread(this.token, thread);
  }

  translate(seq: number, targetLanguage: string): Promise<string | null> {
    const { threadId } = this.get();
    return threadId === null ? Promise.resolve(null) : translateLetter(this.token, { threadId, seq, targetLanguage });
  }

  /** Two servers can tell in another order than was written, and nothing is told twice. */
  private add(letter: social.Letter, thread: social.ThreadRow): void {
    const now = this.get();
    const next = lastOf(now.letters) + 1;
    const isOther = now.threadId !== null && now.threadId !== thread.id;
    if (now.letters === null || isOther || letter.seq > next) return void this.ask();
    if (letter.seq === next) this.become({ ...now, threadId: thread.id, letters: [...now.letters, letter] });
    this.stands(thread);
  }

  /** How the talk stands now. What the server was asked before knows less than this, and whether the player may write has to be asked anew. */
  private stands({ id, state }: social.ThreadRow): void {
    const now = this.get();
    if (now.threadId === id && now.state === state) return;
    if (now.threadId === id) {
      this.answered = ++this.questions;
      this.become({ ...now, state });
    }
    if (state !== "gone" || now.threadId !== id) void this.ask();
  }
}
