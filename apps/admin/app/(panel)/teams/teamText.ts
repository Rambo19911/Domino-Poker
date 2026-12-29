import type { TeamMovement } from "@/lib/api";

/** The words of the pages of the teams. */

const DELETED = "a deleted account";
const NOBODY = "—";

/** One row of the books in words. `who` and `by` are players where the server knows them, and words where it does not. */
export interface MovementText {
  readonly what: string;
  readonly who: TeamMovement["member"] | string;
  readonly by: TeamMovement["by"] | string;
}

const LINES: Readonly<Record<string, (row: TeamMovement, isAtTheEnd: boolean) => MovementText>> = {
  deposit: ({ member }) => ({ what: "Put in", who: member ?? DELETED, by: NOBODY }),
  grant: ({ member, by }) => (member !== null && member.id === by?.id ? { what: "Taken by the leader", who: member, by: NOBODY } : { what: "Given by the leader", who: member ?? DELETED, by: by ?? DELETED }),
  share: ({ member, by }, isAtTheEnd) =>
    isAtTheEnd ? { what: "Share as the team closed", who: member ?? DELETED, by: NOBODY } : { what: "Share on being removed", who: member ?? DELETED, by: by ?? DELETED },
  burned: ({ by }) => ({ what: "Burned as the team closed: it could go to nobody", who: NOBODY, by: by ?? NOBODY }),
  income: () => ({ what: "Paid by the crystal", who: NOBODY, by: NOBODY })
};

/** A reason that is added later is shown as it is written in the books. */
export function movementText(row: TeamMovement, closedAt: number | null): MovementText {
  return LINES[row.reason]?.(row, closedAt !== null && row.at >= closedAt) ?? { what: row.reason, who: row.member ?? NOBODY, by: row.by ?? NOBODY };
}

/** What the server has against a new name or tag. */
const PROBLEMS: Readonly<Record<string, (what: "name" | "tag") => string>> = {
  taken: (what) => `Another team has this ${what}, or one that looks like it.`,
  too_short: (what) => `The ${what} is too short.`,
  too_long: (what) => `The ${what} is too long.`,
  sign: (what) => `The ${what} has a sign in it that may not be there.`,
  two_alphabets: (what) => `The ${what} mixes Latin and Cyrillic letters.`,
  not_allowed: (what) => `The ${what} has a blocked word in it, is a name of the house, or has hardly a letter.`
};
const OTHERS: Readonly<Record<string, string>> = {
  closed: "The team has closed meanwhile: nothing can be changed any more.",
  not_found: "There is no such team any more."
};

export function refusalText(code: string): string {
  const [, what, problem] = /^(name|tag)_(.+)$/u.exec(code) ?? [];
  return PROBLEMS[problem ?? ""]?.(what as "name" | "tag") ?? OTHERS[code] ?? `Refused by the server: ${code}.`;
}
