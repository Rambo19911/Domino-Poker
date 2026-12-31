import { REVIEW_ENGINE_VERSION, type Findings } from "@domino-poker/analyst/gameAnalysis";
import { hasMatchReview } from "@domino-poker/shared";

import type { VerdictStore } from "../storage/VerdictStore.js";
import { ownFindings } from "./ownFindings.js";
import type { ReviewService } from "./ReviewService.js";

export interface FindingsServiceDeps {
  readonly verdicts: Pick<VerdictStore, "findVerdict">;
  readonly reviews: Pick<ReviewService, "review">;
  readonly listOwned: (userId: string) => Promise<readonly string[]>;
}

export interface FoundInGame {
  /** Of another version the page makes no use: it looks at the game itself. */
  readonly engine: number;
  readonly findings: Findings;
}

/** What the Match Analyst has found in an account's own games, for who has bought it. */
export class FindingsService {
  constructor(private readonly deps: FindingsServiceDeps) {}

  /** `undefined`: a game that waits for its verdict, one whose verdict is not this engine's or is forgotten, or none of the account's. */
  inRoom(matchId: string, userId: string): Promise<FoundInGame | "not_owned" | undefined> {
    return this.found(matchId, userId, async (found) => {
      const { reviews } = this.deps;
      const [own, clockToo] = await Promise.all([reviews.review(matchId, userId), reviews.review(matchId, userId, { clockToo: true })]);
      return own && clockToo && ownFindings({ own, clockToo }, found);
    });
  }

  /** In the league a turn never runs out: all that was judged is the player's own. Before its day is over no game there has a verdict. */
  inLeague(day: string, userId: string): Promise<FoundInGame | "not_owned" | undefined> {
    return this.found(`league:${day}`, userId, async (found) => found);
  }

  private async found(matchId: string, userId: string, ownOf: (found: Findings) => Promise<Findings | undefined>): Promise<FoundInGame | "not_owned" | undefined> {
    // Asked first: whoever has not bought it learns nothing, not even which games there are.
    if (!hasMatchReview(await this.deps.listOwned(userId))) return "not_owned";
    const verdict = await this.deps.verdicts.findVerdict(matchId, userId);
    if (verdict?.engine !== REVIEW_ENGINE_VERSION || verdict.findings === null) return undefined;
    // This very version wrote them.
    const findings = await ownOf(verdict.findings as Findings);
    return findings && { engine: verdict.engine, findings };
  }
}
