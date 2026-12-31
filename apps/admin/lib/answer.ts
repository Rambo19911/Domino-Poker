import type { Answer } from "./api";

/** Why there is no data. */
export type NoAnswer = Exclude<Answer<unknown>, { readonly kind: "view" }>;

/** What a page knows of one question. Neither `view` nor `trouble`: the answer is on its way. */
export interface Known<View> {
  /** What was asked for, where the question changes: a page of a list, a number of days. */
  readonly asked: string;
  /** What the server said last. */
  readonly view: View | undefined;
  /** Why it said nothing, or nothing newer than `view`. */
  readonly trouble: NoAnswer | null;
}

export const NOTHING_KNOWN: Known<never> = { asked: "", view: undefined, trouble: null };

/** While there is no answer, what the server said last stays, but only of the same question. */
export function learn<View>(known: Known<View>, answer: Answer<View>, asked = ""): Known<View> {
  if (answer.kind === "view") return { asked, view: answer.view, trouble: null };
  return { asked, view: known.asked === asked ? known.view : undefined, trouble: answer };
}

/** For a page that never shows the answer to another question, not even while the new one is on its way. */
export const onlyOf = <View>(known: Known<View>, asked: string): Known<View> => (known.asked === asked ? known : NOTHING_KNOWN);

export const isOnItsWay = ({ view, trouble }: Known<unknown>): boolean => view === undefined && trouble === null;

/** For a part that says itself how it looks without data. `undefined`: on its way; `null`: there is none, and why stands above. */
export const shownOf = <View>({ view, trouble }: Known<View>): View | null | undefined => (view === undefined && trouble !== null ? null : view);

export function whyText(why: NoAnswer, refusalText = (code: string): string => `Refused by the server: ${code}.`): string {
  switch (why.kind) {
    case "away":
      return "The server does not answer.";
    case "signed_out":
      return "You are signed out.";
    case "refused":
      return refusalText(why.error);
  }
}

const failed = (code: string): string => `Failed: ${code}`;

/**
 * Why a press did not do its work. Without an answer it may have done it: `look` says where the admin sees that.
 */
export const notDone =
  (look: string, refusalText = failed) =>
  (why: NoAnswer): string => {
    switch (why.kind) {
      case "away":
        return `The server did not answer, so it is not known whether this was done. ${look}`;
      case "signed_out":
        return "You are signed out. Sign in and try again.";
      case "refused":
        return refusalText(why.error);
    }
  };

/** For what the page itself shows. */
export const OPEN_AGAIN = "Open the page again to see.";
