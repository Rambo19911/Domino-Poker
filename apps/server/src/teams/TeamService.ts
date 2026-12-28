import type { ChatModerationService } from "../admin/ChatModerationService.js";
import type { ScriptRunner } from "../storage/script.js";
import { TeamStore, type Founded, type FoundRefusal, type Left, type LeaveRefusal, type NewTeam } from "../storage/TeamStore.js";
import { teamName, teamTag, type NameRefusal } from "./teamName.js";

/** What a player wishes for: the name and the tag as they typed them. */
export interface TeamWish extends Pick<NewTeam, "pressId" | "crest"> {
  readonly name: string;
  readonly tag: string;
}

export interface TeamServiceOptions {
  readonly db: ScriptRunner;
  /** The words the chat masks: no team is called by one. */
  readonly words: Pick<ChatModerationService, "list">;
  /** An account has other coins than before: every page of it is told. */
  readonly onBalance: (userId: string, balance: number) => void;
  readonly clock: () => number;
}

/** What the players of teams do. Who may do it, and what becomes of the coins, is `TeamStore`'s. */
export class TeamService {
  private readonly teams: TeamStore;

  constructor(private readonly options: TeamServiceOptions) {
    this.teams = new TeamStore(options.db);
  }

  async found(founderId: string, wish: TeamWish): Promise<Founded | FoundRefusal | `${"name" | "tag"}_${NameRefusal}`> {
    const { words, clock, onBalance } = this.options;
    const name = teamName(wish.name, words.list());
    if (!name.ok) return `name_${name.error}`;
    const tag = teamTag(wish.tag, words.list());
    if (!tag.ok) return `tag_${tag.error}`;
    const answer = await this.teams.found({ founderId, pressId: wish.pressId, name, tag, crest: wish.crest }, clock());
    // Also after a press that is only repeated: the answer to the first may have been lost before anybody was told.
    if (typeof answer !== "string") onBalance(founderId, answer.balance);
    return answer;
  }

  leave(userId: string, teamId: string): Promise<Left | LeaveRefusal> {
    return this.teams.leave(userId, teamId, this.options.clock());
  }
}
