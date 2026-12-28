"use client";

import { useEffect } from "react";

import type { CallPlace } from "../../lib/friends/callPlace";
import type { Locale } from "../../lib/i18n";
import { endOnTheWay, type WordsOnTheWay } from "../../lib/shell/onTheWay";

/**
 * Says that the page is going to the table of the link it was opened by. Always on the page, and seen only while that is
 * so (`lib/shell/onTheWay.ts`). It stands where a friend's call does, so it covers nothing that can be pressed.
 */
export function OnTheWay({ words, locale, place }: { readonly words: WordsOnTheWay; readonly locale: Locale; readonly place: CallPlace }) {
  useEffect(() => {
    const onPress = ({ target }: MouseEvent): void => {
      if (target instanceof Element && target.closest("a, button, input, select") !== null) endOnTheWay();
    };
    document.addEventListener("click", onPress);
    return () => document.removeEventListener("click", onPress);
  }, []);
  return (
    <p className="onTheWay glass" data-frame="off" data-place={place} role="status">
      <i />
      {words[locale]}
    </p>
  );
}
