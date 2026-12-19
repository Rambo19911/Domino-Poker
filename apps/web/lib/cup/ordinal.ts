import type { Locale } from "../i18n";
import { intlLocale, type PluralForms } from "../text/translate";

/**
 * How each language writes a place: "3rd", "3.", "3e", "3:e", "3-є". The one
 * rule for every place the cup tells a person (decision 33): the texts only say
 * where the place goes, `{place}`, and never mark it themselves. The form is
 * chosen by the language's ordinal rules, not by its plural rules.
 */
export const ORDINAL_FORMS = {
  en: { one: "{n}st", two: "{n}nd", few: "{n}rd", other: "{n}th" },
  lv: { other: "{n}." },
  et: { other: "{n}." },
  // Lithuanian marks the case on the word, not on the number: "3 vieta".
  lt: { other: "{n}" },
  pl: { other: "{n}." },
  de: { other: "{n}." },
  // "place" is feminine: 1re place, 2e place.
  fr: { one: "{n}re", other: "{n}e" },
  es: { other: "{n}.º" },
  sv: { one: "{n}:a", other: "{n}:e" },
  no: { other: "{n}." },
  fi: { other: "{n}." },
  da: { other: "{n}." },
  it: { other: "{n}°" },
  nl: { other: "{n}e" },
  cs: { other: "{n}." },
  // "місце" is neuter: 3-є місце, 4-е місце.
  uk: { few: "{n}-є", other: "{n}-е" },
  // "locul 3": the number follows the word as it is.
  ro: { other: "{n}" },
  pt: { other: "{n}.º" },
  sk: { other: "{n}." },
  hu: { other: "{n}." },
  be: { other: "{n}-е" }
} as const satisfies Record<Locale, PluralForms>;

export function ordinal(locale: Locale, n: number): string {
  const forms: PluralForms = ORDINAL_FORMS[locale];
  const form = forms[new Intl.PluralRules(intlLocale(locale), { type: "ordinal" }).select(n)] ?? forms.other;
  return form.replace("{n}", String(n));
}
