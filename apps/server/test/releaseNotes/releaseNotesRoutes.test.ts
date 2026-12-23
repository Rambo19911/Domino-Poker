import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { update } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import type { TextTranslator, TranslateTextInput } from "../../src/chat/ChatTranslationService.js";
import { createHealthHttpServer, type ApiHandler } from "../../src/httpServer.js";
import { mountReleaseNotes, type MountReleaseNotesOptions } from "../../src/releaseNotes/mountReleaseNotes.js";
import type { ReleaseHistoryEntry } from "../../src/releaseNotes/ReleaseNotes.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

const ORIGIN = "http://localhost:3000";
const NOW = Date.UTC(2026, 11, 23, 2, 0);
const EMPTY = { new: [], fixes: [], changes: [] };

/** "Translates" by putting the language before every text; the tags stay as they were. */
class FakeTranslator implements TextTranslator {
  readonly asked: TranslateTextInput[] = [];
  answer: (input: TranslateTextInput) => Promise<string> = async ({ text, targetLanguage }) => `${targetLanguage}: ${text}`;
  async translateText(input: TranslateTextInput): Promise<{ translatedText: string }> {
    this.asked.push(input);
    return { translatedText: await this.answer(input) };
  }
}

describe("release notes over HTTP", () => {
  let dir: string;
  let storage: SqliteStorage;
  let auth: AuthService;
  let translator: FakeTranslator;
  let now: number;
  const servers: ReturnType<typeof createHealthHttpServer>[] = [];
  let log: string[];
  /** What this module left to the handlers after it. */
  let passedOn: string[];
  /** The releases as the admin of the server started last sees them. */
  let history: () => Promise<readonly ReleaseHistoryEntry[]>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "release-"));
    now = NOW;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock: () => now });
    translator = new FakeTranslator();
    log = [];
    passedOn = [];
  });
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
    await storage.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function write(path: string, text: string): void {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const notes = (version: string, body: string, built = "2026-12-20"): void =>
    write(`release-notes/${version}.md`, `---\nversion: ${version}\nbuilt: ${built}\n---\n${body}`);

  const internalNotes = (version: string, body: string): void =>
    write(`release-notes/internal/${version}.md`, `---\nversion: ${version}\nbuilt: 2026-12-20\n---\n${body}`);

  /** Starts a server of `version` on the release directory as it is now; returns its address. */
  async function start(version: string, options: Partial<MountReleaseNotesOptions> = {}): Promise<string> {
    write("VERSION", `${version}\n`);
    const mounted = mountReleaseNotes({
      storage,
      auth,
      translator,
      releaseDir: dir,
      clock: () => now,
      webOrigins: [ORIGIN],
      dev: true,
      trustProxy: false,
      log: (line) => log.push(line),
      ...options
    });
    if (mounted === undefined) throw new Error("not mounted");
    history = mounted.history;
    const next: ApiHandler = async (request) => {
      passedOn.push(request.url ?? "");
      return false;
    };
    const server = createHealthHttpServer({ apiHandlers: [mounted.handler, next] });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  /** The page, held against the contract. */
  async function page(base: string, query = ""): Promise<update.ReleaseNotesPage> {
    const response = await fetch(`${base}/update/notes${query}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body: unknown = await response.json();
    expect(update.releaseNotesPageSchema.strict().parse(body)).toEqual(body);
    return body as update.ReleaseNotesPage;
  }

  describe("the admin's history", () => {
    it("has every release players have had, newest first, with both kinds of notes", async () => {
      notes("8.9", "## New\n- Nine\n");
      await start("8.9");
      now += 1000;
      notes("8.10", "## Fixes\n- Ten\n");
      internalNotes("8.10", "## Changes\n- The table of fees has an index\n");
      await start("8.11");
      expect(await history()).toEqual([
        { version: "8.11", appliedAt: NOW + 1000, appliedWith: null, players: EMPTY, internal: EMPTY },
        {
          version: "8.10",
          appliedAt: NOW + 1000,
          appliedWith: "8.11",
          players: { ...EMPTY, fixes: ["Ten"] },
          internal: { ...EMPTY, changes: ["The table of fees has an index"] }
        },
        { version: "8.9", appliedAt: NOW, appliedWith: null, players: { ...EMPTY, new: ["Nine"] }, internal: EMPTY }
      ]);
    });

    it("leaves out a broken internal file with a line in the log, and keeps the rest", async () => {
      notes("8.4", "## New\n- Four\n");
      internalNotes("8.4", "## Secrets\n- x\n");
      await start("8.4");
      expect(await history()).toEqual([
        { version: "8.4", appliedAt: NOW, appliedWith: null, players: { ...EMPTY, new: ["Four"] }, internal: EMPTY }
      ]);
      expect(log.join("\n")).toContain("release-notes/internal/8.4.md:5");
    });
  });

  describe("GET /update/notes", () => {
    it("never carries an internal note, in any language or page", async () => {
      notes("8.3", "## New\n- Three\n");
      notes("8.4", "");
      for (const version of ["8.2", "8.3", "8.4"]) internalNotes(version, "## Changes\n- Hush\n");
      const base = await start("8.4");
      expect(JSON.stringify(await history())).toContain("Hush");
      for (const query of ["", "?lang=lv", "?before=8.4", "?before=8.4&limit=1&lang=de"]) {
        const text = await (await fetch(`${base}/update/notes${query}`)).text();
        expect(text).toContain("Three");
        expect(text).not.toContain("Hush");
      }
      expect(JSON.stringify(translator.asked)).not.toContain("Hush");
    });

    it("is an empty page where there are no notes", async () => {
      expect(await page(await start("8.4"))).toEqual({ lang: "en", notes: [], hasMore: false });
    });

    it("shows the notes newest first, with when and with what players got them", async () => {
      notes("8.9", "## New\n- Nine\n");
      await start("8.9");
      now += 1000;
      notes("8.10", "## Fixes\n- Ten\n");
      notes("8.11", "");
      expect((await page(await start("8.11"))).notes).toEqual([
        { version: "8.11", appliedAt: NOW + 1000, appliedWith: null, sections: EMPTY },
        { version: "8.10", appliedAt: NOW + 1000, appliedWith: "8.11", sections: { ...EMPTY, fixes: ["Ten"] } },
        { version: "8.9", appliedAt: NOW, appliedWith: null, sections: { ...EMPTY, new: ["Nine"] } }
      ]);
    });

    it("gives the same after another start", async () => {
      notes("8.3", "## New\n- Old\n", "2026-12-01");
      notes("8.4", "## New\n- a\n");
      const first = await page(await start("8.4"));
      expect(first.notes[1]).toMatchObject({ version: "8.3", appliedAt: Date.UTC(2026, 11, 1, 12), appliedWith: null });
      now += 1000;
      expect(await page(await start("8.4"))).toEqual(first);
    });

    it("pages back from a version", async () => {
      for (let minor = 1; minor <= 25; minor += 1) notes(`8.${minor}`, `## New\n- n${minor}\n`);
      const base = await start("8.25");
      const versions = async (query: string): Promise<unknown[]> => {
        const { notes: list, hasMore } = await page(base, query);
        return [list.length, list[0]?.version, list.at(-1)?.version, hasMore];
      };
      expect(await versions("")).toEqual([20, "8.25", "8.6", true]);
      expect(await versions("?before=8.6")).toEqual([5, "8.5", "8.1", false]);
      expect(await versions("?before=8.10&limit=2")).toEqual([2, "8.9", "8.8", true]);
      expect(await versions("?before=8.3&limit=2")).toEqual([2, "8.2", "8.1", false]);
      expect(await versions("?before=8.1")).toEqual([0, undefined, undefined, false]);
    });

    it.each(["?limit=0", "?limit=51", "?limit=x", "?limit=1.5", "?before=8", "?before=../8.1"])("refuses %s", async (query) => {
      const response = await fetch(`${await start("8.4")}/update/notes${query}`);
      expect([response.status, await response.json()]).toEqual([400, { error: "invalid_input" }]);
    });

    it("logs a broken file and shows the others; internal notes are not shown", async () => {
      notes("8.3", "## News\n- x\n");
      notes("8.4", "## New\n- a\n");
      write("release-notes/internal/8.4.md", "---\nversion: 8.4\nbuilt: 2026-12-20\n---\n## New\n- secret\n");
      write("release-notes/readme.md", "x");
      const body = await page(await start("8.4"));
      expect(body.notes.map((note) => note.version)).toEqual(["8.4"]);
      expect(JSON.stringify(body)).not.toContain("secret");
      expect(log.join("\n")).toMatch(/8\.3\.md:5: unknown section/);
      expect(log.join("\n")).toMatch(/readme\.md/);
    });

    it("keeps working without a VERSION it can read: it shows what is recorded and records nothing", async () => {
      notes("8.4", "## New\n- a\n");
      expect((await page(await start("dev"))).notes).toEqual([]);
      expect(await storage.listAppliedReleases()).toEqual([]);
      expect(log.join("\n")).toContain("VERSION");
    });

    it("recovers by itself when the database was away at the start", async () => {
      notes("8.4", "## New\n- a\n");
      const list = vi.spyOn(storage, "listAppliedReleases").mockRejectedValue(new Error("away"));
      const base = await start("8.4");
      expect((await fetch(`${base}/update/notes`)).status).toBe(500);
      list.mockRestore();
      expect((await page(base)).notes).toHaveLength(1);
    });
  });

  describe("GET /update/releases", () => {
    /** The list, held against the contract. */
    async function list(base: string, query = ""): Promise<update.ReleaseListPage> {
      const response = await fetch(`${base}/update/releases${query}`);
      expect([response.status, response.headers.get("cache-control")]).toEqual([200, "no-store"]);
      const body: unknown = await response.json();
      expect(update.releaseListPageSchema.strict().parse(body)).toEqual(body);
      return body as update.ReleaseListPage;
    }

    it("has the versions that have notes, newest first, page by page, without their texts", async () => {
      for (let minor = 1; minor <= 25; minor += 1) notes(`8.${minor}`, `## New\n- text ${minor}\n`);
      const base = await start("8.26");
      const first = await list(base);
      expect([first.releases.length, first.releases[0]?.version, first.hasMore]).toEqual([20, "8.25", true]);
      expect(JSON.stringify(first)).not.toContain("text");
      const rest = await list(base, `?before=${first.releases.at(-1)!.version}`);
      expect([rest.releases.map(({ version }) => version), rest.hasMore]).toEqual([["8.5", "8.4", "8.3", "8.2", "8.1"], false]);
      expect(translator.asked).toEqual([]);
    });

    it("knows the hour a version came, and of one from before the record only the day", async () => {
      notes("8.3", "", "2026-12-01");
      notes("8.4", "");
      expect((await list(await start("8.4"))).releases).toEqual([
        { version: "8.4", appliedAt: NOW, hourKnown: true },
        { version: "8.3", appliedAt: Date.UTC(2026, 11, 1, 12), hourKnown: false }
      ]);
    });

    it("refuses what is no page, and is as limited as the notes are", async () => {
      const base = await start("8.4", { limits: { notes: 2, seen: 1 } });
      const status = async (query: string): Promise<number> => (await fetch(`${base}/update/releases${query}`)).status;
      expect([await status("?limit=0"), await status(""), await status("")]).toEqual([400, 200, 429]);
    });
  });

  describe("GET /update/notes?version", () => {
    it("is that version alone, in the language asked for", async () => {
      notes("8.3", "## Fixes\n- Old\n");
      notes("8.4", "## New\n- Fresh\n");
      const base = await start("8.4");
      const body = await page(base, "?lang=lv&version=8.3");
      expect([body.lang, body.hasMore, body.notes.map((note) => [note.version, note.sections.fixes])]).toEqual(["lv", false, [["8.3", ["lv: Old"]]]]);
      expect(translator.asked).toHaveLength(1);
    });

    it("is an empty page for a version without notes, and refuses what is no version", async () => {
      const base = await start("8.4");
      expect((await page(base, "?version=8.1")).notes).toEqual([]);
      expect((await fetch(`${base}/update/notes?version=x`)).status).toBe(400);
    });
  });

  describe("translation", () => {
    beforeEach(() => {
      notes("8.3", "## Fixes\n- Old\n");
      notes("8.4", "## New\n- **Weekly Cup** has <b>chat</b>\n- Slots\n## Changes\n- Timer\n");
    });

    it("translates once for each version and language, and keeps it over a restart", async () => {
      const first = await page(await start("8.4"), "?lang=lv");
      expect(first.lang).toBe("lv");
      expect(first.notes.map((note) => note.sections)).toEqual([
        { new: ["lv: **Weekly Cup** has <b>chat</b>", "lv: Slots"], fixes: [], changes: ["lv: Timer"] },
        { new: [], fixes: ["lv: Old"], changes: [] }
      ]);
      expect(translator.asked).toHaveLength(4);
      expect(translator.asked.every((input) => input.mimeType === "text/html" && input.sourceLanguage === "en")).toBe(true);
      expect(translator.asked.map((input) => input.text)).toContain(
        '<b><span translate="no">Weekly Cup</span></b> has &lt;b&gt;chat&lt;/b&gt;'
      );

      expect(await page(await start("8.4"), "?lang=lv")).toEqual(first);
      expect(translator.asked).toHaveLength(4);
      expect((await page(await start("8.4"), "?lang=de&limit=1")).notes[0]?.sections.changes).toEqual(["de: Timer"]);
      expect(translator.asked).toHaveLength(7);
    });

    it("translates again when the English text has changed", async () => {
      await page(await start("8.4"), "?lang=lv");
      notes("8.3", "## Fixes\n- Better\n");
      expect((await page(await start("8.4"), "?lang=lv")).notes[1]?.sections.fixes).toEqual(["lv: Better"]);
      expect(translator.asked).toHaveLength(5);
    });

    it("asks once when many players open the notes at the same moment", async () => {
      const base = await start("8.4");
      const pages = await Promise.all(Array.from({ length: 8 }, () => page(base, "?lang=lv")));
      expect(new Set(pages.map((body) => body.lang))).toEqual(new Set(["lv"]));
      expect(translator.asked).toHaveLength(4);
    });

    it("asks nothing for English, for a language the game does not have, and for notes without text", async () => {
      const base = await start("8.4");
      expect((await page(base, "?lang=en")).lang).toBe("en");
      expect(await page(base, "?lang=ja")).toEqual(await page(base));
      rmSync(join(dir, "release-notes/8.3.md"));
      notes("8.4", "");
      expect((await page(await start("8.4"), "?lang=lv")).lang).toBe("lv");
      expect(translator.asked).toEqual([]);
      expect(await storage.getReleaseNoteTranslations("lv", ["8.4"])).toEqual([]);
    });

    it("answers in English when translation is off", async () => {
      const base = await start("8.4", { translator: undefined });
      expect(await page(base, "?lang=lv")).toEqual(await page(base));
    });

    it("answers in English when the translator fails, and leaves it alone for a while", async () => {
      const works = translator.answer;
      translator.answer = async () => Promise.reject(new Error("no quota"));
      const base = await start("8.4");
      const body = await page(base, "?lang=lv&limit=1");
      expect([body.lang, body.notes[0]?.sections.new[1]]).toEqual(["en", "Slots"]);
      expect(log.join("\n")).toContain("no quota");
      translator.answer = works;
      expect((await page(base, "?lang=lv&limit=1")).lang).toBe("en");
      expect(translator.asked).toHaveLength(1);
      now += 5 * 60_000;
      expect((await page(base, "?lang=lv&limit=1")).lang).toBe("lv");
    });

    it("does not wait for a slow translator, and has the text the next time", async () => {
      let release = (): void => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const works = translator.answer;
      translator.answer = async (input) => gate.then(() => works(input));
      const base = await start("8.4", { answerWithinMs: 50 });
      expect((await page(base, "?lang=lv")).lang).toBe("en");
      release();
      await vi.waitFor(async () => expect((await page(base, "?lang=lv")).lang).toBe("lv"));
      expect(translator.asked).toHaveLength(4);
    });

    it("gives up a call that never ends, so the next try is a new one", async () => {
      const works = translator.answer;
      translator.answer = () => new Promise(() => {});
      const base = await start("8.4", { answerWithinMs: 20, callWithinMs: 30 });
      expect((await page(base, "?lang=lv&limit=1")).lang).toBe("en");
      await vi.waitFor(() => expect(log.join("\n")).toContain("no answer"));
      translator.answer = works;
      now += 5 * 60_000;
      await vi.waitFor(async () => expect((await page(base, "?lang=lv&limit=1")).lang).toBe("lv"));
    });

    it("does not take a translation that lost a name or all its text", async () => {
      translator.answer = async ({ text }) => text.replace("Weekly Cup", "Nedēļas kauss");
      expect((await page(await start("8.4"), "?lang=lv")).lang).toBe("en");
      expect(log.join("\n")).toContain("Weekly Cup");
      translator.answer = async () => " ";
      expect((await page(await start("8.4"), "?lang=de&before=8.4")).lang).toBe("en");
    });

    it("has a daily budget of its own", async () => {
      notes("8.4", `## New\n- ${"long ".repeat(3000)}\n- ${"text ".repeat(3000)}\n`);
      const base = await start("8.4");
      expect((await page(base, "?lang=lv&limit=1")).lang).toBe("en");
      expect(translator.asked).toHaveLength(1);
      expect(log.join("\n")).toContain("budget");
      now += 24 * 60 * 60_000;
      expect((await page(base, "?lang=lv&limit=1")).lang).toBe("lv");
      expect(translator.asked).toHaveLength(2);
    });
  });

  describe("/update/seen", () => {
    async function signedIn(name: string): Promise<Record<string, string>> {
      const result = await auth.register({ username: name, password: "secret123", email: `${name}@x.co` });
      if (!result.ok) throw new Error("not registered");
      return { authorization: `Bearer ${result.token}`, "content-type": "application/json" };
    }
    const post = (base: string, headers: Record<string, string>, body: unknown): Promise<Response> =>
      fetch(`${base}/update/seen`, { method: "POST", headers, body: JSON.stringify(body) });
    const answer = async (response: Response): Promise<unknown[]> => [response.status, await response.json()];

    it("remembers for the account the newest version it has seen, and never an older one", async () => {
      notes("8.3", "");
      notes("8.4", "");
      const base = await start("8.4");
      const [anna, ben] = [await signedIn("Anna"), await signedIn("Ben")];
      const seen = async (headers: Record<string, string>): Promise<unknown[]> => answer(await fetch(`${base}/update/seen`, { headers }));
      expect(await seen(anna)).toEqual([200, { version: null }]);
      expect(await answer(await post(base, anna, { version: "8.3" }))).toEqual([200, { version: "8.3" }]);
      expect(await answer(await post(base, anna, { version: "8.4" }))).toEqual([200, { version: "8.4" }]);
      expect(await answer(await post(base, anna, { version: "8.3" }))).toEqual([200, { version: "8.4" }]);
      expect(await seen(anna)).toEqual([200, { version: "8.4" }]);
      expect(await seen(ben)).toEqual([200, { version: null }]);
    });

    it("takes only a version players have had", async () => {
      const base = await start("8.4");
      const anna = await signedIn("Anna");
      expect(await answer(await post(base, anna, { version: "9.0" }))).toEqual([404, { error: "unknown_version" }]);
      for (const body of [{ version: "x" }, {}, { version: "8.4", more: 1 }, null]) {
        expect(await answer(await post(base, anna, body))).toEqual([400, { error: "invalid_input" }]);
      }
      expect(await answer(await fetch(`${base}/update/seen`, { headers: anna }))).toEqual([200, { version: null }]);
    });

    it("is for signed-in accounts", async () => {
      const base = await start("8.4");
      expect(await answer(await fetch(`${base}/update/seen`))).toEqual([401, { error: "unauthorized" }]);
      const wrong = { authorization: "Bearer nope", "content-type": "application/json" };
      expect(await answer(await post(base, wrong, { version: "8.4" }))).toEqual([401, { error: "unauthorized" }]);
    });
  });

  it("answers a preflight, refuses other methods and leaves other paths to others", async () => {
    const base = await start("8.4");
    const preflight = await fetch(`${base}/update/seen`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect([preflight.status, preflight.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
    const wrong = await fetch(`${base}/update/notes`, { method: "DELETE" });
    expect([wrong.status, await wrong.json()]).toEqual([404, { error: "not_found" }]);
    // The server's own answer for a path nobody claims, not this module's.
    expect(await (await fetch(`${base}/update/status`)).json()).toEqual({ error: "Not found" });
    expect(passedOn).toEqual(["/update/status"]);
  });

  it("limits how often one address and one account may ask", async () => {
    const base = await start("8.4", { limits: { notes: 2, seen: 1 } });
    const status = async (path: string, headers = {}): Promise<number> => (await fetch(`${base}${path}`, { headers })).status;
    expect([await status("/update/notes"), await status("/update/notes"), await status("/update/notes")]).toEqual([200, 200, 429]);
    const registered = await auth.register({ username: "Anna", password: "secret123", email: "a@x.co" });
    const anna = { authorization: `Bearer ${registered.ok ? registered.token : ""}` };
    expect([await status("/update/seen", anna), await status("/update/seen", anna)]).toEqual([200, 429]);
  });

  it("is not there on a storage without its tables", () => {
    expect(mountReleaseNotes({ storage: {}, auth, translator, clock: () => now, webOrigins: [], dev: true, trustProxy: false })).toBeUndefined();
  });
});
