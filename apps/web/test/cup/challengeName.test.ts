import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { cupMessagesOf } from "../../lib/cup/texts";

/**
 * The tournament is called the Weekly Challenge wherever people read it (the
 * owner renamed the Weekly Challenge). The old word for "cup" in each language, as
 * it is spelled in any of its forms: no text may still say it.
 */
const OLD_WORD: Record<Locale, RegExp> = {
  en: /\bcups?\b/iu,
  lv: /kaus/iu,
  et: /karika/iu,
  lt: /taur[eėę]/iu,
  pl: /puchar/iu,
  de: /pokal|\bcup\b/iu,
  fr: /\bcoupes?\b/iu,
  es: /\bcopas?\b/iu,
  sv: /\bcup/iu,
  no: /\bcup/iu,
  fi: /cup/iu,
  da: /cup/iu,
  it: /copp[ae]/iu,
  nl: /beker/iu,
  cs: /pohár/iu,
  uk: /кубо?к/iu,
  ro: /\bcup[aăe]/iu,
  pt: /taç/iu,
  sk: /pohár/iu,
  hu: /kup[aá]/iu,
  be: /куба?к/iu
};

/** Texts that may keep the old word, and why. None does: every one was renamed. */
const EXCEPTIONS: Partial<Record<Locale, readonly string[]>> = {};

/** Every text of a language, a plural form by form, as `key` or `key.form`. */
function textsOf(locale: Locale): readonly (readonly [string, string])[] {
  return Object.entries(cupMessagesOf(locale)).flatMap(([key, value]) =>
    typeof value === "string" ? [[key, value] as const] : Object.entries(value).map(([form, text]) => [`${key}.${form}`, String(text)] as const)
  );
}

describe("the tournament's name", () => {
  it.each(locales.map(({ code }) => [code]))("no %s text still calls it a cup", (locale) => {
    const left = textsOf(locale)
      .filter(([key, text]) => OLD_WORD[locale].test(text) && !(EXCEPTIONS[locale] ?? []).includes(key))
      .map(([key, text]) => `${key}: ${text}`);
    expect(left).toEqual([]);
  });

  it("is the Weekly Challenge in English and Nedēļas izaicinājums in Latvian", () => {
    expect(cupMessagesOf("en").title).toBe("Weekly Challenge");
    expect(cupMessagesOf("lv").title).toBe("Nedēļas izaicinājums");
  });

  it("calls its lobby the Challenge Lobby in English and Izaicinājumu istaba in Latvian, the same way wherever it is named", () => {
    expect(cupMessagesOf("en").ttLeaveGo).toBe("Challenge Lobby");
    expect(cupMessagesOf("en").ttResultLobby).toBe("Challenge Lobby");
    expect(cupMessagesOf("en").ttLeaveTitle).toBe("Back to the Challenge Lobby?");
    expect(cupMessagesOf("lv").ttLeaveGo).toBe("Izaicinājumu istaba");
    expect(cupMessagesOf("lv").ttResultLobby).toBe("Izaicinājumu istaba");
    expect(cupMessagesOf("lv").ttLeaveTitle).toBe("Atpakaļ uz Izaicinājumu istabu?");
  });
});
