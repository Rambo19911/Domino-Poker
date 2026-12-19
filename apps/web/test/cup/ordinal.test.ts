import { describe, expect, it } from "vitest";

import { cupFormat } from "../../lib/cup/format";
import { ORDINAL_FORMS } from "../../lib/cup/ordinal";
import { locales, type Locale } from "../../lib/i18n";
import { intlLocale } from "../../lib/text/translate";

const CODES = locales.map((entry) => entry.code as Locale);

describe("a place as each language writes it", () => {
  it("is an English ordinal: 1st, 2nd, 3rd, 4th, and the teens and the twenties too", () => {
    const place = cupFormat("en").place;
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 112].map(place)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "112th"]);
  });

  it("is the natural short form elsewhere", () => {
    expect(cupFormat("lv").place(3)).toBe("3.");
    expect(cupFormat("de").place(2)).toBe("2.");
    expect([1, 2].map(cupFormat("fr").place)).toEqual(["1re", "2e"]);
    expect([1, 2, 3, 11].map(cupFormat("sv").place)).toEqual(["1:a", "2:a", "3:e", "11:e"]);
    expect([3, 4, 13].map(cupFormat("uk").place)).toEqual(["3-є", "4-е", "13-е"]);
    expect(cupFormat("es").place(3)).toBe("3.º");
    expect(cupFormat("nl").place(3)).toBe("3e");
    expect(cupFormat("ro").place(3)).toBe("3");
  });

  it.each(CODES)("%s: writes the number for every place, and only the forms its ordinal rules can pick", (code) => {
    const rules = new Intl.PluralRules(intlLocale(code), { type: "ordinal" });
    const place = cupFormat(code).place;
    const picked = new Set<string>();
    for (let n = 1; n <= 300; n += 1) {
      const written = place(n);
      expect(written.startsWith(String(n)), `${code} ${n}: ${written}`).toBe(true);
      expect(written).not.toMatch(/[{}]/u);
      picked.add(rules.select(n));
    }
    for (const form of Object.keys(ORDINAL_FORMS[code])) {
      expect(form === "other" || picked.has(form), `${code}.${form}`).toBe(true);
    }
  });
});
