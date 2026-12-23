import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import RulesPage from "../app/(public)/[locale]/rules/page";
import { INDEXED_LOCALES } from "../lib/site";
import { lightningTexts } from "../lib/store/texts";

// The rules dialogs of the game end with the one rule a player may bring to the table by
// owning something. Who reads the rules on the site must read it too.
describe("the public rules page", () => {
  for (const locale of INDEXED_LOCALES) {
    it(`tells of Lightning in the game's own words, and its contents lead there (${locale})`, async () => {
      const markup = renderToStaticMarkup(await RulesPage({ params: Promise.resolve({ locale }) }));
      const { lightning, rule } = lightningTexts(locale);
      expect(markup).toContain(`<a href="#lightning">${lightning}</a>`);
      const section = /<section[^>]*id="lightning"[^>]*>(.*?)<\/section>/su.exec(markup)?.[1];
      expect(section).toBe(`<h2>${lightning}</h2><p>${rule}</p>`);
    });
  }
});
