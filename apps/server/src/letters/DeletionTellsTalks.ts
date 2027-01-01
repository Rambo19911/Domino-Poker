import { AdminPlayerGovernanceService, type DeletePlayerOutcome } from "../admin/AdminPlayerGovernanceService.js";
import type { LetterService } from "./LetterService.js";

/** Asked for each time: the panel's parts are made before the letters are. `undefined`: there are none, or they are switched off. */
type Letters = () => Pick<LetterService, "farewell"> | undefined;

/** An account that is deleted takes its talks with it: whoever had one with it and has a page open is told that it is gone. */
export class DeletionTellsTalks extends AdminPlayerGovernanceService {
  constructor(
    private readonly letters: Letters,
    ...rest: ConstructorParameters<typeof AdminPlayerGovernanceService>
  ) {
    super(...rest);
  }

  override async deletePlayer(userId: string, ctx: { readonly ip?: string | undefined }): Promise<DeletePlayerOutcome> {
    const tell = await this.letters()?.farewell(userId);
    const outcome = await super.deletePlayer(userId, ctx);
    if (outcome === "deleted") tell?.();
    return outcome;
  }
}
