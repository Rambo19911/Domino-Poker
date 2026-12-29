import { Kept } from "../social/Kept";

/** What stands out in a sentence, or the plain words between: who it is about, coins, how many. */
export type Part = string | { readonly is: "name" | "coins" | "count"; readonly text: string };
export type Sentence = readonly Part[];

/** Something that has just happened, in the few words it is told with. */
export interface News {
  readonly words: Sentence;
  /** The code of the team's crest beside them; `null`: the sign of Teams. */
  readonly crest: string | null;
  /** It is about the reader, who has to hear of it: it is never one of many. */
  readonly isOwn: boolean;
  /** What is said instead when so many have come at once. */
  readonly many: (count: number) => Sentence;
}

/** What is on the screen now. `nth`: no two have the same, whatever they say. */
export interface Notice extends Pick<News, "words" | "crest"> {
  readonly nth: number;
}

/** One notice at a time for the whole page. Of what comes while one is shown, whatever is about the reader is told by itself, one after another; then the rest is one, together. `null`: there is none. */
export class NoticeQueue extends Kept<Notice | null> {
  private waiting: readonly News[] = [];
  private shown = 0;

  constructor() {
    super(null);
  }

  add(news: News): void {
    this.waiting = [...this.waiting, news];
    if (this.get() === null) this.next();
  }

  /** The one on the screen is over. */
  readonly next = (): void => {
    const own = this.waiting.find(({ isOwn }) => isOwn);
    const told = own === undefined ? this.waiting : [own];
    const [count, last] = [told.length, told.at(-1)];
    this.waiting = this.waiting.filter((news) => !told.includes(news));
    this.become(last === undefined ? null : { nth: (this.shown += 1), crest: last.crest, words: count === 1 ? last.words : last.many(count) });
  };
}
