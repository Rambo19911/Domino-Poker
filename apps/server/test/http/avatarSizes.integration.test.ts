import { rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "pg";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createAuthHandler } from "../../src/http/authRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { LeaderboardService } from "../../src/leaderboard/LeaderboardService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { jpeg512, webpLossy512 } from "../auth/imageFixtures.js";

/**
 * The sizes of an avatar through a real HTTP server, real sharp and real storage: SQLite always,
 * PostgreSQL when `TEST_POSTGRES_DATABASE_URL` is set (`npm run test:postgres:docker`).
 */

interface Backend {
  readonly storage: SqliteStorage | PostgresStorage;
  /** Writes an avatar as the release before small sizes does: it knows nothing of them. */
  writeAsBefore(publicKey: string, contentType: string, bytes: Uint8Array, updatedAt: number): Promise<void>;
  /** What is kept in a small size (`null`: nothing). */
  storedSize(publicKey: string, size: 48 | 96): Promise<Buffer | null>;
  teardown(): Promise<void>;
}

const WRITE_AS_BEFORE = `INSERT INTO user_avatars (user_id, content_type, bytes, updated_at) SELECT id, $2, $3, $4 FROM users WHERE public_key = $1
  ON CONFLICT (user_id) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes, updated_at = excluded.updated_at`;
const smallOf = (size: number): string => `SELECT bytes_${size} AS small FROM user_avatars WHERE user_id = (SELECT id FROM users WHERE public_key = $1)`;

let fileCounter = 0;

async function sqliteBackend(): Promise<Backend> {
  const filename = join(tmpdir(), `avatar-sizes-${process.pid}-${Date.now()}-${fileCounter++}.sqlite`);
  const storage = new SqliteStorage({ filename });
  const raw = new DatabaseSync(filename);
  return {
    storage,
    writeAsBefore: async (publicKey, contentType, bytes, updatedAt) => {
      raw.prepare(WRITE_AS_BEFORE).run({ $1: publicKey, $2: contentType, $3: bytes, $4: updatedAt });
    },
    storedSize: async (publicKey, size) => {
      const row = raw.prepare(smallOf(size)).get({ $1: publicKey }) as { small: Uint8Array | null } | undefined;
      return row?.small ? Buffer.from(row.small) : null;
    },
    teardown: async () => {
      raw.close();
      storage.close();
      rmSync(filename, { force: true });
    }
  };
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll("\"", "\"\"")}"`;
}

async function postgresBackend(url: string): Promise<Backend> {
  const schemaName = `avs_${process.pid}_${Date.now()}_${fileCounter++}`;
  const admin = new Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${schemaName}`);
  const storage = await PostgresStorage.open(scoped.toString());
  const raw = new Client({ connectionString: scoped.toString() });
  await raw.connect();
  return {
    storage,
    writeAsBefore: async (publicKey, contentType, bytes, updatedAt) => {
      await raw.query(WRITE_AS_BEFORE, [publicKey, contentType, Buffer.from(bytes), updatedAt]);
    },
    storedSize: async (publicKey, size) => (await raw.query<{ small: Buffer | null }>(smallOf(size), [publicKey])).rows[0]?.small ?? null,
    teardown: async () => {
      await raw.end();
      await storage.close();
      await admin.query(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`);
      await admin.end();
    }
  };
}

const postgresUrl = process.env.TEST_POSTGRES_DATABASE_URL?.trim();
const backends: Array<[string, () => Promise<Backend>]> = [["SQLite file", sqliteBackend]];
if (postgresUrl) {
  backends.push(["PostgreSQL", () => postgresBackend(postgresUrl)]);
}

/** One colour all over (512x512 WebP, as the client sends). */
function solid(background: "red" | "blue"): Promise<Buffer> {
  return sharp({ create: { width: 512, height: 512, channels: 3, background } }).webp().toBuffer();
}

async function centreColour(image: Buffer): Promise<"red" | "blue" | "other"> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  const [r = 0, g = 0, b = 0] = [data[at], data[at + 1], data[at + 2]];
  if (r > 180 && g < 80 && b < 80) return "red";
  if (b > 180 && r < 80 && g < 80) return "blue";
  return "other";
}

