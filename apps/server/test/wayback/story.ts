import type { Rows } from "./database.js";
import type { Server } from "./server.js";

/**
 * What happens to some players while the releases take turns on one database: the live one, the new one, the live one
 * again, as after `deploy.sh --rollback`, and the new one again. Every `yield` ends a turn and gives the next server:
 *
 *   story("a gift", async function* (live, rows) {
 *     const ann = await live.register("ann");
 *     const next = yield;       // the new release: what it brings is used
 *     const liveAgain = yield;  // nothing is lost or in the way, and players do something here too
 *     const nextAgain = yield;  // all of it is still true, and nothing is paid twice
 *   });
 *
 * A story stays when its release is live, and is then told by two releases that both know what it is about. So it never
 * asks that the live release does not know something, only that nothing of the players' is lost.
 */
export interface Story {
  readonly name: string;
  readonly tell: (live: Server, rows: Rows) => AsyncGenerator<void, void, Server>;
}

export const story = (name: string, tell: Story["tell"]): Story => ({ name, tell });
