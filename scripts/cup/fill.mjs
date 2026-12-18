// Fills the field of the Weekly Cup with test accounts, in the Docker test
// environment only: with the six seeded accounts they make a field big enough
// to be played.
//
// Runs INSIDE the `server` container, mounted at /cup/fill.mjs:
//   npm run cup:fill            3 accounts: with the six seeded ones, the nine a cup needs
//   npm run cup:fill -- 10      10 accounts
//
// The accounts are made for the current cup and named after it
// (fill-2026-w51-01, ...). Each is created by the server's own code, exactly as
// POST /auth/register creates one, with a random password that is kept nowhere
// and printed nowhere: nobody can sign in to them. Each gets the coins for one
// entry fee, once, and is registered and checked in by the cup's own service,
// the code the cup's routes call: the fee is taken from its wallet like anyone's.
// Nobody ever connects for them, so at their tables the server plays their
// seats itself once their move clock has run out twice.
//
// Check-in exists only in the 15 minutes before the start, so:
//   - run before `npm run cup:near`, the accounts are registered only;
//   - run after it, they are registered (if they were not) and checked in.
// Safe to run again for the same cup: an account that exists is used as it is,
// nobody pays twice, and nobody gets coins twice.
// It refuses to run anywhere but in that environment (CUP_TEST_ENVIRONMENT=docker,
// which only `scripts/cup/stack.mjs fill` sets).

import { randomBytes } from "node:crypto";

const SERVER_DIST = "/app/apps/server/dist";
const DEFAULT_ACCOUNTS = 3;
const MAX_ACCOUNTS = 99;
/** The ledger key of the coins for the fee: one grant per account, however often this runs. */
const FEE_COINS_REF = "cup-fill-fee-coins";

if (process.env.CUP_TEST_ENVIRONMENT !== "docker") {
  console.error("fill.mjs is for the Docker test environment: run it with `npm run cup:fill`.");
  process.exit(2);
}

const wanted = process.argv[2] === undefined ? DEFAULT_ACCOUNTS : Number(process.argv[2]);
if (!Number.isSafeInteger(wanted) || wanted < 1 || wanted > MAX_ACCOUNTS) {
  console.error(`Usage: fill.mjs [accounts]   (a whole number from 1 to ${MAX_ACCOUNTS})`);
  process.exit(2);
}

const [config, storageModule, authService, authStore, walletService, coinStore, cupService, cupStore] = await Promise.all(
  [
    "config.js",
    "storage/index.js",
    "auth/AuthService.js",
    "auth/AuthStore.js",
    "wallet/WalletService.js",
    "storage/CoinStore.js",
    "cup/CupService.js",
    "cup/PostgresCupStore.js"
  ].map((file) => import(`${SERVER_DIST}/${file}`))
);

/** The account of this name, created now unless it exists. Its password is random and is forgotten here. */
async function account(username, storage, auth, wallet) {
  const existing = await storage.getUserByUsernameNorm(username);
  if (existing !== undefined) {
    return existing.id;
  }
  const registered = await auth.register({
    username,
    email: `${username}@cup-fill.invalid`,
    password: randomBytes(24).toString("base64url")
  });
  if (!registered.ok) {
    throw new Error(`${username} could not be created (${registered.error}).`);
  }
  await wallet.grantSignupBonus(registered.user.id);
  await auth.logout(registered.token);
  return registered.user.id;
}

/** Fails unless the cup accepted the command; returns the state of the account's entry after it. */
function entryAfter(result, username, command) {
  if (!result.ok) {
    throw new Error(`${username}: the cup refused to ${command} (${result.code}).`);
  }
  return result.view.me.entry.state;
}

const { databaseUrl, pg } = config.loadServerConfig();
if (!storageModule.isPostgresDatabaseUrl(databaseUrl)) {
  throw new Error("The Docker test environment must use PostgreSQL (check DATABASE_URL).");
}

const storage = await storageModule.openStorage(databaseUrl, pg);
const store = cupStore.PostgresCupStore.open(databaseUrl);
try {
  if (!authStore.isAuthStore(storage) || !coinStore.isCoinStore(storage)) {
    throw new Error("The storage does not support accounts and wallets.");
  }
  const clock = () => Date.now();
  const auth = new authService.AuthService({ store: storage, clock });
  const wallet = new walletService.WalletService({ coins: storage, clock });
  const service = new cupService.CupService({ store, money: wallet, clock });

  const { cup } = await service.current();
  if (cup.state !== "registration" && cup.state !== "check_in") {
    console.error(`${cup.id} is "${cup.state}": nobody can enter it any more. The next cup opens when this one is paid or refunded.`);
    process.exit(1);
  }
  const counts = { registered: 0, checked_in: 0 };
  for (let index = 1; index <= wanted; index += 1) {
    // "cup-2026-W51" gives "fill-2026-w51-01": a name the register route accepts, and its own normal form.
    const username = `fill-${cup.id.slice("cup-".length).toLowerCase()}-${String(index).padStart(2, "0")}`;
    const userId = await account(username, storage, auth, wallet);
    await wallet.adminAdjust(userId, FEE_COINS_REF, cup.entryFee);
    let state = entryAfter(await service.register(userId, cup.id), username, "register");
    if (state === "registered" && (await service.current()).cup.state === "check_in") {
      state = entryAfter(await service.checkIn(userId, cup.id), username, "check in");
    }
    counts[state] += 1;
  }
  const { cup: after } = await service.current();
  console.log(
    `${cup.id}: ${wanted} test account(s) hold a place, ${counts.checked_in} of them checked in` +
      (counts.registered > 0 ? " (check-in is not open yet: run cup:near, then cup:fill again)" : "") +
      `. The cup has ${after.entries} entries, ${after.checkedIn} checked in.`
  );
  // One line of JSON: `npm run cup:smoke -- --cup` reads it.
  console.log(JSON.stringify({ cupId: cup.id, accounts: wanted, checkedIn: counts.checked_in, entries: after.entries, fieldCheckedIn: after.checkedIn }));
} finally {
  await store.close();
  await storage.close();
}
