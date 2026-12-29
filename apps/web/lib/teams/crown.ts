import type { PublicKey, social } from "@domino-poker/shared";

import { isOwnLine } from "./lines";

type Line = social.TeamLine;

/** Who leads the team now, and who did before; null: nobody knows (any more). */
export interface NewLeader {
  readonly from: PublicKey | null;
  readonly to: PublicKey | null;
  /** Who has handed it over; null: nobody did, the game chose. */
  readonly by: PublicKey | null;
  /** Of the line that tells it. */
  readonly seq: number;
}

/** What the lines `isNew` of tell of a new leader; of several changes, from the first who led to the last. */
export function newLeaderIn(lines: readonly Line[], isNew: (line: Line) => boolean): NewLeader | null {
  const told = lines.flatMap((line) => (line.kind === "leader" && isNew(line) ? [line] : []));
  const [first, last] = [told[0], told.at(-1)];
  if (first === undefined || last === undefined) return null;
  return { from: first.by?.u ?? leaderBefore(lines, first.seq), to: last.player.u, by: last.by?.u ?? null, seq: last.seq };
}

/** Who led as this line was written, as far as what is kept tells it. */
function leaderBefore(lines: readonly Line[], seq: number): PublicKey | null {
  const line = lines.filter((one) => one.seq < seq && (one.kind === "leader" || one.kind === "created")).at(-1);
  return line !== undefined && "player" in line ? line.player.u : null;
}

/** Up to which line all is read when the reader has seen `seen`: with a new leader in their own lines right after it, these too. */
export function readWithOwn(lines: readonly Line[], seen: number, me: PublicKey | undefined): number {
  const after = lines.filter(({ seq }) => seq > seen);
  const next = after.findIndex((line) => !isOwnLine(line, me));
  const own = next < 0 ? after : after.slice(0, next);
  return own.some(({ kind }) => kind === "leader") ? own.at(-1)!.seq : seen;
}
