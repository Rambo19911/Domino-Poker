import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const SERVER = fileURLToPath(new URL("../../", import.meta.url));

/** Without a database they are skipped without a word, and CI has one only for `test:postgres`. The load tests are for `test:all`. */
it("every test that wants PostgreSQL is one of those that get it", () => {
  const { scripts } = JSON.parse(readFileSync(join(SERVER, "package.json"), "utf8")) as { readonly scripts: Readonly<Record<string, string>> };
  const given = scripts["test:postgres"]!.split(" ").filter((part) => part.startsWith("test/"));
  const wanting = readdirSync(join(SERVER, "test"), { recursive: true, encoding: "utf8" })
    .map((name) => `test/${name.replaceAll("\\", "/")}`)
    .filter((name) => name.endsWith(".test.ts") && !name.startsWith("test/load/") && !name.startsWith("test/postgresLog/"))
    .filter((name) => /\bdescribeIfPostgres\b|\bTEST_POSTGRES_DATABASE_URL\b|\bpostgresUrl\b/u.test(readFileSync(join(SERVER, name), "utf8")));
  expect(wanting.length).toBeGreaterThan(50);
  expect(wanting.filter((name) => !given.some((part) => name.startsWith(part)))).toEqual([]);
});
