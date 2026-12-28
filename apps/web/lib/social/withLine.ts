import type { social } from "@domino-poker/shared";

/**
 * The chat of a team as `GET /teams/chat` gave it, with a line that came since. `null`: one before it is missing, so the
 * chat has to be asked for again. Two servers can send in another order than was written, and nothing is sent twice.
 */
export function withLine(lines: readonly social.TeamLine[], line: social.TeamLine): readonly social.TeamLine[] | null {
  const last = lines.at(-1);
  if (last === undefined || line.seq > last.seq + 1) return null;
  return line.seq <= last.seq ? lines : [...lines, line];
}
