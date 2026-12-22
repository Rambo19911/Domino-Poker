import { describe, expect, it } from "vitest";

import { fromTranslatedHtml, toTranslatableHtml } from "../../src/releaseNotes/noteMarkup.js";

const name = (text: string): string => `<span translate="no">${text}</span>`;

describe("a note's text on its way to the translator", () => {
  it("marks the names that stay, bold, and everything that only looks like markup", () => {
    expect(toTranslatableHtml("**Weekly Cup**: <b>chat</b> & more in Classic Domino, Domino Poker, Domino Slots and the Weekly Challenge")).toBe(
      `<b>${name("Weekly Cup")}</b>: &lt;b&gt;chat&lt;/b&gt; &amp; more in ${name("Classic Domino")}, ${name("Domino Poker")}, ${name("Domino Slots")} and the ${name("Weekly Challenge")}`
    );
  });
});

describe("a translation on its way back", () => {
  it.each([
    ["names and bold", `<b>${name("Weekly Cup")}</b>: tērzēšana`, "**Weekly Cup**: tērzēšana"],
    ["spaces that moved into the bold", "Jauns<b> logs </b>ir", "Jauns **logs** ir"],
    ["entities, once", "l&#39;ami &quot;x&quot; &lt;b&gt; &amp;lt; &#x27;y&#x27; &gt;", "l'ami \"x\" <b> &lt; 'y' >"],
    ["a tag in another case and with attributes", '<B class="x">a</B> b', "**a** b"],
    ["line breaks", "a\n  b c ", "a b c"],
    ["two bold parts", "<b>a</b> un <b>b</b>", "**a** un **b**"],
    ["an entity it does not know", "a &nope; b", "a &nope; b"]
  ])("keeps %s", (_what, html, text) => {
    expect(fromTranslatedHtml(html)).toBe(text);
  });

  it.each([
    ["without its end", "<b>a b", "a b"],
    ["without its beginning", "a</b> b", "a b"],
    ["around nothing", "a<b></b> b", "a b"],
    ["with a loose pair of stars", "<b>a</b> ** b", "a b"]
  ])("drops bold %s whole, never half", (_what, html, text) => {
    expect(fromTranslatedHtml(html)).toBe(text);
  });
});
