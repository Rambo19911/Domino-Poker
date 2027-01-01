import { Kept } from "../social/Kept";

/** What stands out in a sentence, or the plain words between: who it is about, coins, how many. */
export type Part = string | { readonly is: "name" | "coins" | "count"; readonly text: string };
export type Sentence = readonly Part[];

/** What stands beside the words: the crest of a team by its code, somebody's face by the key of their picture, or a sign. */
export type Picture = { readonly is: "crest"; readonly of: string } | { readonly is: "face"; readonly of: string } | { readonly is: "sign"; readonly of: "teams" | "friends" | "chat" };

/** What news are about. */
export type Subject = "teams" | "letters";

/** Something that has just happened, in the few words it is told with. */
export interface News {
  readonly about: Subject;
  readonly words: Sentence;
  readonly picture: Picture;
  /** It is about the reader, who has to hear of it: it is never one of many. */
  readonly isOwn: boolean;
  /** What is said instead when so many have come at once, all of them about one thing or not. */
  readonly many: (count: number, about: Subject | "all") => Sentence;
}

/** What is on the screen now. `nth`: no two have the same, whatever they say. */
export interface Notice extends Pick<News, "words" | "picture"> {
  readonly nth: number;
}

/** Somebody who brings news. */
export interface Source {
  readonly add: (news: News) => void;
  /** They are not to be heard any more: nothing they have brought is told from now on, be it on the screen or waiting. */
  readonly end: () => void;
}
interface Brought {
  readonly news: News;
  readonly by: Source;
}

/** Of several: where the player finds them. */
const SIGNS = { teams: "teams", letters: "friends", all: "chat" } as const;

function together(all: readonly News[]): Pick<Notice, "words" | "picture"> {
  const last = all.at(-1)!;
  if (all.length === 1) return last;
  const about = all.every((news) => news.about === last.about) ? last.about : "all";
  const isSame = all.every(({ picture: { is, of } }) => is === last.picture.is && of === last.picture.of);
  return { words: last.many(all.length, about), picture: isSame ? last.picture : { is: "sign", of: SIGNS[about] } };
}

/** One notice at a time for the whole page. Of what comes while one is shown, whatever is about the reader is told by itself, one after another; then the rest is one, together. `null`: there is none. */
export class NoticeQueue extends Kept<Notice | null> {
  private waiting: readonly Brought[] = [];
  /** What the one on the screen tells. */
  private told: readonly Brought[] = [];
  private shown = 0;

  constructor() {
    super(null);
  }

  source(): Source {
    let isOver = false;
    const by: Source = {
      add: (news) => {
        if (isOver) return;
        this.waiting = [...this.waiting, { news, by }];
        if (this.get() === null) this.next();
      },
      end: () => {
        isOver = true;
        this.forget(by);
      }
    };
    return by;
  }

  /** The one on the screen is over. */
  readonly next = (): void => {
    const own = this.waiting.find(({ news }) => news.isOwn);
    const told = own === undefined ? this.waiting : [own];
    this.waiting = this.waiting.filter((each) => !told.includes(each));
    this.told = told;
    this.become(told.length === 0 ? null : { nth: (this.shown += 1), ...together(told.map(({ news }) => news)) });
  };

  private forget(source: Source): void {
    const stays = ({ by }: Brought): boolean => by !== source;
    this.waiting = this.waiting.filter(stays);
    if (this.told.every(stays)) return;
    // Whatever else the one on the screen tells is told anew, without this.
    this.waiting = [...this.told.filter(stays), ...this.waiting];
    this.next();
  }
}
