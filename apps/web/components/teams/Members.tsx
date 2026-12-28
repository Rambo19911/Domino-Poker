import type { InTeam, PartProps } from "../../lib/teams/parts";

/** Who is in the team. */
export function Members({ t }: PartProps<InTeam>) {
  return (
    <section aria-labelledby="teams-members">
      <h3 id="teams-members">{t("members")}</h3>
    </section>
  );
}