describe.each(backends)("avatar sizes over HTTP (%s)", (_label, makeBackend) => {
  let backend: Backend;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;

  beforeEach(async () => {
    backend = await makeBackend();
    const auth = new AuthService({ store: backend.storage, clock: () => Date.now() });
    const leaderboard = new LeaderboardService({
      store: backend.storage,
      clock: () => Date.now(),
      size: 100,
      minGames: 1,
      refreshMs: 0
    });
    server = createHealthHttpServer({
      apiHandlers: [createAuthHandler({
        auth,
        leaderboard,
        webOrigins: ["http://localhost:3000"],
        clock: () => Date.now(),
        dev: true,
        trustProxy: false
      })]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await backend.teardown();
  });

  async function register(username: string): Promise<{ token: string; id: string }> {
    const res = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` })
    });
    const body = (await res.json()) as { token: string; user: { publicKey: string } };
    return { token: body.token, id: body.user.publicKey };
  }

  async function upload(token: string, image: Buffer): Promise<void> {
    const res = await fetch(`${base}/auth/avatar`, {
      method: "POST",
      headers: { "content-type": "image/webp", authorization: `Bearer ${token}` },
      body: new Uint8Array(image)
    });
    expect(res.status).toBe(200);
  }

  async function get(id: string, query: string): Promise<{ res: Response; bytes: Buffer }> {
    const res = await fetch(`${base}/auth/avatar/${encodeURIComponent(id)}?${query}`);
    return { res, bytes: Buffer.from(await res.arrayBuffer()) };
  }

  it("serves an uploaded avatar at 48, 96 and 512 px, each a WebP of that size, cached for a year", async () => {
    const { token, id } = await register("Alice");
    await upload(token, webpLossy512);

    for (const size of [48, 96, 512]) {
      const { res, bytes } = await get(id, `v=1&s=${size}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/webp");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("content-length")).toBe(String(bytes.length));
      expect(await sharp(bytes).metadata()).toMatchObject({ format: "webp", width: size, height: size });
    }
  });

  it("without s answers the 512 px avatar, byte for byte, as old clients expect", async () => {
    const { token, id } = await register("Alice");
    await upload(token, webpLossy512);

    const full = await get(id, "v=1&s=512");
    const old = await get(id, "v=1");
    expect(old.res.status).toBe(200);
    expect(old.bytes.equals(full.bytes)).toBe(true);
    expect(old.res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  it("refuses any other size with 400", async () => {
    const { token, id } = await register("Alice");
    await upload(token, webpLossy512);

    for (const query of ["s=64", "s=0", "s=", "s=abc", "s=48.0", "s=048", "s=%2048", "s=48&s=96"]) {
      const { res, bytes } = await get(id, `v=1&${query}`);
      expect({ query, status: res.status }).toEqual({ query, status: 400 });
      expect(JSON.parse(bytes.toString())).toEqual({ error: "invalid_size" });
    }
  });

  it("replacing the avatar replaces its small sizes", async () => {
    const { token, id } = await register("Alice");
    await upload(token, await solid("red"));
    expect(await centreColour((await get(id, "v=1&s=48")).bytes)).toBe("red");

    await upload(token, await solid("blue"));
    for (const size of [48, 96]) {
      expect(await centreColour((await get(id, `v=2&s=${size}`)).bytes)).toBe("blue");
    }
  });

  it("switching to a preset avatar removes the small sizes too", async () => {
    const { token, id } = await register("Alice");
    await upload(token, webpLossy512);
    const res = await fetch(`${base}/auth/me`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: "Alice", avatar: "avatar-05" })
    });
    expect(res.status).toBe(200);

    for (const size of [48, 96, 512]) {
      expect((await get(id, `v=1&s=${size}`)).res.status).toBe(404);
    }
  });

  it("answers 404 for a user without an uploaded avatar at every size", async () => {
    const { id } = await register("Alice");
    for (const query of ["v=1", "v=1&s=48", "v=1&s=96", "v=1&s=512"]) {
      expect((await get(id, query)).res.status).toBe(404);
      expect((await get("no-such-user", query)).res.status).toBe(404);
    }
  });

  it("makes both small sizes on the first request, keeps them, and serves the same from then on", async () => {
    const { id } = await register("Alice");
    await backend.writeAsBefore(id, "image/jpeg", jpeg512, 5);
    expect(await backend.storedSize(id, 48)).toBeNull();

    const first = await get(id, "v=5&s=48");
    expect(await sharp(first.bytes).metadata()).toMatchObject({ format: "webp", width: 48, height: 48 });
    expect((await backend.storedSize(id, 48))?.equals(first.bytes)).toBe(true);
    expect((await get(id, "v=5&s=48")).bytes.equals(first.bytes)).toBe(true);
    expect((await get(id, "v=5&s=96")).bytes.equals((await backend.storedSize(id, 96))!)).toBe(true);

    // The avatar itself stays as it was, the old JPEG.
    const full = await get(id, "v=5");
    expect(full.res.headers.get("content-type")).toBe("image/jpeg");
    expect(full.bytes.equals(jpeg512)).toBe(true);
  });

  it("does not serve the small sizes of an avatar that the release before has replaced, after a rollback", async () => {
    const { token, id } = await register("Alice");
    await upload(token, await solid("red"));
    expect(await centreColour((await get(id, "v=1&s=48")).bytes)).toBe("red");

    await backend.writeAsBefore(id, "image/webp", await solid("blue"), Date.now() + 1_000);
    for (const size of [48, 96]) expect(await centreColour((await get(id, `v=2&s=${size}`)).bytes)).toBe("blue");
  });

  it("answers first requests that come together alike, and keeps one result", async () => {
    const { token, id } = await register("Alice");
    await upload(token, webpLossy512);

    const answers = await Promise.all(Array.from({ length: 6 }, () => get(id, "v=5&s=96")));
    const kept = (await backend.storedSize(id, 96))!;
    for (const { res, bytes } of answers) expect([res.status, bytes.equals(kept)]).toEqual([200, true]);
  });

  it("of a picture that cannot be read answers what it answers without a size, and keeps nothing", async () => {
    const { id } = await register("Alice");
    const broken = Buffer.from("definitely-not-an-image");
    await backend.writeAsBefore(id, "image/webp", broken, 5);

    const small = await get(id, "v=5&s=48");
    expect(small.res.status).toBe(200);
    expect(small.bytes.equals(broken)).toBe(true);
    expect(await backend.storedSize(id, 48)).toBeNull();
  });
});
