import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * window-frame.css draws a window's corners and light with its `::before` and `::after`, over
 * whatever is in it. Read from the sources, so that a window made tomorrow is held to it too.
 */

const web = join(import.meta.dirname, "..");
const read = (...path: string[]): string => readFileSync(join(web, ...path), "utf8");

/** Every element and component as it is opened, with what is in its braces. */
const TAGS = /<(?:\w*Dialog|[a-z]\w*)\b(?:[^<>{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*>/gu;
const isWindow = (tag: string): boolean => /^<\w*Dialog\b/u.test(tag) || /data-frame/u.test(tag) || (/role="dialog"/u.test(tag) && /\bglass\b/u.test(tag));
const classesOf = (tag: string): string[] => /className=(?:"([^"]*)"|\{([^\n]*))/u.exec(tag)?.slice(1).join(" ").match(/[A-Za-z][\w-]*/gu) ?? [];

const windows = readdirSync(join(web, "components"), { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .flatMap((name) => [...read("components", name).matchAll(TAGS)].map(([tag]) => tag))
  .filter(isWindow);
const isOff = (tag: string): boolean => /\b(?:data-)?frame="off"/u.test(tag);
const framed = new Set(windows.filter((tag) => !isOff(tag)).flatMap(classesOf));
framed.delete("glass");

const rules = readdirSync(join(web, "styles"))
  .filter((file) => file.endsWith(".css") && file !== "window-frame.css")
  .flatMap((file) =>
    [...read("styles", file).replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{};]+)\{([^{}]*)\}/gu)].flatMap(([, selectors, body]) =>
      selectors!.split(/,(?![^(]*\))/u).map((selector) => ({ file, selector: selector.trim(), body: body! }))
    )
  );
/** Whether a rule is for a framed window itself, not for what is in it. */
const isForWindow = (selector: string): boolean => {
  const itself = selector.replace(/:(?:has|not)\((?:[^()]|\([^()]*\))*\)/gu, "").split(/[\s>+~]+/u).at(-1)!;
  return [...itself.matchAll(/\.([\w-]+)/gu)].some(([, name]) => framed.has(name!));
};
const told = ({ file, selector }: { readonly file: string; readonly selector: string }): string => `${file}: ${selector}`;

describe("the frame of a window", () => {
  it("is drawn over the surface of every window, and is off only for a small menu and a phone's sheet", () => {
    const sheets = [...read("app", "globals.css").matchAll(/@import "\.\.\/styles\/([\w-]+)\.css"/gu)].map(([, name]) => name);
    expect(sheets.indexOf("window-frame")).toBeGreaterThan(sheets.indexOf("glass"));
    for (const name of ["alertDialog", "storeDialog", "playerCardDialog", "rulesDialog", "leaderboardDialog", "giftDialog"]) expect([...framed]).toContain(name);
    expect(windows.filter(isOff).map((tag) => classesOf(tag).find((name) => name !== "glass")).sort()).toEqual(["bidDialog", "cupGridDetails", "cupTableChatSheet", "cupTableChatSheet", "mplChatOverlay", "reactionMenu"]);
  });

  it("has both pseudo-elements to itself", () => {
    expect(rules.filter(({ selector }) => /::(?:before|after)$/u.test(selector) && isForWindow(selector.replace(/::\w+$/u, ""))).map(told)).toEqual([]);
  });

  it("has what a season leaves on it from that season alone: without one, its ordinary edge", () => {
    expect(read("styles", "window-frame.css")).toMatch(/\n\.glass:where\([^{]*\{\s*border-image:\s*var\(--cap-image, none\)/u);
    // The build writes `border-image: none` as nothing at all, and the picture stays: `border-image-source: none` is kept.
    const lost = readdirSync(join(web, "styles")).filter((file) => /border-image:\s*none/u.test(read("styles", file).replace(/\/\*[\s\S]*?\*\//gu, "")));
    expect(lost).toEqual([]);
  });

  it("stays where it is: what is long scrolls inside a window, never the window", () => {
    expect(rules.filter(({ selector, body }) => isForWindow(selector) && !selector.includes("::") && /(?:^|;)\s*overflow(?:-y)?\s*:[^;]*\b(?:auto|scroll)\b/u.test(body)).map(told)).toEqual([]);
  });
});
