// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import GameLayout from "../app/(game)/layout";
import PublicLayout from "../app/(public)/[locale]/layout";
import GlobalNotFound from "../app/global-not-found";

// A browser runs a plain script the moment it reads it, before it draws what comes after it.
// These tests do the same with the HTML the server sends, without any file of Next.js.

const content = <main>The page</main>;
const pages: readonly (readonly [string, () => ReactElement | Promise<ReactElement>])[] = [
  ["the game", () => <GameLayout>{content}</GameLayout>],
  ["a public page", () => PublicLayout({ children: content, params: Promise.resolve({ locale: "lv" }) })],
  ["the 404 page", () => <GlobalNotFound />]
];

/**
 * Runs the scripts that stand before the content, and gives back what else stands there. They
 * are read from the text: happy-dom's parser misses the end of a script that has a `<` in it.
 */
function openPage(page: ReactElement): string {
  const script = /<script[^>]*>([\s\S]*?)<\/script>/gu;
  const beforeContent = /<body>([\s\S]*?)<main/u.exec(renderToStaticMarkup(page))?.[1] ?? "no content";
  for (const [, code = ""] of beforeContent.matchAll(script)) new Function(code)();
  return beforeContent.replace(script, "");
}

const root = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  for (const name of root.getAttributeNames()) root.removeAttribute(name);
  window.__dominoInstallPromptEvent = undefined;
});

describe.each(pages)("the server's HTML of %s", (_name, page) => {
  it("puts the kept theme and the kept glass on the page before its content", async () => {
    localStorage.setItem("domino-poker-theme", "twilight");
    localStorage.setItem("domino-poker-glass", "on");

    const besideScripts = openPage(await page());

    expect(root.dataset.theme).toBe("twilight");
    expect(root.dataset.glass).toBe("on");
    expect(besideScripts).toBe("");
  });

  it("stays in the standard look when nothing is kept", async () => {
    openPage(await page());

    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.glass).toBeUndefined();
  });
});

describe("the browser's offer to install the game", () => {
  it("is caught before the content and let go once the game is installed", () => {
    openPage(<GameLayout>{content}</GameLayout>);
    let told = 0;
    window.addEventListener("domino:installprompt", () => (told += 1), { once: true });

    const offer = new Event("beforeinstallprompt", { cancelable: true });
    window.dispatchEvent(offer);

    expect(window.__dominoInstallPromptEvent === offer).toBe(true);
    expect(offer.defaultPrevented).toBe(true);
    expect(told).toBe(1);

    window.dispatchEvent(new Event("appinstalled"));
    expect(window.__dominoInstallPromptEvent).toBeUndefined();
  });
});
