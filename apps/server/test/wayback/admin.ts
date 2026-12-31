import { createHash } from "node:crypto";

import type { SwitchKey } from "@domino-poker/shared";

import type { Rows } from "./database.js";
import type { Account, Server } from "./server.js";

/** What the admin does in the panel of a release. Accounts are deleted and banned there and nowhere else. */
export interface Admin {
  /** Fills a purse. */
  pay(who: Account, coins: number): Promise<void>;
  deleteAccount(who: Account): Promise<void>;
  ban(who: Account): Promise<void>;
  turn(key: SwitchKey, on: boolean): Promise<void>;
  /** What a page of the panel shows. */
  look(path: string): Promise<unknown>;
}

const SESSION = "way-back";
const SIGNED_IN = { cookie: `admin_session=${SESSION}; admin_csrf=${SESSION}`, "x-csrf-token": SESSION };
const HOUR_MS = 3_600_000;
/** The panel takes no more coins in one step. */
const AT_ONCE = 100_000_000;
const reason = "The way back";

/** To sign in, the admin needs a number out of a mail. Here the session is written down as the server does it then. `now`: what its clock says. */
export async function adminOf(server: Server, rows: Rows, now = Date.now()): Promise<Admin> {
  await rows(
    "INSERT INTO admin_sessions (token_hash, created_at, last_used_at, expires_at) VALUES ($1, $2, $2, $3) ON CONFLICT DO NOTHING",
    [createHash("sha256").update(SESSION).digest("hex"), now, now + HOUR_MS]
  );
  const about = async (who: Account): Promise<string> => `/admin/players/${await idOf(rows, who)}`;
  return {
    pay: async (who, coins) => {
      for (let left = coins; left > 0; left -= AT_ONCE) await server.send(SIGNED_IN, `${await about(who)}/coins`, { delta: Math.min(left, AT_ONCE), reason });
    },
    deleteAccount: async (who) => void (await server.send(SIGNED_IN, await about(who), undefined, "DELETE")),
    ban: async (who) => void (await server.send(SIGNED_IN, `${await about(who)}/ban`, { reason, kind: "permanent" })),
    turn: async (key, on) => void (await server.send(SIGNED_IN, "/admin/switches", { key, on, reason })),
    look: (path) => server.send(SIGNED_IN, path)
  };
}

export async function idOf(rows: Rows, { name }: Account): Promise<string> {
  const [user] = await rows<{ id: string }>("SELECT id FROM users WHERE username = $1", [name]);
  return user!.id;
}
