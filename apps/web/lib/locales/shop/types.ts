import type { en } from "./en";

/** What every language's store texts must be: the English keys, a text for each. */
export type ShopMessages = { readonly [Key in keyof typeof en]: string };
