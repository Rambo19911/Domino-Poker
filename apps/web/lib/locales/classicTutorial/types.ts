import type { en } from "./en";

/** What every language's hints must be: the English keys, each a text. */
export type TutorialMessages = { readonly [Key in keyof typeof en]: string };
