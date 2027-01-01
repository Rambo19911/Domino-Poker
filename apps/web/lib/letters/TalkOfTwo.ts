import { LETTERS_CONFIG, type PublicKey, type social, type Talk } from "@domino-poker/shared";

import { Kept } from "../social/Kept";
import { fetchTalk, readLetters, sendLetter, translateLetter, type NotSent } from "./lettersApi";
import { noteThread } from "./useLetters";

export interface TalkNow {
  /** Without a gap, in the order of their numbers; `null`: not known yet. */
  readonly letters: readonly social.Letter[] | null;
  /** `null`: nobody has written yet. */
  readonly threadId: string | null;
  /** Up to which letter the player had read as the server was asked. */
  readonly readSeq: number;
  /** The first letter of all is among them. */
  readonly isWhole: boolean;
  /** The last question was not answered. What is known stays. */
  readonly hasFailed: boolean;
}

const NOTHING: TalkNow = { letters: null, threadId: null, readSeq: 0, isWhole: false, hasFailed: false };

const isFull = (page: readonly social.Letter[]): boolean => page.length >= LETTERS_CONFIG.pageLetters;

type Known = readonly social.Letter[] | null;
const firstOf = (letters: Known): number => letters?.[0]?.seq ?? 0;
const lastOf = (letters: Known): number => letters?.at(-1)?.seq ?? 0;

/** Of what is known, the letters before this one, if none is missing between. */
const upTo = (known: readonly social.Letter[], first: number): readonly social.Letter[] => (lastOf(known) >= first - 1 ? known.filter(({ seq }) => seq < first) : []);

/** What is known, after the server has told its newest letters. Those before them stay if none is missing between, and those that have come since. */
export function withNewest(now: TalkNow, { thread, letters: page }: Talk): TalkNow {
  const { id, readSeq } = thread ?? { id: null, readSeq: 0 };
  const known = now.threadId === id ? (now.letters ?? []) : [];
  const before = upTo(known, firstOf(page));
  // A letter does not change: the one the page has stays the same object.
  const same = new Map(known.map((letter) => [letter.seq, letter]));
  return {
    letters: [...before, ...page.map((letter) => same.get(letter.seq) ?? letter), ...known.filter(({ seq }) => seq > lastOf(page))],
    threadId: id,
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

  constructor(
    private readonly token: string,
    private readonly other: PublicKey
  ) {
    super(NOTHING);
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
    if (message.type === "SOCIAL_LETTER" && message.thread.with.u === this.other) this.add(message.letter, message.thread.id);
    // The line has opened again: what was said meanwhile was missed.
    if (message.type === "SOCIAL_STATE") void this.ask();
  }

  /** `null`: it has gone. `id`: of this press; the same one again is the same letter. */
  async say(text: string, id: string): Promise<NotSent | null> {
    const sent = await sendLetter(this.token, { to: this.other, pressId: id, text });
    if (typeof sent === "string") return sent;
    this.add(sent.letter, sent.thread.id);
    noteThread(this.token, sent.thread);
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
  private add(letter: social.Letter, threadId: string): void {
    const now = this.get();
    const next = lastOf(now.letters) + 1;
    const isOther = now.threadId !== null && now.threadId !== threadId;
    if (now.letters === null || isOther || letter.seq > next) void this.ask();
    else if (letter.seq === next) this.become({ ...now, threadId, letters: [...now.letters, letter] });
  }
}
