import type { Locale } from "../i18n";

/** Where the page is going, in every language: the page's first HTML has the line, and only the browser knows whose it is. */
export type WordsOnTheWay = Readonly<Record<Locale, string>>;

/** After so long nothing more is promised: the table never took half of it, on the slowest line that was tried. */
const LIMIT_MS = 60_000;

/**
 * For `EarlyScript`. Whoever comes by a link to a table sees the lobby first, on a slow line for many seconds, before the
 * game's own code comes and leads them on. That they are on the way is said from the first picture on, by a line that is
 * in the page's HTML and is seen while `<html>` has `data-on-the-way` (friends.css). It is not left behind when that code
 * does not come.
 */
export const ON_THE_WAY_SCRIPT = `
  if (/[#&]join=/.test(location.hash)) {
    const page = document.documentElement;
    const end = () => delete page.dataset.onTheWay;
    page.dataset.onTheWay = "";
    addEventListener("error", (event) => event.target instanceof HTMLScriptElement && end(), true);
    setTimeout(end, ${LIMIT_MS});
  }
`;

/** They are there, or go elsewhere. */
export function endOnTheWay(): void {
  delete document.documentElement.dataset.onTheWay;
}
