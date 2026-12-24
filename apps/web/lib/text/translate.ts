import type { Locale } from "../i18n";

/**
 * Texts with placeholders and plural forms.
 *
 * A message is a string with `{name}` placeholders, or a set of plural forms of
 * such strings. `translator(locale, messages)` gives `t(key, params)`: it picks
 * the plural form the language needs for `count`, fills the placeholders, and
 * writes numbers the way the app's language writes them.
 */

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

/** The forms a language needs; `other` always exists and stands in for a form that is not written. */
export type PluralForms = { readonly other: string } & {
  readonly [Category in Exclude<PluralCategory, "other">]?: string;
};

export type Message = string | PluralForms;

/** A number is formatted in the app's language; a string is put in as it is. */
export type TextParams = Readonly<Record<string, string | number>>;

type PluralKey<M> = { [K in keyof M]: M[K] extends string ? never : K }[keyof M];

export interface Translate<M> {
  <K extends Exclude<keyof M, PluralKey<M>>>(key: K, params?: TextParams): string;
  <K extends PluralKey<M>>(key: K, params: TextParams & { readonly count: number }): string;
}

/**
 * The tag `Intl` is asked with. The app's `en` is British (a 24-hour clock,
 * day before month) and its `no` is Bokmål; every other code is its own tag.
 */
export function intlLocale(locale: Locale): string {
  if (locale === "en") return "en-GB";
  return locale === "no" ? "nb" : locale;
}

/**
 * The tags for what Belarusian has the same as Ukrainian: how lists are joined, how numbers are
 * written and which form a number takes. Chrome knows no Belarusian, and would do it in the
 * browser's own language. Not for names of months and days, which differ.
 */
export function intlTags(locale: Locale): string[] {
  return locale === "be" ? ["be", "uk"] : [intlLocale(locale)];
}

export function pluralForm(locale: Locale, forms: PluralForms, count: number): string {
  return forms[new Intl.PluralRules(intlTags(locale)).select(count)] ?? forms.other;
}

export function translator<M extends { readonly [K in keyof M]: Message }>(locale: Locale, messages: M): Translate<M> {
  const numbers = new Intl.NumberFormat(intlTags(locale));
  return (key: keyof M, params: TextParams = {}): string => {
    const message: Message = messages[key];
    const template = typeof message === "string" ? message : pluralForm(locale, message, Number(params.count));
    return template.replace(/\{(\w+)\}/gu, (placeholder, name: string) => {
      const value = params[name];
      if (value === undefined) return placeholder;
      return typeof value === "number" ? numbers.format(value) : value;
    });
  };
}
