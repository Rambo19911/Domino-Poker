/**
 * A place in a paid cup whose person has deleted the account. Nothing of the
 * person is kept, so nothing of them is told; but somebody sat there, so the
 * place is neither empty nor a bot's. While a cup is not settled no account in
 * it is deleted, so there a place without its person is a fault, not this.
 */

/** What stands where the name was, in every language, for a screen reader too. */
export const GONE_NAME = "—";

/** In a list of people. `u`, `n` and `a` say nothing: they are there for a page of the release before, which reads them of every row. */
export interface GonePlayer {
  readonly gone: true;
  readonly u: "";
  readonly n: typeof GONE_NAME;
  readonly a: "";
}

export const GONE_PLAYER: GonePlayer = { gone: true, u: "", n: GONE_NAME, a: "" };
