import type { PluralForms } from "../../text/translate";

import type { en } from "./en";

/** What every language's Classic texts must be: the English keys, a text where English has a text, plural forms where it has those. */
export type ClassicMessages = {
  readonly [Key in keyof typeof en]: (typeof en)[Key] extends string ? string : PluralForms;
};
