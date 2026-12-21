import type { en } from "./en";

/** What every language's Classic texts must be: the English keys, each a text. */
export type ClassicMessages = { readonly [Key in keyof typeof en]: string };
