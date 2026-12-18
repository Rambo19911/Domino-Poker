import { describe, expect, it } from "vitest";

import { intlLocale, pluralForm, translator } from "../../lib/text/translate";

const messages = {
  title: "Weekly Cup",
  fee: "Entry fee: {fee}",
  twice: "{name} and {name} again, then {other}",
  tables: { one: "{count} table", other: "{count} tables" }
} as const;

describe("translator: a text by its key, with its placeholders filled", () => {
  const t = translator("en", messages);

  it("returns a text without placeholders as it is", () => {
    expect(t("title")).toBe("Weekly Cup");
  });

  it("puts a value where its name stands, every time the name stands", () => {
    expect(t("twice", { name: "Anna", other: "Ben" })).toBe("Anna and Anna again, then Ben");
  });

  it("writes a number the way the app's language writes it, not the device's", () => {
    expect(t("fee", { fee: 20_000 })).toBe("Entry fee: 20,000");
    expect(translator("de", messages)("fee", { fee: 20_000 })).toBe("Entry fee: 20.000");
    expect(translator("lv", messages)("fee", { fee: 20_000 }).replace(/\s/gu, " ")).toBe("Entry fee: 20 000");
  });

  it("leaves a text given as a string alone, digits included", () => {
    expect(t("fee", { fee: "20000" })).toBe("Entry fee: 20000");
  });

  it("leaves a placeholder nobody filled visible, so the gap is seen", () => {
    expect(t("fee")).toBe("Entry fee: {fee}");
  });

  it("chooses the plural form by the count and fills it", () => {
    expect(t("tables", { count: 1 })).toBe("1 table");
    expect(t("tables", { count: 75 })).toBe("75 tables");
    expect(t("tables", { count: 1250 })).toBe("1,250 tables");
  });
});

describe("pluralForm: the form a language needs for a count", () => {
  const galds = { zero: "galdu", one: "galds", other: "galdi" };
  const stol = { one: "stół", few: "stoły", many: "stołów", other: "stołu" };
  const stul = { one: "stůl", few: "stoly", other: "stolů" };

  it("Latvian: 1 and 21 take one, 0 and 10 to 20 take zero, the rest other", () => {
    expect([0, 1, 2, 10, 11, 21, 22, 30].map((count) => pluralForm("lv", galds, count))).toEqual([
      "galdu",
      "galds",
      "galdi",
      "galdu",
      "galdu",
      "galds",
      "galdi",
      "galdu"
    ]);
  });

  it("Polish: one, few for 2 to 4 but not 12 to 14, many for the rest", () => {
    expect([1, 2, 4, 5, 12, 22, 25].map((count) => pluralForm("pl", stol, count))).toEqual([
      "stół",
      "stoły",
      "stoły",
      "stołów",
      "stołów",
      "stoły",
      "stołów"
    ]);
  });

  it("Czech: one, few for 2 to 4, other from 5 on", () => {
    expect([1, 3, 5, 22].map((count) => pluralForm("cs", stul, count))).toEqual(["stůl", "stoly", "stolů", "stolů"]);
  });

  it("falls back to the other form when a language's form is not written", () => {
    expect(pluralForm("pl", { other: "x" }, 2)).toBe("x");
  });

  it("Norwegian is asked for as Bokmål and English as British", () => {
    expect(pluralForm("no", { one: "bord", other: "bord!" }, 1)).toBe("bord");
    expect(pluralForm("en", { one: "table", other: "tables" }, 1)).toBe("table");
  });
});

describe("intlLocale: the tag Intl is asked with", () => {
  it("reads the app's English as British and its Norwegian as Bokmål; every other code is its own tag", () => {
    expect(intlLocale("en")).toBe("en-GB");
    expect(intlLocale("no")).toBe("nb");
    expect(intlLocale("lv")).toBe("lv");
    expect(intlLocale("sv")).toBe("sv");
  });
});
