// Seeds the test accounts of the Docker test environment. Runs INSIDE the `server`
// container (`npm run cup:up` starts it there), mounted at /cup/seed.mjs next to
// /cup/seed.json (= deploy/docker.seed.json).
//
// It uses the server's own built code, so an account is created exactly as
// POST /auth/register creates it (same validation, password hashing and signup
// bonus), but without the HTTP rate limit of 5 registrations per hour per address.
// Every account also gets `extraCoins` from the seed file on top of the signup bonus,
// once, so it can pay a Weekly Cup entry fee several times over.
// Safe to run again: an existing account is left as it is, and gets no coins twice.

import { readFileSync } from "node:fs";

const SERVER_DIST = "/app/apps/server/dist";
const SEED_FILE = "/cup/seed.json";

const [config, storageModule, authService, authStore, authFields, walletService, coinStore] =
  await Promise.all(
    [
      "config.js",
      "storage/index.js",
      "auth/AuthService.js",
      "auth/AuthStore.js",
      "auth/authFields.js",
      "wallet/WalletService.js",
      "storage/CoinStore.js"
    ].map((file) => import(`${SERVER_DIST}/${file}`))
  );

/** The ledger key of the seed's coins: one grant per account, however often the seed runs. */
const EXTRA_COINS_REF = "cup-seed-extra-coins";

/** Checks the seed where it enters, with the same field rules the register route uses. */
function parseSeed(text) {
  const { accounts, extraCoins } = JSON.parse(text);
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error(`${SEED_FILE} must contain a non-empty "accounts" array.`);
  }
  if (!Number.isSafeInteger(extraCoins) || extraCoins < 0) {
    throw new Error(`${SEED_FILE}: "extraCoins" must be a whole number, 0 or more.`);
  }
  return { extraCoins, accounts: accounts.map(parseAccount) };
}

function parseAccount(account, index) {
  const parsed = {
    username: authFields.usernameField.safeParse(account?.username),
    email: authFields.emailField.safeParse(account?.email),
    password: authFields.passwordField.safeParse(account?.password)
  };
  for (const [field, result] of Object.entries(parsed)) {
    if (!result.success) {
      throw new Error(`${SEED_FILE}: accounts[${index}].${field} is not valid.`);
    }
  }
  return {
    username: parsed.username.data,
    email: parsed.email.data,
    password: parsed.password.data
  };
}

/**
 * Creates the account, or confirms that the existing one still has the seeded
 * password. Either way the account has its extra coins afterwards, granted once.
 */
async function seedAccount(account, extraCoins, auth, wallet) {
  const registered = await auth.register(account);
  if (registered.ok) {
    await wallet.grantSignupBonus(registered.user.id);
    await grantExtraCoins(registered.user.id, extraCoins, wallet);
    await auth.logout(registered.token);
    return "created";
  }
  if (registered.error !== "username_taken") {
    throw new Error(`${account.username}: the e-mail address belongs to another account.`);
  }
  const login = await auth.login(account);
  if (!login.ok) {
    throw new Error(
      `${account.username} exists but its password is not the seeded one. ` +
        "Run `npm run cup:reset` to start from an empty database."
    );
  }
  await grantExtraCoins(login.user.id, extraCoins, wallet);
  await auth.logout(login.token);
  return "exists";
}

/** The wallet applies one adjustment id once, so a second run grants nothing. */
async function grantExtraCoins(userId, extraCoins, wallet) {
  if (extraCoins > 0) {
    await wallet.adminAdjust(userId, EXTRA_COINS_REF, extraCoins);
  }
}

const { accounts, extraCoins } = parseSeed(readFileSync(SEED_FILE, "utf8"));
const { databaseUrl, pg } = config.loadServerConfig();
if (!storageModule.isPostgresDatabaseUrl(databaseUrl)) {
  throw new Error("The Docker test environment must use PostgreSQL (check DATABASE_URL).");
}

const storage = await storageModule.openStorage(databaseUrl, pg);
try {
  if (!authStore.isAuthStore(storage) || !coinStore.isCoinStore(storage)) {
    throw new Error("The storage does not support accounts and wallets.");
  }
  const clock = () => Date.now();
  const auth = new authService.AuthService({ store: storage, clock });
  const wallet = new walletService.WalletService({ coins: storage, clock });

  const counts = { created: 0, exists: 0 };
  for (const account of accounts) {
    counts[await seedAccount(account, extraCoins, auth, wallet)] += 1;
  }
  console.log(
    `Seed: ${counts.created} account(s) created, ${counts.exists} already there; ` +
      `each has ${extraCoins} extra coins, granted once.`
  );
} finally {
  await storage.close();
}
