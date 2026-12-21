import type { en } from "./en";

/** What every language's texts of the public rules page must be: the English keys, each a text. */
export type ClassicPageMessages = { readonly [Key in keyof typeof en]: string };
