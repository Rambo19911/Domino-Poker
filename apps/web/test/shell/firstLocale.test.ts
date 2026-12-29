import { describe, expect, it } from "vitest";

import { firstLocale } from "../../lib/shell/firstLocale";

// The language a player is met in: what the player chose, then the public page the player
// read, then the browser's own languages, then English.

const ORIGIN = "https://domino-poker.com";
const met = (seen: Partial<Parameters<typeof firstLocale>[0]>) => firstLocale({ kept: null, page: "", origin: ORIGIN, languages: [], ...seen });

describe("the first language", () => {
  it("is the one the player chose, whatever else speaks for another", () => {
    expect(met({ kept: "fi", page: "https://domino-poker.com/lv", languages: ["de-DE"] })).toBe("fi");
  });

  it("is the one of the public page the player comes from", () => {
    expect(met({ page: "https://domino-poker.com/lv", languages: ["de-DE"] })).toBe("lv");
    expect(met({ page: "https://domino-poker.com/pt#coins", languages: ["de-DE"] })).toBe("pt");
  });

  it("is not read from another site's address, nor from an address that names no language", () => {
    expect(met({ page: "https://www.pagat.com/lv/other", languages: ["de-DE"] })).toBe("de");
    expect(met({ page: "https://domino-poker.com/", languages: ["de-DE"] })).toBe("de");
    expect(met({ page: "https://domino-poker.com/404", languages: ["de-DE"] })).toBe("de");
    expect(met({ page: "https://domino-poker.com.lv/", languages: ["de-DE"] })).toBe("de");
  });

  it("is found also where the browser tells nothing of the page before", () => {
    expect(met({ page: undefined, languages: ["de-DE"] })).toBe("de");
  });

  it("is the first of the browser's languages the game speaks", () => {
    expect(met({ languages: ["ja-JP", "pt-BR", "en-US"] })).toBe("pt");
    expect(met({ languages: ["LV"] })).toBe("lv");
  });

  it("is Norwegian for both written forms of Norwegian", () => {
    expect(met({ languages: ["nb-NO", "en"] })).toBe("no");
    expect(met({ languages: ["nn"] })).toBe("no");
  });

  it("is English when nothing names a language of the game", () => {
    expect(met({})).toBe("en");
    expect(met({ kept: "klingon", languages: ["ja", "zh-CN"] })).toBe("en");
    expect(met({ kept: "constructor", page: "https://domino-poker.com/toString", languages: ["valueOf"] })).toBe("en");
  });
});
