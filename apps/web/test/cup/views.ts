import { cup, type CupErrorCode } from "@domino-poker/shared";

/**
 * Cup views for tests, built by the same shared function the server uses, so a
 * test can never hold a view the server could not send.
 */

/** Saturday 20:00 in Riga. */
export const START = Date.parse("2026-12-19T18:00:00Z");
export const OPENS = START - cup.CUP_CONFIG.checkInWindowMs;
export const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
export const FEE = cup.CUP_CONFIG.entryFee;

const CUP = cup.newCup(WEDNESDAY);

export interface ViewInput {
  readonly state?: cup.CupState;
  readonly now?: number;
  readonly entry?: cup.EntryState;
  readonly balance?: number;
  readonly standing?: cup.CupStanding;
  readonly guest?: boolean;
  readonly entries?: number;
  readonly checkedIn?: number;
}

export function viewOf(input: ViewInput = {}): cup.CupView {
  const entries = input.entries ?? 22;
  return cup.cupView({
    cup: { ...CUP, state: input.state ?? "registration" },
    field: { entries, checkedIn: input.checkedIn ?? 0 },
    now: input.now ?? WEDNESDAY,
    ...(input.guest === true
      ? {}
      : {
          account: {
            entry: input.entry === undefined ? undefined : { attempt: 1, state: input.entry },
            balance: input.balance ?? 50_000,
            standing: input.standing
          }
        })
  });
}

export const refusal = (code: CupErrorCode): { readonly kind: "refused"; readonly code: CupErrorCode } => ({
  kind: "refused",
  code
});
