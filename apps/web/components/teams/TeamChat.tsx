import type { InTeam, PartProps } from "../../lib/teams/parts";

/** What the team writes, and what happens in it. It has the whole height of the screen, and scrolls in itself. */
export function TeamChat({ t }: PartProps<InTeam>) {
  return <section className="tmChat" aria-label={t("chat")} />;
}
