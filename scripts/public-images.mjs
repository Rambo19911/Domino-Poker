// The site's public images, made from the raw pictures `tests/e2e/public-shots.spec.ts` takes.
//
//   1. Build the client with all games on and start it and the game server on the e2e ports
//      (a production build: a development server draws its own badge into the page):
//        NEXT_PUBLIC_CUP_MODE=on NEXT_PUBLIC_CLASSIC_MODE=on NEXT_PUBLIC_CLASSIC_FIVES=on npm run build -w apps/web
//   2. Take the raw pictures:
//        CUP_E2E=1 CLASSIC_E2E=1 FIVES_E2E=1 E2E_DATABASE_URL=<a PostgreSQL> PUBLIC_SHOTS_DIR=<folder> npx playwright test public-shots
//   3. Make the files:
//        node scripts/public-images.mjs <folder>
//
// What is written, under `apps/web/public/images`:
// - the screenshots the public pages show, each at 1440 and 800 px wide (WebP);
// - a sharing image for each game, 1200×630 (JPEG): a real screenshot and the game's emblem,
//   nothing drawn. The sizes are declared in `apps/web/lib/site.ts` (`SHARING_IMAGES`) and
//   `apps/web/lib/publicContent.ts`, and tests hold the declarations against these files.
// And README's pictures, under `Screenshots/`, as they were taken. A window none of whose signs
// has changed (the Store's other tabs, the profile, the Match Analyst) has no raw picture and stays.
//
// `sharp` is the server's dependency (avatars); this script borrows it.

import { access, mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const shots = process.argv[2];
if (shots === undefined) {
  console.error("usage: node scripts/public-images.mjs <folder with the raw pictures>");
  process.exit(2);
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../apps/web/public");
const out = join(publicDir, "images");
const emblems = join(publicDir, "assets/images");
const readme = join(publicDir, "../../../Screenshots");

/** The screenshots a public page shows: the raw picture and the name its two files have. */
const SCREENSHOTS = [
  { from: "lobby.png", slug: "domino-poker-single-player-lobby" },
  { from: "bidding.png", slug: "domino-poker-bidding-phase" },
  { from: "trick.png", slug: "domino-poker-trick-play" },
  { from: "boss-arena.png", slug: "domino-poker-boss-arena" },
  { from: "store-season.png", slug: "domino-poker-store-season" },
  { from: "table-gifts.png", slug: "domino-poker-table-gifts" },
  { from: "classic-table.png", slug: "classic-domino-table" },
  { from: "pyramid-table.png", slug: "daily-pyramid-table" },
  { from: "fives-table.png", slug: "all-fives-table" }
];
const WIDTHS = [1440, 800];

const SHARE = { width: 1200, height: 630 };
/** README's pictures: the raw one and the file under `Screenshots/`, where the two are not called alike. */
const README_NAMES = {
  lobby: "main-menu",
  bidding: "gameplay-bidding",
  trick: "gameplay-trick",
  "classic-table": "classic-table",
  "fives-table": "all-fives-table",
  "pyramid-table": "daily-pyramid",
  "daily-wheel": "daily-wheel",
  "domino-tree": "domino-tree",
  "boss-arena": "boss-arena",
  "store-season": "store-club",
  "table-gifts": "table-gifts"
};
const README_OWN = [
  ...["season-winter-lobby", "season-spring-table", "season-summer-table", "season-autumn-table"],
  ...["weekly-challenge-lobby", "weekly-challenge-arena", "weekly-challenge-bracket", "weekly-challenge-table", "weekly-challenge-final"],
  ...["classic-lobby", "multiplayer-lobby", "leaderboard", "settings", "rules-singleplayer", "rules-multiplayer", "friends", "player-card"]
];

/** The emblem over a table: on the right, clear of the scoreboard above it. */
const OVER_TABLE = { size: 320, left: 848, top: 294 };
/** Clear of the pyramid's bottom row too, which is wider than any other table's middle. */
const BY_PYRAMID = { size: 290, left: 873, top: 320 };
/** The sharing images of the games that are played at a table. */
const TABLES = [
  { from: "trick-share.png", emblem: "domino_poker_logo.webp", to: "domino-poker-open-graph.jpg" },
  { from: "classic-table-share.png", emblem: "classic-domino.webp", to: "classic-domino-open-graph.jpg" },
  { from: "pyramid-table-share.png", emblem: "daily-pyramid.webp", to: "daily-pyramid-open-graph.jpg", over: BY_PYRAMID },
  { from: "fives-table-share.png", emblem: "all-fives.webp", to: "all-fives-open-graph.jpg" }
];
/**
 * The cup's sharing image: its lobby two columns wide, and the emblem beside it on the
 * lobby's own background colour (read from the picture's corner, not chosen here).
 */
const CUP_ARENA = { from: "cup-arena-share.png", emblem: "weekly-cup-emblem.webp", to: "weekly-cup-open-graph.jpg", emblemSize: 290 };

const report = async (file) => console.log(`${file}  ${(await stat(join(out, file))).size} bytes`);
const emblem = (name, size) => sharp(join(emblems, name)).resize(size, size).png().toBuffer();
const jpeg = (image, file) => image.jpeg({ quality: 88, mozjpeg: true }).toFile(join(out, file));

await mkdir(out, { recursive: true });

for (const { from, slug } of SCREENSHOTS) {
  for (const width of WIDTHS) {
    const file = `${slug}-${width}.webp`;
    await sharp(join(shots, from)).resize({ width }).webp({ quality: 68, effort: 6 }).toFile(join(out, file));
    await report(file);
  }
}

for (const { from, emblem: name, to, over = OVER_TABLE } of TABLES) {
  const table = sharp(join(shots, from)).resize(SHARE.width, SHARE.height);
  await jpeg(table.composite([{ input: await emblem(name, over.size), left: over.left, top: over.top }]), to);
  await report(to);
}

{
  const arena = sharp(join(shots, CUP_ARENA.from));
  const { width, height } = await arena.metadata();
  if (height !== SHARE.height || width >= SHARE.width) throw new Error(`${CUP_ARENA.from}: expected ${SHARE.height} px high and narrower than ${SHARE.width}`);
  const [r, g, b] = await arena.clone().extract({ left: 0, top: height - 1, width: 1, height: 1 }).raw().toBuffer();
  const beside = SHARE.width - width;
  const canvas = sharp({ create: { width: SHARE.width, height: SHARE.height, channels: 3, background: { r, g, b } } });
  await jpeg(
    canvas.composite([
      { input: await arena.png().toBuffer(), left: 0, top: 0 },
      {
        input: await emblem(CUP_ARENA.emblem, CUP_ARENA.emblemSize),
        left: width + Math.round((beside - CUP_ARENA.emblemSize) / 2),
        top: Math.round((SHARE.height - CUP_ARENA.emblemSize) / 2)
      }
    ]),
    CUP_ARENA.to
  );
  await report(CUP_ARENA.to);
}

for (const [from, to] of [...Object.entries(README_NAMES), ...README_OWN.map((name) => [name, name])]) {
  const file = join(readme, `${to}.png`);
  // README names it: a name that is not there yet is a slip of the pen.
  await access(file);
  const picture = sharp(join(shots, `${from}.png`));
  await (from === "boss-arena" ? picture.resize({ width: 1440 }) : picture).png({ compressionLevel: 9 }).toFile(file);
  console.log(`Screenshots/${to}.png  ${(await stat(file)).size} bytes`);
}
