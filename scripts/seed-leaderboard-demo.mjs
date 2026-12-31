// Dev tool — seeds a SEPARATE demo SQLite DB with fake leaderboard players for
// manual/visual QA of the LeaderboardDialog. NOT used by build or deploy (its own test:
// apps/server/test/leaderboard/seedLeaderboardDemo.test.ts); never run
// against the real data/dev.sqlite. Deterministic (fixed timestamps + index-based
// stats), so re-running yields the same board.
//
// Usage:
//   npm run build --workspace @domino-poker/server          # build dist (storage + passwords)
//   node scripts/seed-leaderboard-demo.mjs                   # -> ./data/seed-demo.sqlite (110 players + Demo/demopass123)
//   DATABASE_URL=./data/seed-demo.sqlite LEADERBOARD_REFRESH_MS=0 SERVER_PORT=4000 \
//     node apps/server/dist/index.js                         # serve the demo board on :4000
//
// The demo DB lives under ./data (gitignored); delete data/seed-demo.sqlite* to reset.
// The server's own storage makes the tables and writes the accounts, so the server starts on
// what stands here. A file on which it ends with "duplicate column name" is from an older
// version of this script: delete it once.
import { hashPassword } from "../apps/server/dist/auth/passwords.js";
import { SqliteStorage } from "../apps/server/dist/storage/SqliteStorage.js";

const DB_PATH = "./data/seed-demo.sqlite";
const storage = new SqliteStorage({ filename: DB_PATH });

const NAMES = [
  "Rihards", "Anna", "Jānis", "Elīna", "Mārtiņš", "Laura", "Kārlis", "Sofija",
  "Edgars", "Līga", "Toms", "Katrīna", "Roberts", "Madara", "Dāvis", "Alise",
  "SuperLongDominoChampion2026", "X", "GandrīzNeuzvaramaisSpēlētājs", "Mia"
];

/** Writes one player; one that is already there gets its name, picture, games and language back. */
async function seedPlayer(id, username, passwordHash, avatar, games, wins, language) {
  const profile = { username, usernameNorm: username.toLowerCase(), avatar, updatedAt: 1000 };
  const created = await storage.createUser({ id, ...profile, passwordHash, createdAt: 1000 });
  if (created === "conflict" && (await storage.updateUserProfile(id, profile)) !== "updated") {
    throw new Error(`The name ${username} belongs to another account: delete ${DB_PATH}* and run this again.`);
  }
  await storage.adminSetUserStats(id, { gamesPlayed: games, wins, losses: games - wins }, 1000);
  await storage.setUserLanguage(id, language, 1000);
}

const COUNT = 110;
for (let i = 0; i < COUNT; i += 1) {
  const id = `seed-${String(i).padStart(3, "0")}`;
  const base = NAMES[i % NAMES.length];
  const username = i < NAMES.length ? base : `${base}_${i}`;
  const avatar = `avatar-${String((i % 38) + 1).padStart(2, "0")}`;
  const games = 10 + ((i * 7) % 40) + (i % 3 === 0 ? 60 : 0); // some 70..109 games (3-digit too)
  const rate = Math.max(0.02, Math.min(0.99, 0.96 - i * 0.008));
  const wins = Math.round(games * rate);
  const lang = i % 3 === 0 ? "lv" : "en";
  await seedPlayer(id, username, "scrypt$16384$8$1$AA==$AA==", avatar, games, wins, lang);
}

// A real login-able demo account placed OUTSIDE top 100 (low win rate) so you can
// log in and see the "your position" bottom panel. Username: Demo / Password: demopass123
// 2 of 20 games won (10%) -> ranks below top 100.
await seedPlayer("demo-account", "Demo", await hashPassword("demopass123"), "avatar-05", 20, 2, "en");

await storage.close();
console.log(`Seeded ${COUNT + 1} players into ${DB_PATH} (incl. login-able Demo / demopass123)`);
