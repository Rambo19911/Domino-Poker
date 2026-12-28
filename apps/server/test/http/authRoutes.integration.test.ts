import type { AddressInfo } from "node:net";

import { parsePublicKey } from "@domino-poker/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService, type BanInfo } from "../../src/auth/AuthService.js";
import { createAuthHandler, type LoginAttemptInfo } from "../../src/http/authRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { LeaderboardService } from "../../src/leaderboard/LeaderboardService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { jpeg512, jpeg600x400, webpAlpha512, webpLossy512, webpLossy600 } from "../auth/imageFixtures.js";

const ORIGIN = "http://localhost:3000";

describe("auth HTTP routes (integration)", () => {
  let storage: SqliteStorage;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  /** `onUsernameChanged` signālu tvērējs (userId secībā) — rename blakusefektu testiem. */
  let usernameChanged: string[];
  /** Accounts whose name the cup holds frozen (decision 29). */
  let frozen: Set<string>;
  /** Takes what is written down of each sign-in. */
  let record: (attempt: LoginAttemptInfo) => void;
  let attempts: LoginAttemptInfo[];
  /** The ban of the address every request here comes from, asked for each time. */
  let banOfAddress: () => BanInfo | undefined;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    const auth = new AuthService({ store: storage, clock: () => Date.now() });
    // minGames=1 → reģistrēts spēlētājs ar ≥1 spēli ir ranžēts; refreshMs=0 → vienmēr svaigs (testiem).
    const leaderboard = new LeaderboardService({
      store: storage,
      clock: () => Date.now(),
      size: 100,
      minGames: 1,
      refreshMs: 0
    });
    usernameChanged = [];
    frozen = new Set();
    attempts = [];
    record = (attempt) => attempts.push(attempt);
    banOfAddress = () => undefined;
    server = createHealthHttpServer({
      apiHandlers: [
        createAuthHandler({
          auth,
          leaderboard,
          webOrigins: [ORIGIN],
          clock: () => Date.now(),
          dev: true,
          trustProxy: false,
          onUsernameChanged: (userId) => usernameChanged.push(userId),
          onLoginAttempt: (attempt) => record(attempt),
          isIpBanned: async () => banOfAddress(),
          nameFrozen: (userId) => Promise.resolve(frozen.has(userId))
        })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    await storage.close();
  });

  function post(path: string, body: unknown, token?: string): Promise<Response> {
    return fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    });
  }

  function patch(path: string, body: unknown, token?: string): Promise<Response> {
    return fetch(`${base}${path}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    });
  }

  /** Reģistrē kontu un atgriež { token, id }. */
  async function registerUser(username: string): Promise<{ token: string; id: string }> {
    const res = await post("/auth/register", {
      username,
      password: "secret123",
      email: `${username.toLowerCase()}@x.co`
    });
    const body = (await res.json()) as { token: string; user: { id: string } };
    return { token: body.token, id: body.user.id };
  }

  it("keeps anonymous /health working (no regression)", async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
  });

  it("registers, then resolves the session via /auth/me", async () => {
    const reg = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    expect(reg.status).toBe(200);
    const { token, user } = (await reg.json()) as { token: string; user: { username: string } };
    expect(user.username).toBe("Alice");

    const me = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as { user: { username: string } };
    expect(meBody.user.username).toBe("Alice");
  });

  it("rejects /auth/me without a token", async () => {
    const me = await fetch(`${base}/auth/me`);
    expect(me.status).toBe(401);
  });

  it("returns 409 for duplicate username and 400 for invalid input", async () => {
    await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const dup = await post("/auth/register", { username: "alice", password: "secret123", email: "alice2@x.co" });
    expect(dup.status).toBe(409);
    await expect(dup.json()).resolves.toEqual({ error: "username_taken" });

    const bad = await post("/auth/register", { username: "ab", password: "secret123", email: "ab@x.co" });
    expect(bad.status).toBe(400);
  });

  it("renaming to an existing username returns 409 and does NOT signal onUsernameChanged", async () => {
    await registerUser("Alice");
    const bob = await registerUser("Bob");
    // Reģistrnejutīgi: "alice" sadursme ar "Alice" (username_norm UNIQUE).
    const res = await patch("/auth/me", { username: "alice", avatar: "avatar-01" }, bob.token);
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "username_taken" });
    expect(usernameChanged).toEqual([]);
  });

  it("successful rename signals onUsernameChanged exactly once with the userId", async () => {
    const alice = await registerUser("Alice");
    const res = await patch("/auth/me", { username: "Alice2", avatar: "avatar-01" }, alice.token);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { username: string } };
    expect(body.user.username).toBe("Alice2");
    expect(usernameChanged).toEqual([alice.id]);
    // Atbrīvotais vārds tagad ir brīvs jaunam kontam (unikalitāte pēc normas saglabājas).
    const reclaim = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice3@x.co" });
    expect(reclaim.status).toBe(200);
  });

  it("refuses a new username while the cup holds the name frozen, and keeps the old one", async () => {
    const alice = await registerUser("Alice");
    frozen.add(alice.id);
    for (const username of ["Alice2", "alice"]) {
      const res = await patch("/auth/me", { username, avatar: "avatar-01" }, alice.token);
      expect(res.status).toBe(409);
      await expect(res.json()).resolves.toEqual({ error: "username_frozen" });
    }
    const me = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${alice.token}` } });
    expect(((await me.json()) as { user: { username: string } }).user.username).toBe("Alice");
    expect(usernameChanged).toEqual([]);
  });

  it("keeps the avatar editable while the name is frozen", async () => {
    const alice = await registerUser("Alice");
    frozen.add(alice.id);
    const res = await patch("/auth/me", { username: "Alice", avatar: "avatar-02" }, alice.token);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: { avatar: string } }).user.avatar).toBe("avatar-02");
  });

  it("lets another account rename while one account's name is frozen", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    frozen.add(alice.id);
    const res = await patch("/auth/me", { username: "Bobby", avatar: "avatar-01" }, bob.token);
    expect(res.status).toBe(200);
    expect(usernameChanged).toEqual([bob.id]);
  });

  it("avatar-only profile update does NOT signal onUsernameChanged", async () => {
    const alice = await registerUser("Alice");
    const res = await patch("/auth/me", { username: "Alice", avatar: "avatar-02" }, alice.token);
    expect(res.status).toBe(200);
    expect(usernameChanged).toEqual([]);
  });

  it("rejects reserved username 'Admin' case-insensitively (400)", async () => {
    // Spēlētājs ar "Admin" čatā būtu neatšķirams no admin paziņojumiem (uzdošanās).
    for (const username of ["Admin", "admin", "ADMIN"]) {
      const res = await post("/auth/register", { username, password: "secret123", email: `${username}@x.co` });
      expect(res.status).toBe(400);
    }
  });

  it("ignores spoofed X-Forwarded-For for rate limiting when trustProxy is off", async () => {
    // Register limits = 5/h uz IP. Ar trustProxy=false visi pieprasījumi no 127.0.0.1
    // dalās VIENU IP atslēgu neatkarīgi no falsificēta X-Forwarded-For → 6. tiek bloķēts.
    const register = (n: number): Promise<Response> =>
      fetch(`${base}/auth/register`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `203.0.113.${n}` // katram cits "klients" (falsificēts)
        },
        body: JSON.stringify({ username: `User${n}`, password: "secret123", email: `u${n}@x.co` })
      });

    for (let n = 1; n <= 5; n += 1) {
      expect((await register(n)).status).toBe(200);
    }
    // 6. pieprasījums ar vēl citu spoofotu IP — joprojām bloķēts, jo XFF tiek ignorēts.
    expect((await register(6)).status).toBe(429);
  });

  describe("from a banned address", () => {
    const BAN: BanInfo = { reason: "spam", durationLabel: "7 days", expiresAt: 1_900_000_000_000 };
    const REFUSED = [403, { error: "banned", reason: "spam", durationLabel: "7 days", until: 1_900_000_000_000 }];
    const bob = { username: "Bob", password: "secret123", email: "bob@x.co" };
    const answerOf = async (response: Response): Promise<unknown> => [response.status, await response.json()];

    it("no account can be made, and the answer is that of the sign-in", async () => {
      await registerUser("Alice");
      attempts.length = 0;
      banOfAddress = () => BAN;

      expect(await answerOf(await post("/auth/register", bob))).toEqual(REFUSED);
      expect(await answerOf(await post("/auth/login", { username: "Alice", password: "secret123" }))).toEqual(REFUSED);
      expect(attempts).toEqual([]);
      banOfAddress = () => undefined;
      expect((await post("/auth/register", bob)).status).toBe(200);
    });

    it.each([
      ["register", bob],
      ["login", { username: "Alice", password: "secret123" }]
    ] as const)("whoever is banned in the middle of a %s does not get in", async (way, body) => {
      await registerUser("Alice");
      const made = vi.spyOn(AuthService.prototype, way);
      const answers = [undefined, BAN];
      banOfAddress = () => answers.shift();

      expect(await answerOf(await post(`/auth/${way}`, body))).toEqual(REFUSED);
      const { token } = (await made.mock.results[0]!.value) as { token: string };
      expect((await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
      made.mockRestore();
    });
  });

  it("logs in and rejects wrong credentials", async () => {
    await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const ok = await post("/auth/login", { username: "Alice", password: "secret123", email: "alice@x.co" });
    expect(ok.status).toBe(200);
    const wrong = await post("/auth/login", { username: "Alice", password: "nope" });
    expect(wrong.status).toBe(401);
  });

  describe("what is written down of who comes in", () => {
    const seen = { usernameTried: "Alice", ip: expect.stringContaining("127.0.0.1"), userAgent: "node", success: true };

    it("a registration is, as a sign-in is, with a source of its own", async () => {
      const { id } = await registerUser("Alice");
      expect(attempts).toEqual([{ ...seen, userId: id, source: "register" }]);
      await post("/auth/login", { username: "Alice", password: "secret123" });
      expect(attempts.slice(1)).toEqual([{ ...seen, userId: id, source: "password" }]);
    });

    it("a registration that is refused leaves nothing", async () => {
      await registerUser("Alice");
      expect((await post("/auth/register", { username: "alice", password: "secret123", email: "alice2@x.co" })).status).toBe(409);
      expect((await post("/auth/register", { username: "ab", password: "secret123", email: "ab@x.co" })).status).toBe(400);
      expect(attempts).toHaveLength(1);
    });

    it("a registration stands also when it cannot be written down", async () => {
      record = () => {
        throw new Error("the database is away");
      };
      const { token } = await registerUser("Alice");
      expect((await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    });
  });

  it("logout invalidates the token", async () => {
    const reg = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const { token } = (await reg.json()) as { token: string };
    expect((await post("/auth/logout", {}, token)).status).toBe(200);
    const me = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(401);
  });

  it("updates the profile via PATCH /auth/me", async () => {
    const reg = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const { token } = (await reg.json()) as { token: string };
    const res = await fetch(`${base}/auth/me`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: "Alicia", avatar: "avatar-07" })
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { username: string; avatar: string } };
    expect(body.user).toMatchObject({ username: "Alicia", avatar: "avatar-07" });
  });

  it("returns MP stats via /auth/me (null until a game is recorded)", async () => {
    const reg = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    const before = await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${token}` }
    })).json();
    expect((before as { stats: unknown }).stats).toBeNull();

    // Reģistrē iznākumu tieši glabātuvē, tad /auth/me to atspoguļo.
    await storage.recordUserMatchOutcome("match-x", user.id, "win", 5000);
    const after = await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${token}` }
    })).json();
    expect((after as { stats: unknown }).stats).toMatchObject({ wins: 1, losses: 0, gamesPlayed: 1 });
  });

  it("uploads a WebP avatar, marks avatar='custom', and serves it back", async () => {
    const reg = await post("/auth/register", { username: "Alice", password: "secret123", email: "alice@x.co" });
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };
    const webp = webpLossy512;
    const up = await fetch(`${base}/auth/avatar`, {
      method: "POST",
      headers: { "content-type": "image/webp", authorization: `Bearer ${token}` },
      body: webp
    });
    expect(up.status).toBe(200);
    expect(((await up.json()) as { user: { avatar: string } }).user.avatar).toBe("custom");

    const got = await fetch(`${base}/auth/avatar/${user.id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/webp");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    // Pasniegts tiek servera pārkodēts attēls, nevis augšupielādētie baiti.
    const served = Buffer.from(await got.arrayBuffer());
    expect(await sharp(served).metadata()).toMatchObject({ format: "webp", width: 512, height: 512 });
  });

  it("rejects an avatar upload without a token (401)", async () => {
    const webp = webpLossy512;
    const res = await fetch(`${base}/auth/avatar`, {
      method: "POST",
      headers: { "content-type": "image/webp" },
      body: webp
    });
    expect(res.status).toBe(401);
  });

  it("rejects a non-image avatar body (400 invalid_image)", async () => {
    const reg = await post("/auth/register", { username: "Bob", password: "secret123", email: "bob@x.co" });
    const { token } = (await reg.json()) as { token: string };
    const res = await fetch(`${base}/auth/avatar`, {
      method: "POST",
      headers: { "content-type": "image/webp", authorization: `Bearer ${token}` },
      body: Buffer.from("definitely-not-an-image")
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "invalid_image" });
  });

  describe("avatar content checks (D15)", () => {
    async function upload(body: Buffer<ArrayBuffer>): Promise<Response> {
      const { token } = await registerUser(`U${Math.random().toString(36).slice(2, 10)}`);
      return fetch(`${base}/auth/avatar`, {
        method: "POST",
        headers: { "content-type": "image/webp", authorization: `Bearer ${token}` },
        body
      });
    }

    it("rejects a file that has only the WebP magic bytes", async () => {
      const fake = Buffer.concat([Buffer.from("RIFF"), Buffer.from([20, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(20, 1)]);
      const res = await upload(fake);
      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({ error: "invalid_image" });
    });

    it("rejects images larger than the avatar size", async () => {
      for (const image of [webpLossy600, jpeg600x400]) {
        const res = await upload(image);
        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({ error: "invalid_image" });
      }
    });

    it("rejects an animated WebP", async () => {
      const animated = Buffer.from(webpAlpha512);
      animated[20] = animated[20]! | 0x02;
      expect((await upload(animated)).status).toBe(400);
    });

    it("rejects a file with a valid header but corrupt pixel data", async () => {
      const corrupt = Buffer.concat([webpLossy512.subarray(0, 40), Buffer.alloc(600, 0x41)]);
      const res = await upload(corrupt);
      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({ error: "invalid_image" });
    });

    it("serves a re-encoded WebP without the uploader's metadata", async () => {
      const withExif = await sharp({ create: { width: 300, height: 300, channels: 3, background: "red" } })
        .jpeg()
        .withExif({ IFD0: { Copyright: "secret-owner" } })
        .toBuffer();
      const { token, id } = await registerUser("Exif");
      const up = await fetch(`${base}/auth/avatar`, {
        method: "POST",
        headers: { "content-type": "image/jpeg", authorization: `Bearer ${token}` },
        body: Buffer.from(withExif)
      });
      expect(up.status).toBe(200);

      const got = await fetch(`${base}/auth/avatar/${id}`);
      expect(got.headers.get("content-type")).toBe("image/webp");
      expect(Buffer.from(await got.arrayBuffer()).includes("secret-owner")).toBe(false);
    });

    it("accepts what the client actually produces: 512 px WebP or JPEG", async () => {
      expect((await upload(webpLossy512)).status).toBe(200);
      expect((await upload(jpeg512)).status).toBe(200);
    });
  });

  it("returns 404 for an unknown avatar and a malformed userId encoding", async () => {
    expect((await fetch(`${base}/auth/avatar/no-such-user`)).status).toBe(404);
    // Bojāta procentu-kodēšana: decode met -> handleAvatarFetch atgriež 404, ne 500.
    expect((await fetch(`${base}/auth/avatar/%E0%A4`)).status).toBe(404);
  });

  describe("the public key instead of the account id", () => {
    type Self = { id: string; publicKey: string; avatarVersion: number };
    const signUp = async (username: string): Promise<{ token: string; user: Self }> =>
      (await post("/auth/register", { username, password: "secret123", email: `${username}@x.co` })).json() as Promise<{ token: string; user: Self }>;
    const upload = async (token: string): Promise<Self> => {
      const answer = await fetch(`${base}/auth/avatar`, { method: "POST", headers: { "content-type": "image/webp", authorization: `Bearer ${token}` }, body: webpLossy512 });
      return ((await answer.json()) as { user: Self }).user;
    };
    /** Everything the picture's address answers with, but the time of day. */
    const answerAt = async (address: string) => {
      const answer = await fetch(`${base}/auth/avatar/${address}`, { redirect: "manual" });
      const headers = [...answer.headers].filter(([name]) => name !== "date");
      return { status: answer.status, headers, body: Buffer.from(await answer.arrayBuffer()).toString("base64") };
    };

    it("is told to the account itself, the same in every answer", async () => {
      const { token, user } = await signUp("Alice");
      expect(parsePublicKey(user.publicKey)).toBe(user.publicKey);

      const me = (await (await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { user: Self };
      const login = (await (await post("/auth/login", { username: "Alice", password: "secret123" })).json()) as { user: Self };
      const renamed = (await (await patch("/auth/me", { username: "Alicia", avatar: "avatar-07" }, token)).json()) as { user: Self };
      for (const told of [me.user, login.user, renamed.user, await upload(token)]) expect(told.publicKey).toBe(user.publicKey);
    });

    it("names the pictures on the leaderboard: no answer about others has an account id", async () => {
      const [alice, bob] = [await signUp("Alice"), await signUp("Bob")];
      const { avatarVersion } = await upload(alice.token);
      await upload(bob.token);
      await storage.recordUserMatchOutcome("m1", alice.user.id, "win", 1);
      await storage.recordUserMatchOutcome("m1", bob.user.id, "lose", 1);

      for (const headers of [{}, { authorization: `Bearer ${bob.token}` }]) {
        const text = await (await fetch(`${base}/auth/leaderboard`, { headers })).text();
        expect(text).toContain(`"custom:${alice.user.publicKey}:${avatarVersion}"`);
        expect(text).not.toContain(alice.user.id);
        expect(text).not.toContain(bob.user.id);
      }
      const mine = await (await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${bob.token}` } })).text();
      expect(mine).not.toContain(alice.user.id);
    });

    it("the picture has the same answer at the old and the new address, and neither tells the other", async () => {
      const { token, user } = await signUp("Alice");
      await upload(token);

      const [old, now] = [await answerAt(user.id), await answerAt(user.publicKey)];
      expect(old.status).toBe(200);
      expect(old).toEqual(now);
      const told = JSON.stringify(now.headers) + Buffer.from(now.body, "base64").toString("latin1");
      expect(told).not.toContain(user.id);
      expect(told).not.toContain(user.publicKey);
    });

    it("an address with no picture answers as one that never was: an id, a key, a deleted account's", async () => {
      const { user } = await signUp("Plain");
      const gone = await signUp("Gone");
      await upload(gone.token);
      await storage.hardDeleteUser(gone.user.id);

      const never = await answerAt("0123456789abcdef0123456789abcdef");
      expect(never.status).toBe(404);
      for (const address of [user.id, user.publicKey, gone.user.id, gone.user.publicKey]) expect(await answerAt(address)).toEqual(never);
    });
  });

  it("answers CORS preflight for an allowed origin", async () => {
    const res = await fetch(`${base}/auth/login`, {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "POST" }
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("allows a 127.0.0.1 origin in dev even when not in the allowlist", async () => {
    // .bat palaiž web uz 127.0.0.1:3000; dev režīmā tas jāatļauj bez WEB_ORIGIN.
    const devOrigin = "http://127.0.0.1:3000";
    const res = await fetch(`${base}/auth/login`, {
      method: "OPTIONS",
      headers: { origin: devOrigin, "access-control-request-method": "POST" }
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(devOrigin);
  });

  it("serves an anonymous leaderboard (entries + anonymous self)", async () => {
    const winner = await registerUser("Winner");
    const loser = await registerUser("Loser");
    await storage.recordUserMatchOutcome("m1", winner.id, "win", 5000); // 100%
    await storage.recordUserMatchOutcome("m2", loser.id, "lose", 5000); //   0%

    const res = await fetch(`${base}/auth/leaderboard`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      entries: { rank: number; username: string }[];
      me: { status: string };
    };
    expect(body.entries.map((e) => [e.rank, e.username])).toEqual([
      [1, "Winner"],
      [2, "Loser"]
    ]);
    expect(body.entries[0]).not.toHaveProperty("userId");
    expect(body.me).toEqual({ status: "anonymous" });
  });

  it("reports the caller's own ranked position via bearer", async () => {
    const winner = await registerUser("Winner");
    const loser = await registerUser("Loser");
    await storage.recordUserMatchOutcome("m1", winner.id, "win", 5000);
    await storage.recordUserMatchOutcome("m2", loser.id, "lose", 5000);

    const res = await fetch(`${base}/auth/leaderboard`, {
      headers: { authorization: `Bearer ${loser.token}` }
    });
    const body = (await res.json()) as { me: { status: string; entry?: { rank: number } } };
    expect(body.me.status).toBe("ranked");
    expect(body.me.entry?.rank).toBe(2);
  });

  it("reports an authenticated but unranked caller (no games yet)", async () => {
    const fresh = await registerUser("Fresh");
    const res = await fetch(`${base}/auth/leaderboard`, {
      headers: { authorization: `Bearer ${fresh.token}` }
    });
    const body = (await res.json()) as { me: unknown; minGames: number };
    expect(body.me).toEqual({ status: "unranked", gamesPlayed: 0 });
    expect(body.minGames).toBe(1); // top-level threshold (test config minGames = 1)
  });

  it("defaults /auth/me language to 'en' and persists a change via PATCH", async () => {
    const { token } = await registerUser("Lina");

    const before = (await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${token}` }
    })).json()) as { language: string };
    expect(before.language).toBe("en");

    expect((await patch("/auth/me/language", { language: "lv" }, token)).status).toBe(200);

    const after = (await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${token}` }
    })).json()) as { language: string };
    expect(after.language).toBe("lv");
  });

  it("returns the caller's rankBadge via /auth/me when top-ranked", async () => {
    const champ = await registerUser("Champ");
    // 1 eligible game -> ranked #1 (test config minGames = 1) -> rank_1.
    await storage.recordUserMatchOutcome("m1", champ.id, "win", 5000);
    const me = (await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${champ.token}` }
    })).json()) as { rankBadge: string | null };
    expect(me.rankBadge).toBe("rank_1");
  });

  it("returns a null rankBadge via /auth/me for an unranked caller", async () => {
    const fresh = await registerUser("Freshie");
    const me = (await (await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${fresh.token}` }
    })).json()) as { rankBadge: string | null };
    expect(me.rankBadge).toBeNull();
  });

  it("rejects language changes without a token (401) and invalid values (400)", async () => {
    expect((await patch("/auth/me/language", { language: "lv" })).status).toBe(401);

    const { token } = await registerUser("Lina");
    expect((await patch("/auth/me/language", { language: "xx" }, token)).status).toBe(400);
    expect((await patch("/auth/me/language", {}, token)).status).toBe(400);
  });

  it("rejects usernames that pose as staff or the system (D11)", async () => {
    for (const username of ["Moderator", "support", "SYSTEM", "Administrator", "DominoPoker"]) {
      const res = await post("/auth/register", { username, password: "secret123", email: `${username}@x.co` });
      expect(res.status).toBe(400);
    }
  });

  it("limits how often one account can change its profile (D11)", async () => {
    const alice = await registerUser("Alice");
    for (let n = 0; n < 20; n += 1) {
      const res = await patch("/auth/me", { username: "Alice", avatar: "avatar-01" }, alice.token);
      expect(res.status).toBe(200);
    }
    const over = await patch("/auth/me", { username: "Alice", avatar: "avatar-01" }, alice.token);
    expect(over.status).toBe(429);

    // Cits konts no tās pašas adreses netiek skarts.
    const bob = await registerUser("Bob");
    expect((await patch("/auth/me", { username: "Bob", avatar: "avatar-01" }, bob.token)).status).toBe(200);
  });

  describe("login throttling does not lock out the account owner (D7)", () => {
    let proxied: ReturnType<typeof createHealthHttpServer>;
    let proxiedBase: string;

    beforeEach(async () => {
      const auth = new AuthService({ store: storage, clock: () => Date.now() });
      const leaderboard = new LeaderboardService({
        store: storage,
        clock: () => Date.now(),
        size: 100,
        minGames: 1,
        refreshMs: 0
      });
      proxied = createHealthHttpServer({
        apiHandlers: [
          createAuthHandler({
            auth,
            leaderboard,
            webOrigins: [ORIGIN],
            clock: () => Date.now(),
            dev: true,
            trustProxy: true
          })
        ]
      });
      await new Promise<void>((resolve) => proxied.listen(0, resolve));
      proxiedBase = `http://127.0.0.1:${(proxied.address() as AddressInfo).port}`;
      await registerUser("Alice");
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => proxied.close(() => resolve()));
    });

    function login(ip: string, password: string): Promise<Response> {
      return fetch(`${proxiedBase}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ username: "Alice", password })
      });
    }

    it("throttles the guessing address but lets the owner sign in from another", async () => {
      for (let n = 0; n < 5; n += 1) {
        expect((await login("203.0.113.9", "wrong-password")).status).toBe(401);
      }
      // Minētājs ir apturēts — pat ar pareizo paroli.
      expect((await login("203.0.113.9", "secret123")).status).toBe(429);
      // Īpašnieks no citas adreses netiek skarts.
      expect((await login("198.51.100.4", "secret123")).status).toBe(200);
    });

    it("does not count successful logins toward the limit", async () => {
      for (let n = 0; n < 8; n += 1) {
        expect((await login("198.51.100.4", "secret123")).status).toBe(200);
      }
    });

    it("forgets earlier typos once the owner signs in", async () => {
      for (let n = 0; n < 4; n += 1) {
        expect((await login("198.51.100.4", "typo")).status).toBe(401);
      }
      expect((await login("198.51.100.4", "secret123")).status).toBe(200);
      for (let n = 0; n < 4; n += 1) {
        expect((await login("198.51.100.4", "typo")).status).toBe(401);
      }
      expect((await login("198.51.100.4", "secret123")).status).toBe(200);
    });
  });
});
