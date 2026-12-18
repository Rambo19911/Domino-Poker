// Seeds the test accounts of the Docker test environment. Runs INSIDE the `server`
// container (`npm run cup:up` starts it there), mounted at /cup/seed.mjs next to
// /cup/seed.json (= deploy/docker.seed.json).
//
// It uses the server's own built code, so an account is created exactly as
// POST /auth/register creates it (same validation, password hashing and signup
// bonus), but without the HTTP rate limit of 5 registrations per hour per address.
// Safe to run again: an existing account is left as it is.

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

/** Checks the seed where it enters, with the same field rules the register route uses. */
function parseAccounts(text) {
  const { accounts } = JSON.parse(text);
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error(`${SEED_FILE} must contain a non-empty "accounts" array.`);
  }
  return accounts.map((account, index) => {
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
  });
}

/** Creates the account, or confirms that the existing one still has the seeded password. */
async function seedAccount(account, auth, wallet) {
  const registered = await auth.register(account);
  if (registered.ok) {
    await wallet.grantSignupBonus(registered.user.id);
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
  await auth.logout(login.token);
  return "exists";
}

const accounts = parseAccounts(readFileSync(SEED_FILE, "utf8"));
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
    counts[await seedAccount(account, auth, wallet)] += 1;
  }
  console.log(`Seed: ${counts.created} account(s) created, ${counts.exists} already there.`);
} finally {
  await storage.close();
}
