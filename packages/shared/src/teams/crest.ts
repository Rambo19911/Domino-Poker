/** The colours of the field and of its pattern, in red, green and blue. */
export const CREST_COLOURS = {
  emerald: [18, 137, 93],
  turquoise: [27, 163, 163],
  sapphire: [34, 89, 189],
  midnight: [31, 44, 99],
  amethyst: [116, 64, 194],
  rose: [210, 106, 148],
  ruby: [181, 32, 58],
  copper: [189, 102, 59],
  gold: [217, 168, 64],
  ivory: [239, 230, 210],
  silver: [155, 166, 178],
  black: [27, 31, 35]
} as const;
export type CrestColour = keyof typeof CREST_COLOURS;
const COLOUR_NAMES = Object.keys(CREST_COLOURS) as readonly CrestColour[];

/**
 * What a team chooses from, in the order it is offered. A code counts in these lists, and pictures of codes are kept for
 * ever: a new choice goes to the end of its list, and nothing here changes its place.
 */
export const CREST_PARTS = {
  shield: ["heater", "round", "kite", "spanish", "french", "hexagon", "lozenge", "banner"],
  pattern: ["plain", "per-pale", "per-fess", "quarterly", "chevron", "bend", "cross", "saltire", "stripes", "checks", "rays", "border"],
  figure: [
    "owl", "horse", "crown", "tile", "anchor", "lion", "wolf", "bear", "eagle", "stag", "fox", "raven",
    "dragon", "phoenix", "bull", "shark", "tower", "key", "star", "flame", "lightning", "clover", "rose", "winged-sword"
  ],
  /** The colour of the field. */
  ground: COLOUR_NAMES,
  /** The colour of its pattern. */
  accent: COLOUR_NAMES,
  frame: ["gold", "silver", "copper", "malachite", "obsidian", "laurel"]
} as const;
type CrestPart = keyof typeof CREST_PARTS;
/** Their order is that of the numbers in a code. */
const PARTS = Object.keys(CREST_PARTS) as readonly CrestPart[];

export type CrestDesign = { readonly [Part in CrestPart]: (typeof CREST_PARTS)[Part][number] };

/** Of the art: drawn anew, a design gets a code of its own, for the picture of a code never changes. */
const VERSION = "v1";

/** The design itself, as `3-7-12-4-11-2-v1`: the number of each choice in its list, the first is 1. */
export const crestCode = (design: CrestDesign): string =>
  [...PARTS.map((part) => (CREST_PARTS[part] as readonly string[]).indexOf(design[part]) + 1), VERSION].join("-");

/** The design of a code. `undefined`: nobody can have such a crest. A design has one code, so "01" is none. */
export function parseCrest(code: string): CrestDesign | undefined {
  const written = code.split("-");
  if (written.length !== PARTS.length + 1 || written.at(-1) !== VERSION) return undefined;
  const chosen = PARTS.map((part, n) => [part, CREST_PARTS[part].find((_, at) => String(at + 1) === written[n])] as const);
  return chosen.every(([, choice]) => choice !== undefined) ? (Object.fromEntries(chosen) as CrestDesign) : undefined;
}

/** The plainest crest: what a team gets in place of one that may not stay. */
export const PLAIN_CREST = "1-1-1-1-2-1-v1";

/** As wide as this and smaller a crest is shown as `smallCrest` has it, in pixels of the page. */
export const SMALL_CREST_PX = 34;

/** The code of the crest that is shown when there is little room. A laurel leaves too little of the crest in it: the plain gold frame takes its place. */
export function smallCrest(code: string): string {
  const design = parseCrest(code);
  return design?.frame === "laurel" ? crestCode({ ...design, frame: "gold" }) : code;
}

/** The widths the server has the picture of a crest in, in its pixels: `GET /teams/crest/<code>?s=<width>`. */
export const CREST_SIZES = [96, 256, 1024] as const;
export type CrestSize = (typeof CREST_SIZES)[number];
