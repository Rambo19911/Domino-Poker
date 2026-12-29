import { readdirSync } from "node:fs";

import { afterAll, beforeAll, describe, inject, it } from "vitest";

import { startDatabase, type Database } from "./database.js";
import { lastLines, startServer, type Release, type Server } from "./server.js";
import type { Story } from "./story.js";

/** `npm run test:way-back`: can the live release take over again on the database of this checkout, and this one after it? */

const [live, next] = [inject("live"), inject("next")];
const TURNS: readonly { readonly title: string; readonly release: Release }[] = [
  { title: `${live.name}, as it is live`, release: live },
  { title: `forward: ${next.name}, on the database of ${live.name}`, release: next },
  { title: `back: ${live.name}, on the database that ${next.name} has changed and used`, release: live },
  { title: `forward again: ${next.name}`, release: next }
];

const names = readdirSync(new URL("./stories/", import.meta.url)).map((file) => file.replace(/\.ts$/u, ""));
const stories = await Promise.all(names.map(async (name) => ((await import(`./stories/${name}.ts`)) as { default: Story }).default));
const told = [...stories]
  .sort((one, other) => Number(one.leavesOff) - Number(other.leavesOff))
  .map((story) => ({ ...story, turns: undefined as ReturnType<Story["tell"]> | undefined, failed: false }));

let database: Database | undefined;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database?.stop());

/** Set while a server starts, and for good when it does not: then nobody has a turn any more. */
let missing: string | undefined;

for (const [n, { title, release }] of TURNS.entries()) {
  describe(title, () => {
    let server: Server | undefined;

    it("starts", async ({ skip }) => {
      skip(missing !== undefined, missing);
      missing = `${release.name} did not start`;
      server = await startServer(release, database!.url);
      missing = undefined;
    });

    // On the way back in the other order: see `leavesOff`.
    for (const story of n < 2 ? told : [...told].reverse()) {
      it(story.name, async ({ skip }) => {
        if (server === undefined) return skip(missing);
        skip(story.failed, "it failed in an earlier turn");
        story.failed = true;
        story.turns ??= story.tell(server, database!.rows);
        try {
          const { done } = await story.turns.next(server);
          if (done !== (n === TURNS.length - 1)) throw new Error("A story has four turns: `yield` stands in it three times.");
        } catch (error) {
          if (error instanceof Error) error.message += `\n\nUnder ${release.name}. ${lastLines(server.log())}`;
          throw error;
        }
        story.failed = false;
      });
    }

    it("has met no error, and stops", async ({ skip }) => {
      if (server === undefined) return skip(missing);
      await server.stop();
      if (server.errors() !== "") throw new Error(`${release.name} has met errors:\n${server.errors()}`);
    });
  });
}
