import type { ChatModerationService } from "../admin/ChatModerationService.js";
import type { FriendPerson } from "../storage/FriendStore.js";
import type { ScriptRunner } from "../storage/script.js";
import {
  lastSight,
  TeamStore,
  type Answer,
  type Applications,
  type Done,
  type Founded,
  type FoundRefusal,
  type HandOver,
  type HandOverRefusal,
  type JoinRefusal,
  type Left,
  type LeaveRefusal,
  type ListedTeam,
  type NewTeam,
  type Presence,
  type Removal,
  type Removed,
  type RemoveRefusal
} from "../storage/TeamStore.js";
import { absentSince, type ServerStart } from "./nextLeader.js";
import { teamName, teamTag, type NameRefusal } from "./teamName.js";

/** What a player wishes for: the name and the tag as they typed them. */
export interface TeamWish extends Pick<NewTeam, "pressId" | "crest"> {
  readonly name: string;
  readonly tag: string;
}

export interface TeamServiceOptions {
  readonly db: ScriptRunner;
  /** The words the chat masks: no team is called by one, and nobody is told one as a reason. */
  readonly words: Pick<ChatModerationService, "list" | "filter">;
  /** An account has other coins than before: every page of it is told. */
  readonly onBalance: (userId: string, balance: number) => void;
  readonly onlineSince: Presence["onlineSince"];
  readonly clock: () => number;
}

/** What the players of teams do. Who may do it, and what becomes of the coins, is `TeamStore`'s. */
export class TeamService {
  private readonly teams: TeamStore;

  /** To be called before anybody can come: whoever comes is written down as seen, and hides when anybody was seen before the server started. */
  static async start(options: TeamServiceOptions): Promise<TeamService> {
    return new TeamService(options, { at: options.clock(), lastSightBefore: await lastSight(options.db) });
  }

  private constructor(private readonly options: TeamServiceOptions, start: ServerStart) {
    this.teams = new TeamStore(options.db, { onlineSince: options.onlineSince, absentSince: (now) => absentSince(now, start) });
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

  checkLeader(teamId: string): Promise<Done | "gone"> {
    return this.teams.checkLeader(teamId, this.options.clock());
  }

  handOver(handOver: HandOver): Promise<Done | HandOverRefusal> {
    return this.teams.handOver(handOver, this.options.clock());
  }

  apply(userId: string, teamId: string): Promise<Done | JoinRefusal> {
    return this.teams.apply(userId, teamId, this.options.clock());
  }

  cancelApplication(userId: string, teamId: string): Promise<Done | "gone"> {
    return this.teams.cancelApplication(userId, teamId);
  }

  letIn(answer: Answer): Promise<Done | JoinRefusal | "not_leader"> {
    return this.teams.letIn(answer, this.options.clock());
  }

  refuse(answer: Answer): Promise<Done | "gone" | "not_leader"> {
    return this.teams.refuse(answer, this.options.clock());
  }

  /** `reason`: as the leader typed it, at most `reasonLength`; nothing but spaces is none. */
  remove({ reason, ...removal }: Removal): Promise<Removed | RemoveRefusal> {
    const { words, clock } = this.options;
    return this.teams.remove({ ...removal, reason: words.filter(reason?.trim() ?? "") || null }, clock());
  }

  toJoin(limit: number): Promise<readonly ListedTeam[]> {
    return this.teams.toJoin(limit, this.options.clock());
  }

  byInvite(code: string): Promise<ListedTeam | undefined> {
    return this.teams.byInvite(code, this.options.clock());
  }

  applicationsOf(userId: string): Promise<Applications> {
    return this.teams.applicationsOf(userId, this.options.clock());
  }

  sawRefusal(userId: string, teamId: string): Promise<void> {
    return this.teams.sawRefusal(userId, teamId);
  }

  applicants(teamId: string): Promise<readonly FriendPerson[]> {
    return this.teams.applicants(teamId, this.options.clock());
  }
}
