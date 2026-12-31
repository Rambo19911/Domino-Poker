// The screenshots the public pages show.
//
// Pure and server-safe: only constants. Each screenshot is two files,
// `public/images/<slug>-800.webp` and `<slug>-1440.webp`, made from a picture of the
// running game (`scripts/public-images.mjs`).

/** The widths every screenshot has a file of. */
export const SCREENSHOT_WIDTHS = [800, 1440] as const;
export type ScreenshotWidth = (typeof SCREENSHOT_WIDTHS)[number];

/** A screenshot's files, and the REAL size of the one a page names as `src`: a test reads it from the file itself. */
export interface ScreenshotFile {
  readonly slug: string;
  readonly width: ScreenshotWidth;
  readonly height: number;
}

/** Ekrānattēls ar lokalizētu `alt` un redzamu parakstu. */
export interface PublicImage extends ScreenshotFile {
  /** Apraksts tiem, kas attēlu neredz. Nedublē redzamo parakstu. */
  readonly alt: string;
  /** Redzams paskaidrojošs teksts zem attēla. */
  readonly caption: string;
}

// Ģeometrija ir valodneatkarīga, tāpēc glabāta VIENU reizi: ja izmēri būtu pa valodām,
// tie laika gaitā atšķirtos.
export const SCREENSHOT_FILES = {
  lobby: { slug: "domino-poker-single-player-lobby", width: 1440, height: 971 },
  bidding: { slug: "domino-poker-bidding-phase", width: 1440, height: 791 },
  trick: { slug: "domino-poker-trick-play", width: 1440, height: 757 },
  bosses: { slug: "domino-poker-boss-arena", width: 1440, height: 810 },
  store: { slug: "domino-poker-store-season", width: 1440, height: 810 },
  gifts: { slug: "domino-poker-table-gifts", width: 1440, height: 810 },
  teams: { slug: "teams", width: 1440, height: 810 },
  league: { slug: "league", width: 1440, height: 810 },
  classicTable: { slug: "classic-domino-table", width: 1440, height: 757 },
  pyramidTable: { slug: "daily-pyramid-table", width: 1440, height: 810 },
  fivesTable: { slug: "all-fives-table", width: 1440, height: 757 }
} as const satisfies Record<string, ScreenshotFile>;

/** The address of a screenshot's file of the given width. */
export function screenshotSrc(slug: string, width: ScreenshotWidth): string {
  return `/images/${slug}-${width}.webp`;
}
