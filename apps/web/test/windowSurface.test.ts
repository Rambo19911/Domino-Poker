import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every window has one surface, and glass.css alone says what it is: solid while Glass is off,
 * glass by the player's settings while it is on. Read from the sources, so that a window made
 * tomorrow is held to it too.
 */

const web = join(import.meta.dirname, "..");
const componentsDir = join(web, "components");

/** What has a ground or a blur of its own by intent, and why. */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  cupPanel: "the layer of the cup, the bosses and Teams fills the screen: a place, not a window",
  classicRoomsPanel: "the open rooms' layer fills the screen: a place, not a window",
  victory: "who has won is shown over the table itself, on no window",
  firstTop: "the scene of the first time on 0-0 fills the screen with a picture of its own: glass behind it would be drawn for nobody"
};

const sources = readdirSync(componentsDir, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => ({ name, text: readFileSync(join(componentsDir, name), "utf8") }));

/** The tags of a component or an element, each up to its end. */
function tags(text: string, opening: RegExp): string[] {
  return [...text.matchAll(opening)].map(({ index }) => {
    let depth = 0;
    let at = index;
    for (; at < text.length; at += 1) {
      if (text[at] === "{") depth += 1;
      if (text[at] === "}") depth -= 1;
      if (text[at] === ">" && depth === 0 && text[at - 1] !== "=") break;
    }
    return text.slice(index, at + 1);
  });
}
/** The classes a tag may have, from its `className`, whichever way it is written. */
const classesOf = (tag: string): string[] => /className=(?:"([^"]*)"|\{([^\n]*))/u.exec(tag)?.slice(1).join(" ").match(/[A-Za-z][\w-]*/gu) ?? [];

/** Classes that say how glass is, or how a window behaves: no window is named by them. */
const isGlass = (name: string): boolean => /^glass(?:-|$)/u.test(name);
const windows = new Set(
  sources.flatMap(({ text }) => [
    ...tags(text, /<(?:\w*Dialog)\b/gu).flatMap(classesOf),
    ...tags(text, /<[a-z]\w*\b/gu).map(classesOf).filter((classes) => classes.includes("glass")).flat()
  ])
);
windows.delete("glass");

interface Rule {
  readonly file: string;
  readonly selector: string;
  readonly body: string;
}
const rules: Rule[] = readdirSync(join(web, "styles"))
  .filter((name) => name.endsWith(".css"))
  .flatMap((file) => {
    const css = readFileSync(join(web, "styles", file), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/gu)].flatMap(([, selectors, body]) =>
      selectors!.trim().split(/,(?![^(]*\))/u).map((selector) => ({ file, selector: selector.trim(), body: body! }))
    );
  });
/** The classes of the element itself a rule is for, without those it stands in or has in it. */
const subjectOf = (selector: string): string[] => {
  const bare = selector.replace(/:(?:has|not)\((?:[^()]|\([^()]*\))*\)/gu, "");
  return bare.includes("::") ? [] : [...bare.split(/[\s>+~]+/u).at(-1)!.matchAll(/\.([\w-]+)/gu)].map(([, name]) => name!);
};
const tells = ({ file, selector }: Rule): string => `${file}: ${selector}`;

describe("the surface of a window", () => {
  it("knows the windows", () => {
    for (const name of ["alertDialog", "bidDialog", "storeDialog", "playerCardDialog", "reviewDialog", "leaderboardDialog", "soundPanel", "cupTableChatSheet", "mplChatOverlay", "installBanner", "dailyTooltip", "mpConnBanner", "classicHint"]) expect([...windows]).toContain(name);
  });

  it("is said by glass.css alone: no window has a ground, a see-through or a blur of its own", () => {
    const own = rules.filter(({ file, selector, body }) =>
      file !== "glass.css" &&
      subjectOf(selector).some((name) => (windows.has(name) || isGlass(name)) && !(name in EXCEPTIONS)) &&
      /(?:^|;)\s*(?:background(?:-color|-image)?|(?:-webkit-)?backdrop-filter|opacity)\s*:(?!\s*[01]\s*(?:;|$))/u.test(body)
    );
    expect(own.map(tells)).toEqual([]);
  });

  it("is the only thing in the game that blurs what is behind it, but for the exceptions", () => {
    const blurs = rules.filter(({ file, selector, body }) => file !== "glass.css" && /backdrop-filter\s*:/u.test(body) && !subjectOf(selector).some((name) => name in EXCEPTIONS));
    expect(blurs.map(tells)).toEqual([]);
  });

  it("is one: no kind of glass beside it", () => {
    expect(sources.flatMap(({ name, text }) => tags(text, /<\w+\b/gu).flatMap(classesOf).filter((one) => isGlass(one) && one !== "glass").map((kind) => `${name}: ${kind}`))).toEqual([]);
    expect(rules.filter(({ selector }) => /\.glass-/u.test(selector)).map(tells)).toEqual([]);
  });

  it("has its thin edge where a season's picture takes the border's place, with Glass off and on", () => {
    const shadows = rules.filter(({ file, body }) => file === "glass.css" && /box-shadow\s*:/u.test(body));
    expect(shadows).toHaveLength(2);
    for (const { body } of shadows) expect(body).toMatch(/inset 0 0 0 1px var\(--window-line\)/u);
  });

  it("is on everything that opens as a dialog", () => {
    const without = sources.flatMap(({ name, text }) =>
      tags(text, /<[a-z]\w*\b/gu)
        .filter((tag) => /role="dialog"/u.test(tag))
        .map(classesOf)
        .filter((classes) => !classes.includes("glass") && !classes.some((one) => one in EXCEPTIONS))
        .map((classes) => `${name}: ${classes.join(" ")}`)
    );
    expect(without).toEqual([]);
  });
});
