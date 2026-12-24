import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../components/AppShell", () => ({ AppShell: () => null }));

import Page from "../app/(game)/page";

// Google reads a site's name from `WebSite` data on the home page, before anything else.
describe("the home page tells search engines the site's name", () => {
  it("has one WebSite entity with the name, the domain as the fallback, and the home address", () => {
    const markup = renderToStaticMarkup(createElement(Page));
    const scripts = [...markup.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu)].map((match) => JSON.parse(match[1] ?? ""));
    expect(scripts).toEqual([
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": "https://domino-poker.com/#website",
        name: "Domino Poker",
        alternateName: ["domino-poker.com"],
        url: "https://domino-poker.com/"
      }
    ]);
  });
});
