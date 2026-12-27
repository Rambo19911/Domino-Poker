import { expect } from "vitest";

import type { Account, Server } from "../server.js";
import { story } from "../story.js";

export default story("when an account was last here", async function* (live, rows) {
  /** 0: never, as far as is known. */
  const lastSeen = async ({ name }: Account): Promise<number> => {
    const [row] = await rows<{ at: string | null }>("SELECT last_seen_at AS at FROM users WHERE username = $1", [name]);
    return Number(row!.at);
  };
  const comes = async (server: Server, account: Account): Promise<number> => {
    const came = Date.now();
    await server.ask(account, "/auth/me");
    // The page does not wait for it to be written.
    await expect.poll(() => lastSeen(account), { message: `when ${account.name} was last here` }).toBeGreaterThanOrEqual(came);
    return lastSeen(account);
  };
  const ann = await live.register("ann");

  const next = yield;
  const seen = await comes(next, ann);

  const liveAgain = yield;
  await liveAgain.ask(await liveAgain.signIn(ann), "/auth/me");
  const ben = await liveAgain.register("ben");
  expect(await lastSeen(ann), "when ann was last here").toBeGreaterThanOrEqual(seen);

  const nextAgain = yield;
  expect(await lastSeen(ann), "when ann was last here").toBeGreaterThanOrEqual(seen);
  await comes(nextAgain, ann);
  await comes(nextAgain, ben);
});
