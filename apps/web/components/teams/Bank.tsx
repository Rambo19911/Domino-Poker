import type { InTeam, PartProps } from "../../lib/teams/parts";

/** The coins of the team. */
export function Bank({ t }: PartProps<InTeam>) {
  return (
    <section aria-labelledby="teams-bank">
      <h3 id="teams-bank">{t("bank")}</h3>
    </section>
  );
}
