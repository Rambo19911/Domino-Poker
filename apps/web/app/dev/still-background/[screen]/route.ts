import { readFile } from "node:fs/promises";
import { join } from "node:path";

const SCREENS: readonly string[] = ["lobby", "mp-lobby", "sp-room", "mp-room"];
const STOPPED = "<style>*{animation-play-state:paused!important}</style>";

/**
 * A background of the default theme with its motion stopped, for the browser tests
 * (`STILL_BACKGROUNDS=on`, see `next.config.ts`): without a graphics card the moving one
 * leaves the page 8 frames a second. Not on the public site, like all of `/dev`.
 */
export async function GET(_request: Request, { params }: { readonly params: Promise<{ readonly screen: string }> }): Promise<Response> {
  const { screen } = await params;
  if (process.env.NODE_ENV === "production" || !SCREENS.includes(screen)) return new Response(null, { status: 404 });
  const svg = await readFile(join(process.cwd(), "public/assets/backgrounds", `${screen}.svg`), "utf8");
  return new Response(svg.replace(/<\/svg>\s*$/u, `${STOPPED}</svg>`), { headers: { "content-type": "image/svg+xml" } });
}
