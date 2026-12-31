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
const TAGS_AND_ENDS = new RegExp(`${TAGS.source}|</\\w+>`, "gu");
const isWindow = (tag: string): boolean => /^<\w*Dialog\b/u.test(tag) || /data-frame/u.test(tag) || (/role="dialog"/u.test(tag) && /\bglass\b/u.test(tag));
const classesOf = (tag: string): string[] => /className=(?:"([^"]*)"|\{([^\n]*))/u.exec(tag)?.slice(1).join(" ").match(/[A-Za-z][\w-]*/gu) ?? [];

const files = readdirSync(join(web, "components"), { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => ({ name: name.replaceAll("\\", "/"), source: read("components", name) }));
const windows = files.flatMap(({ source }) => [...source.matchAll(TAGS)].map(([tag]) => tag)).filter(isWindow);
const isOff = (tag: string): boolean => /\b(?:data-)?frame="off"/u.test(tag);
const framed = new Set(windows.filter((tag) => !isOff(tag)).flatMap(classesOf));
framed.delete("glass");

/** Every stylesheet without its comments, those of the seasons among them. */
const stylesheets = readdirSync(join(web, "styles"), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".css"))
  .map((file) => ({ file: file.replaceAll("\\", "/"), css: read("styles", file).replace(/\/\*[\s\S]*?\*\//gu, "") }));
const rules = stylesheets
  .filter(({ file }) => file !== "window-frame.css")
  .flatMap(({ file, css }) =>
    [...css.matchAll(/([^{};]+)\{([^{}]*)\}/gu)].flatMap(([, selectors, body]) =>
      selectors!.split(/,(?![^(]*\))/u).map((selector) => ({ file, selector: selector.trim(), body: body! }))
    )
  );
/** Whether a rule is for a framed window itself, not for what is in it. */
const isForWindow = (selector: string): boolean => {
  const itself = selector.replace(/:(?:has|not)\((?:[^()]|\([^()]*\))*\)/gu, "").split(/[\s>+~]+/u).at(-1)!;
  return [...itself.matchAll(/\.([\w-]+)/gu)].some(([, name]) => framed.has(name!));
};
/** What stands between an element's opening tag, which ends at `from`, and its closing one. */
function insideOf(source: string, tag: string, from: number): string {
  if (tag.endsWith("/>")) return "";
  const name = /^<(\w+)/u.exec(tag)![1]!;
  let open = 1;
  for (const { 0: found, index } of source.slice(from).matchAll(TAGS_AND_ENDS)) {
    if (found === `</${name}>`) open -= 1;
    else if (found.startsWith("<") && !found.endsWith("/>") && new RegExp(`^<${name}\\b`, "u").test(found)) open += 1;
    if (open === 0) return source.slice(from, from + index);
  }
  throw new Error(`${tag} is not closed`);
}
const told = ({ file, selector }: { readonly file: string; readonly selector: string }): string => `${file}: ${selector}`;

/** The panels that stay on the screen, by the file that draws them, each by its first class. No single run of a browser opens them all. */
const STAYING: Readonly<Record<string, readonly string[]>> = {
  "InfoPanel.tsx": ["infoPanel"],
  "around/AroundPanel.tsx": ["infoPanel"],
  "boss/BossTickets.tsx": ["bossChallenge", "bossPoints"],
  "classic/ClassicPanel.tsx": ["classicPanel"],
  "classic/FivesPanel.tsx": ["classicPanel"],
  "classic/rooms/ClassicLobby.tsx": ["classicRoomsCorners", "classicRoomsEmpty", "classicRoomsEmpty"],
  "classic/rooms/ClassicRoomTable.tsx": ["classicChatDock", "classicMoment"],
  "cup/CupOverview.tsx": ["cupCorners", "cupCorners"],
  "cup/table/CupTableScreen.tsx": ["cupTableChatDock"],
  "mp/MpDesktopLobby.tsx": ["mpColumn", "mpColumn", "mpColumn"],
  "mp/MpDesktopTable.tsx": ["infoPanel"],
  "pyramid/PyramidLayer.tsx": ["cupPanel"],
  "pyramid/PyramidPanel.tsx": ["classicPanel"],
  "teams/TeamsLayer.tsx": ["cupPanel"]
};
const cornered = files.flatMap(({ name, source }) =>
  [...source.matchAll(TAGS)].filter(([tag]) => tag.includes('data-frame="corners"')).map(({ 0: tag, index }) => ({ name, first: classesOf(tag)[0]!, inside: insideOf(source, tag, index + tag.length) }))
);

describe("the corners of the panels that stay on the screen", () => {
  it("are on every one of them, and on nothing else: not on a chat itself, which is a window on a phone", () => {
    const found: Record<string, string[]> = {};
    for (const { name, first } of cornered) (found[name] ??= []).push(first);
    for (const names of Object.values(found)) names.sort();
    expect(found).toEqual(STAYING);
  });

  it("have nothing framed inside them", () => {
    expect(cornered.filter(({ inside }) => [...inside.matchAll(TAGS)].some(([tag]) => isWindow(tag) && !isOff(tag))).map(({ name, first }) => `${name}: ${first}`)).toEqual([]);
  });

  it("leave the upper two free in Teams, where the crest and the cross stand, and have none there on a phone, whose screen it fills", () => {
    const frame = read("styles", "window-frame.css");
    const lists = [...frame.matchAll(/:where\(([^{}]*\.teamsLayer \.cupPanel[^{}]*)\)\s*\{([^}]*)\}/gu)];
    expect(lists.map(([, , body]) => body!.replace(/\s+/gu, " ").trim())).toEqual(["--frame-tl: none; --frame-tr: none;", "--frame-size: 44px;", "--frame-lines: none;"]);
    const phone = frame.indexOf("@media (max-width: 820px) {");
    expect(phone).toBeGreaterThan(-1);
    expect(lists[2]!.index).toBeGreaterThan(phone);
  });

  it("have their sizes from window-frame.css alone", () => {
    expect(rules.filter(({ body }) => /--frame-size\s*:/u.test(body)).map(told)).toEqual([]);
  });

  it("are of silver where the screen is violet, of each season's own metal in its look, and of gold everywhere else and in every look that is bought", () => {
    const lines = rules.filter(({ body }) => /--frame-line\s*:/u.test(body));
    expect(lines.filter(({ file }) => !file.startsWith("seasons/")).map(told)).toEqual(["tokens.css: :root:not([data-theme]) .mpLobby"]);
    expect(lines.map(told)).toContain('seasons/winter.css: [data-theme="winter"]');
  });
});

describe("the frame of a window", () => {
  it("is drawn over the surface of every window, and is off only for a small menu, a notice and a phone's sheet", () => {
    const sheets = [...read("app", "globals.css").matchAll(/@import "\.\.\/styles\/([\w-]+)\.css"/gu)].map(([, name]) => name);
    expect(sheets.indexOf("window-frame")).toBeGreaterThan(sheets.indexOf("glass"));
    for (const name of ["alertDialog", "storeDialog", "playerCardDialog", "rulesDialog", "leaderboardDialog", "giftDialog"]) expect([...framed]).toContain(name);
    expect(windows.filter(isOff).map((tag) => classesOf(tag).find((name) => name !== "glass")).sort()).toEqual(["bidDialog", "callNotice", "cupGridDetails", "cupTableChatSheet", "cupTableChatSheet", "moreMenuItems", "mplChatOverlay", "notice", "onTheWay", "reactionMenu"]);
  });

  it("has both pseudo-elements to itself", () => {
    expect(rules.filter(({ selector }) => /::(?:before|after)$/u.test(selector) && isForWindow(selector.replace(/::\w+$/u, ""))).map(told)).toEqual([]);
  });

  it("has what a season leaves on it from that season alone: without one, its ordinary edge", () => {
    expect(read("styles", "window-frame.css")).toMatch(/\n\.glass:where\([^{]*\{\s*border-image:\s*var\(--cap-image, none\)/u);
    // The build writes `border-image: none` as nothing at all, and the picture stays: `border-image-source: none` is kept.
    expect(stylesheets.map(({ file }) => file)).toContain("seasons/winter.css");
    expect(stylesheets.filter(({ css }) => /border-image:\s*none/u.test(css)).map(({ file }) => file)).toEqual([]);
  });

  it("stays where it is: what is long scrolls inside a window, never the window", () => {
    expect(rules.filter(({ selector, body }) => isForWindow(selector) && !selector.includes("::") && /(?:^|;)\s*overflow(?:-y)?\s*:[^;]*\b(?:auto|scroll)\b/u.test(body)).map(told)).toEqual([]);
  });
});
