// The site's public images, made from the raw pictures `tests/e2e/public-shots.spec.ts` takes.
//
//   node scripts/public-images.mjs take teams      takes the pictures of Teams anew and makes their files
//   node scripts/public-images.mjs take            all pictures
//   node scripts/public-images.mjs <folder> teams  only makes the files, from the raw pictures in the folder
//
// The word is one that the names of the raw pictures begin with, and that stands in the title of the test that takes them.
// `take` builds the client with all games on (a production build: a development server draws its own badge into the page)
// and starts it, the game server and a PostgreSQL in Docker by itself, on the ports of the e2e tests (`E2E_WEB_PORT`,
// `E2E_SERVER_PORT`). The server and the packages have to be built, and a second checkout names its browser (`PW_CHROMIUM_PATH`).
//
// What is written, under `apps/web/public/images`:
// - the screenshots the public pages show, each at 1440 and 800 px wide (WebP);
// - a sharing image for each game, 1200×630 (JPEG): a real screenshot and the game's emblem,
//   nothing drawn. The sizes are declared in `apps/web/lib/site.ts` (`SHARING_IMAGES`) and
//   `apps/web/lib/publicContent.ts`, and tests hold the declarations against these files.
// Under `apps/web/public/assets/teams/page` the scenes of the page about Teams: the pictures that stand for the game's films.
// And README's pictures, under `Screenshots/`, as they were taken.
//
// `sharp` is the server's dependency (avatars); this script borrows it.

import { spawn, spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

import { serverPort, webPort } from "../tests/e2e/ports.ts";
import { withDatabases } from "./test-database.mjs";

const [source, what = ""] = process.argv.slice(2);
if (source === undefined) {
  console.error("usage: node scripts/public-images.mjs take|<folder with the raw pictures> [which ones, by their first word]");
  process.exit(2);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = source === "take" ? await take() : source;

/** The raw pictures, in a folder of their own, whose name is given back. */
async function take() {
  const folder = await mkdtemp(join(tmpdir(), "public-shots-"));
  const env = {
    ...process.env,
    ...{ CUP_E2E: "1", CLASSIC_E2E: "1", FIVES_E2E: "1", PUBLIC_SHOTS_DIR: folder },
    ...{ NEXT_PUBLIC_CUP_MODE: "on", NEXT_PUBLIC_CLASSIC_MODE: "on", NEXT_PUBLIC_CLASSIC_FIVES: "on" },
    NEXT_PUBLIC_MP_WS_URL: `ws://127.0.0.1:${serverPort}/ws`
  };
  const run = (command, more = {}) => {
    const { status } = spawnSync(command, { cwd: root, env: { ...env, ...more }, shell: true, stdio: "inherit" });
    if (status !== 0) throw new Error(`${command} failed`);
  };
  run("npm run build --workspace apps/web");
  // Not through npm: on Windows only npm would end with it, and not the client.
  const client = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "apps/web", "--hostname=127.0.0.1", `--port=${webPort}`], { cwd: root, env, stdio: "inherit" });
  try {
    await untilAnswers(`http://127.0.0.1:${webPort}/`, client);
    await withDatabases(["e2e"], (address) => run(`npx playwright test public-shots --grep "${what}"`, { E2E_DATABASE_URL: address("e2e") }));
  } finally {
    client.kill();
  }
  console.log(`The raw pictures are in ${folder}`);
  return folder;
}

async function untilAnswers(address, client) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (client.exitCode !== null) throw new Error("the client did not start: is its port free?");
    if ((await fetch(address).catch(() => undefined))?.ok) return;
    await sleep(500);
  }
  throw new Error(`${address} does not answer`);
}

const publicDir = join(root, "apps/web/public");
const out = join(publicDir, "images");
const emblems = join(publicDir, "assets/images");
const readme = join(root, "Screenshots");

/** The screenshots a public page shows: the raw picture and the name its two files have. */
const SCREENSHOTS = [
  { from: "lobby.png", slug: "domino-poker-single-player-lobby" },
  { from: "bidding.png", slug: "domino-poker-bidding-phase" },
  { from: "trick.png", slug: "domino-poker-trick-play" },
  { from: "boss-arena.png", slug: "domino-poker-boss-arena" },
  { from: "store-season.png", slug: "domino-poker-store-season" },
  { from: "table-gifts.png", slug: "domino-poker-table-gifts" },
  { from: "teams.png", slug: "teams" },
  { from: "league.png", slug: "league" },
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
  ...["league", "league-table", "classic-lobby", "multiplayer-lobby", "leaderboard", "leaderboard-analyst", "leaderboard-teams", "daily-puzzles", "settings", "rules-singleplayer", "rules-multiplayer", "friends", "letters", "teams", "teams-founding", "player-card", "crystal-cave-table", "crystal-cave-lobby"],
  ...["store-tiles", "store-frames", "store-themes", "profile-avatars", "statistics", "match-analyst"]
];

