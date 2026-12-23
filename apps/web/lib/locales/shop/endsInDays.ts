import type { Locale } from "../../i18n";
import type { PluralForms } from "../../text/translate";

/** How many days a season's collection is still on sale, in the plural forms of each language. */
export const ENDS_IN_DAYS = {
  en: { one: "Ends in {count} day.", other: "Ends in {count} days." },
  lv: { one: "Beidzas pēc {count} dienas.", other: "Beidzas pēc {count} dienām." },
  et: { one: "Lõpuni on jäänud {count} päev.", other: "Lõpuni on jäänud {count} päeva." },
  lt: { one: "Baigsis po {count} dienos.", other: "Baigsis po {count} dienų." },
  pl: { one: "Kończy się za {count} dzień.", other: "Kończy się za {count} dni." },
  de: { one: "Endet in {count} Tag.", other: "Endet in {count} Tagen." },
  fr: { one: "Se termine dans {count} jour.", other: "Se termine dans {count} jours." },
  es: { one: "Termina en {count} día.", other: "Termina en {count} días." },
  sv: { one: "Avslutas om {count} dag.", other: "Avslutas om {count} dagar." },
  no: { one: "Avsluttes om {count} dag.", other: "Avsluttes om {count} dager." },
  fi: { other: "Päättyy {count} päivän kuluttua." },
  da: { one: "Slutter om {count} dag.", other: "Slutter om {count} dage." },
  it: { one: "Termina tra {count} giorno.", other: "Termina tra {count} giorni." },
  nl: { one: "Eindigt over {count} dag.", other: "Eindigt over {count} dagen." },
  cs: { one: "Končí za {count} den.", few: "Končí za {count} dny.", other: "Končí za {count} dní." },
  uk: { one: "Завершується через {count} день.", few: "Завершується через {count} дні.", many: "Завершується через {count} днів.", other: "Завершується через {count} дня." },
  ro: { one: "Se încheie în {count} zi.", few: "Se încheie în {count} zile.", other: "Se încheie în {count} de zile." },
  pt: { one: "Termina em {count} dia.", other: "Termina em {count} dias." },
  sk: { one: "Končí sa o {count} deň.", few: "Končí sa o {count} dni.", other: "Končí sa o {count} dní." },
  hu: { other: "{count} nap múlva véget ér." },
  be: { one: "Завяршаецца праз {count} дзень.", few: "Завяршаецца праз {count} дні.", many: "Завяршаецца праз {count} дзён.", other: "Завяршаецца праз {count} дня." }
} as const satisfies Record<Locale, PluralForms>;
