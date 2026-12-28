import type { Guest, Outside } from "../../lib/teams/model";
import type { PartProps } from "../../lib/teams/parts";

/** For who is in no team: what it is like to be in one, and the teams one can join. */
export function NoTeam({ t }: PartProps<Guest | Outside>) {
  return (
    <div className="tmNone">
      <section aria-labelledby="teams-none">
        <h3 id="teams-none">{t("noTeamTitle")}</h3>
      </section>
      <section aria-labelledby="teams-join">
        <h3 id="teams-join">{t("join")}</h3>
      </section>
    </div>
  );
}
