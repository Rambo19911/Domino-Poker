import type { en } from "./en";

/** What every language's texts of the public cup page must be: the English keys, each a text. */
export type CupPageMessages = { readonly [Key in keyof typeof en]: string };
