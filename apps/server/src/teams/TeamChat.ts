import type { ChatModerationService } from "../admin/ChatModerationService.js";
import type { Message, OwnChat, Reader, ReadUpTo, Said, TeamChatStore } from "../storage/TeamChatStore.js";
import type { TeamNews } from "./TeamNews.js";

export interface TeamChatOptions {
  readonly store: TeamChatStore;
  /** The words the chat masks. */
  readonly words: Pick<ChatModerationService, "filter">;
  readonly news: Pick<TeamNews, "tell">;
  readonly clock: () => number;
}

/** What the members of a team say to each other. Each line goes to all their pages at once (`TeamNews`), and its words into no log. */
export class TeamChat {
  constructor(private readonly options: TeamChatOptions) {}

  async read(userId: string): Promise<OwnChat | "not_member"> {
    return (await this.options.store.read(userId, this.options.clock())) ?? "not_member";
  }

  /** `text`: as it was typed, of a length that is allowed. */
  async say({ text, ...message }: Message): Promise<Said | "not_member"> {
    const { store, words, clock } = this.options;
    const said = await store.say({ ...message, text: words.filter(text) }, clock());
    this.tellNew(message.teamId, said);
    return said;
  }

  /** The member has seen the lines up to `seq`: every other device of theirs knows it too. */
  async readUpTo(reader: Reader, seq: number): Promise<Pick<ReadUpTo, "readSeq"> | "not_member"> {
    const read = await this.options.store.readUpTo(reader, seq);
    this.tellNew(reader.teamId, read);
    return read === "not_member" ? read : { readSeq: read.readSeq };
  }

  private tellNew(teamId: string, answer: Said | ReadUpTo | "not_member"): void {
    if (answer !== "not_member" && answer.isNew) this.options.news.tell({ teamId, isTalk: true });
  }
}
