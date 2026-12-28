import type { InTeam, PartProps } from "../../lib/teams/parts";

/** What waits for the leader: who wants to join, and who asks for coins. */
export function Requests({ t }: PartProps<InTeam>) {
  return (
    <section aria-labelledby="teams-requests">
      <h3 id="teams-requests">{t("requests")}</h3>
    </section>
  );
}