/** The emblem over a table: on the right, clear of the scoreboard above it. */
const OVER_TABLE = { size: 320, left: 848, top: 294 };
/** Clear of the pyramid's bottom row too, which is wider than any other table's middle. */
const BY_PYRAMID = { size: 290, left: 873, top: 320 };
/** The sharing images that are one picture: a table of a game with its emblem over it, the crystal of a team, as it is, with its ten bonuses in the light of its last level, and the stairs of the league's levels, as they are. */
const SHARED = [
  { from: "trick-share.png", emblem: "domino_poker_logo.webp", to: "domino-poker-open-graph.jpg" },
  { from: "classic-table-share.png", emblem: "classic-domino.webp", to: "classic-domino-open-graph.jpg" },
  { from: "pyramid-table-share.png", emblem: "daily-pyramid.webp", to: "daily-pyramid-open-graph.jpg", over: BY_PYRAMID },
  { from: "fives-table-share.png", emblem: "all-fives.webp", to: "all-fives-open-graph.jpg" },
  { from: "teams-share.png", to: "teams-open-graph.jpg" },
  { from: "league-share.png", to: "league-open-graph.jpg" }
];
/**
 * The cup's sharing image: its lobby two columns wide, and the emblem beside it on the
 * lobby's own background colour (read from the picture's corner, not chosen here).
 */
const CUP_ARENA = { from: "cup-arena-share.png", emblem: "weekly-cup-emblem.webp", to: "weekly-cup-open-graph.jpg", emblemSize: 290 };

/** The scenes of the page about Teams: the picture that stands for each film, and the file the page has of it. */
const SCENES = [
  { from: "film/V01-crest-poster.webp", to: "crest.webp" },
  { from: "film/V02-safe-poster.webp", to: "bank.webp" },
  { from: "film/V03-crystal-poster.webp", to: "crystal.webp" },
  { from: "films/B25-crystal-slam-poster.webp", to: "bonuses.webp" },
  { from: "film/V04-podium-poster.webp", to: "rank.webp" }
];
/** Twice as large as the page shows them (`apps/web/lib/teams/rulesPage.ts` says it too, and a test holds the files against that). */
const SCENE = { width: 880, height: 600 };

const isWanted = (picture) => picture.startsWith(what);
const report = async (file) => console.log(`${file}  ${(await stat(join(out, file))).size} bytes`);
const emblem = (name, size) => sharp(join(emblems, name)).resize(size, size).png().toBuffer();
const jpeg = (image, file) => image.jpeg({ quality: 88, mozjpeg: true }).toFile(join(out, file));

await mkdir(out, { recursive: true });

for (const { from, slug } of SCREENSHOTS.filter(({ from }) => isWanted(from))) {
  for (const width of WIDTHS) {
    const file = `${slug}-${width}.webp`;
    await sharp(join(shots, from)).resize({ width }).webp({ quality: 68, effort: 6 }).toFile(join(out, file));
    await report(file);
  }
}

for (const { from, emblem: name, to, over = OVER_TABLE } of SHARED.filter(({ from }) => isWanted(from))) {
  const picture = sharp(join(shots, from)).resize(SHARE.width, SHARE.height);
  await jpeg(name === undefined ? picture : picture.composite([{ input: await emblem(name, over.size), left: over.left, top: over.top }]), to);
  await report(to);
}

if (isWanted("teams")) {
  const page = join(publicDir, "assets/teams/page");
  await mkdir(page, { recursive: true });
  for (const { from, to } of SCENES) {
    // Clear ground round what is in the picture is left out, so that all stand equally large and on one line.
    const seen = sharp(join(publicDir, "assets/teams", from)).trim({ threshold: 8 });
    await seen.resize({ ...SCENE, fit: "contain", position: "bottom", background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 82, effort: 6 }).toFile(join(page, to));
    console.log(`assets/teams/page/${to}  ${(await stat(join(page, to))).size} bytes`);
  }
}

if (isWanted(CUP_ARENA.from)) {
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

for (const [from, to] of [...Object.entries(README_NAMES), ...README_OWN.map((name) => [name, name])].filter(([from]) => isWanted(from))) {
  const file = join(readme, `${to}.png`);
  // README names it: a name that is not there yet is a slip of the pen.
  await access(file);
  const picture = sharp(join(shots, `${from}.png`));
  await (from === "boss-arena" ? picture.resize({ width: 1440 }) : picture).png({ compressionLevel: 9 }).toFile(file);
  console.log(`Screenshots/${to}.png  ${(await stat(file)).size} bytes`);
}
