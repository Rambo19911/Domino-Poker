import { defaultLocale, isLocale } from "../i18n";
import { formatNumber } from "./format";

/** A number as the screen's language writes it; `localeCode` is the one the app's labels carry. */
export function numberFor({ localeCode }: { readonly localeCode: string }, value: number): string {
  return formatNumber(isLocale(localeCode) ? localeCode : defaultLocale, value);
}
