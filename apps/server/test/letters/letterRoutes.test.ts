import type { AddressInfo } from "node:net";

import { LETTERS_CONFIG, lettersSchema, metTodaySchema, reportedSchema, sentLetterSchema, talkSchema, threadSchema, type LettersFrom, type PublicKey, type social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChatTranslationService } from "../../src/chat/ChatTranslationService.js";
import { createChatTranslateHandler } from "../../src/chat/chatTranslateRoutes.js";
import { PrivateTranslation } from "../../src/chat/privateTranslate.js";
import { SaidTexts } from "../../src/chat/SaidTexts.js";
import { FriendService } from "../../src/friends/FriendService.js";
import { createFriendHandler } from "../../src/friends/friendRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { createLetterHandler } from "../../src/letters/letterRoutes.js";
import { LetterService } from "../../src/letters/LetterService.js";
import type { SocialLink } from "../../src/social/SocialGateway.js";
import { SocialHub } from "../../src/social/SocialHub.js";
import { FriendStore } from "../../src/storage/FriendStore.js";
import { LetterStore } from "../../src/storage/LetterStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { ScriptRunner } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { FakeClock } from "../cup/fakeClock.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds, type SentText } from "../noAccountIds.js";

/** Letters over HTTP, and what every page of both accounts hears of them on the social line. */

const ORIGIN = "http://localhost:3000";
/** Early in a UTC day. */
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const { strangersADay, letterLength, pageLetters, reasonLength } = LETTERS_CONFIG;
const NOBODY = "0123456789abcdef0123456789abcdef";

const PEOPLE = ["ann", "ben", "cid"] as const;
type Name = string;
const idOf = (name: Name): string => `account-${name}`;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("letter_routes");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("letters over HTTP on $name", ({ open, available }) => {
  describe.runIf(available)("with the accounts it keeps", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let clock: FakeClock;
    let hub: SocialHub;
    let store: LetterStore;
    let service: LetterService;
    let friends: FriendStore;
    let server: ReturnType<typeof createHealthHttpServer>;
    /** What the lobby and the tables have said, for all to read. */
    let said: SaidTexts;
    let isOn: boolean;
    /** What the database does instead of its work; it is asked first. */
    let instead: (() => Promise<void>) | undefined;
    /** What waits for a page that comes is counted already, and told only after this. */
    let afterCount: (() => Promise<void>) | undefined;
    /** What the outside service was asked. */
    let translated: string[];
    let logged: string[];
    /** Every answer and every message of the test: none may name an account by its id. */
    let sent: SentText[];
    let presses: number;
    const { error } = console;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      clock = new FakeClock(NOW);
      [isOn, instead, afterCount, presses, said] = [true, undefined, undefined, 0, new SaidTexts()];
      [translated, logged, sent] = [[], [], []];
      const log = (line: string): void => void logged.push(line);
      console.error = (...line: unknown[]) => log(line.map(String).join(" "));
      const db: ScriptRunner = {
        runScript: async (script, keep) => {
          await instead?.();
          return storage.runScript(script, keep);
        }
      };
      store = new LetterStore(storage);
      friends = new FriendStore(storage);
      hub = new SocialHub({
        circleOf: async () => new Map(),
        lettersWait: async (userId) => {
          const waits = await service.waits(userId);
          await afterCount?.();
          return waits;
        },
        lastSeen: { now: async () => undefined },
        clock: clock.now,
        createScheduler: clock.createScheduler,
        log
      });
      service = new LetterService({ store: new LetterStore(db), accounts: storage, words: { filter: (text) => text.replace(/\bbad\b/gu, "****") }, hub, clock: clock.now, log });
      const auth = {
        resolveToken: async (token: string) => {
          const user = await storage.getUserById(idOf(token));
          return user && { id: user.id, publicKey: user.publicKey, username: user.username, avatar: user.avatar, avatarVersion: user.updatedAt };
        }
      };
      const friendService = new FriendService({
        db: storage, accounts: storage, games: storage, hub, calls: { call: () => "offline" }, isBonusOn: () => false, onLaid: () => undefined,
        onBlock: (blocker, other) => service.blockChanged(blocker, other), clock: clock.now, log
      });
      const translation = new ChatTranslationService({
        translator: {
          translateText: async ({ text, targetLanguage }) => {
            translated.push(`${targetLanguage}: ${text}`);
            return { translatedText: `${text} (${targetLanguage})`, detectedSourceLanguage: "en" };
          }
        },
        clock: clock.now, dailyCharLimit: 10_000, monthlyCharLimit: 100_000, cacheMaxEntries: 100
      });
      const common = { webOrigins: [ORIGIN], clock: clock.now, dev: false };
      server = createHealthHttpServer({
        apiHandlers: [
          createChatTranslateHandler({ translation, rateLimitPerMinute: 100, isChatText: (text) => said.has(text), trustProxy: true, ...common }),
          createFriendHandler({ auth, service: friendService, trustProxy: true, ...common }),
          createLetterHandler({ auth, service, translation: new PrivateTranslation({ service: translation, isOn: () => true, maxKept: 100, log }), isOn: () => isOn, ...common })
        ]
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      for (const name of PEOPLE) await join(name);
    });

    afterEach(async () => {
      console.error = error;
      await new Promise((resolve) => server.close(resolve));
      await hub.stop();
      await drop();
      expectNoAccountIds(sent, ["account-"]);
      expect(logged).toEqual([]);
    });

    const join = async (name: Name): Promise<void> => {
      await storage.createUser({ id: idOf(name), username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });
    };
    const keyOf = async (name: Name): Promise<PublicKey> => (await storage.getUserById(idOf(name)))!.publicKey;
    const met = (...names: Name[]): Promise<void> => store.meet(names.map(idOf), clock.now());
    const block = (who: Name, other: Name) => friends.block(idOf(who), idOf(other), clock.now());
    const befriend = async (who: Name, other: Name): Promise<void> => {
      await friends.ask(idOf(who), idOf(other), clock.now());
      await friends.answer(idOf(other), idOf(who), true, clock.now());
    };

    /** `who`: `null` is a guest. */
    const request = async (who: Name | null, method: string, path: string, body?: unknown): Promise<[status: number, answer: unknown]> => {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
        method,
        headers: { origin: ORIGIN, ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
        ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
      });
      const text = await response.text();
      sent.push({ what: `${method} ${path} to ${who}`, text });
      return [response.status, JSON.parse(text)];
    };
    /** What `schema` reads of the answer, or the refusal in short. */
    const asked = async <T>(schema: { parse(value: unknown): T }, ...what: Parameters<typeof request>): Promise<T | string> => {
      const [status, answer] = await request(...what);
      return status === 200 ? schema.parse(answer) : `${status} ${(answer as { error: string }).error}`;
    };
    const done = <T>(answer: T | string): T => {
      if (typeof answer === "string") throw new Error(`It was refused: ${answer}`);
      return answer;
    };

    const newPress = (): string => `00000000-0000-4000-8000-${String((presses += 1)).padStart(12, "0")}`;
    const send = async (who: Name, other: Name, text: string, pressId = newPress()) => {
      // Nobody is held up here for writing too fast.
      clock.advance(2_000);
      return asked(sentLetterSchema, who, "POST", "/letters/send", { to: await keyOf(other), pressId, text });
    };
    /** Sends it, and gives the talk it is in. */
    const talkOf = async (...letter: Parameters<typeof send>): Promise<string> => done(await send(...letter)).thread.id;
    const answer = (who: Name, threadId: string, accept: boolean) => asked(threadSchema, who, "POST", "/letters/answer", { threadId, accept });
    const read = (who: Name, threadId: string, seq: number) => asked(threadSchema, who, "POST", "/letters/read", { threadId, seq });
    const talk = async (who: Name, other: Name, query = "") => done(await asked(talkSchema, who, "GET", `/letters/with/${await keyOf(other)}${query}`));
    const choose = (who: Name, from: LettersFrom) => request(who, "POST", "/letters/settings", { from });
    const inShort = ({ with: { name }, state, unread, last }: social.ThreadRow): string => `${name} ${state} ${unread}: ${last.mine ? "me" : "them"}, ${last.text}`;
    const lists = async (who: Name) => {
      const { threads, requests, from } = done(await asked(lettersSchema, who, "GET", "/letters"));
      return { threads: threads.map(inShort), requests: requests.map(inShort), from };
    };

    /** A page of the account on the social line. */
    const come = async (who: Name) => {
      const heard: social.ServerMessage[] = [];
      /** What waits, as each message about letters says it. */
      const told: unknown[] = [];
      const link: SocialLink = {
        id: `page ${heard.length}`,
        userId: idOf(who),
        publicKey: await keyOf(who),
        name: who,
        send: (message) => {
          heard.push(message);
          if (message.type === "SOCIAL_LETTER" || message.type === "SOCIAL_THREAD") told.push(message.unread);
          sent.push({ what: `${message.type} to ${who}`, text: JSON.stringify(message) });
        }
      };
      hub.connected(link);
      await expect.poll(() => heard.length).toBeGreaterThan(0);
      const state = heard.shift() as Extract<social.ServerMessage, { type: "SOCIAL_STATE" }>;
      return { heard, told, waiting: { letters: state.unread.letters, requests: state.unread.requests } };
    };
    type Page = Awaited<ReturnType<typeof come>>;
    const inWords = (message: social.ServerMessage): string => {
      if (message.type === "SOCIAL_LETTER") return `letter ${message.letter.seq} of ${message.letter.mine ? "me" : "them"}, ${message.notice ? "a notice" : "no notice"}; ${inShort(message.thread)}`;
      return message.type === "SOCIAL_THREAD" ? `talk; ${inShort(message.thread)}` : message.type;
    };
    let ends = 0;
    /** What the pages have heard since they were asked last. */
    const newsOf = async (...pages: readonly Page[]): Promise<string[][]> => {
      // Everything is told in turn: what is told after this letter's telling is told after all before it.
      const end = `end-${(ends += 1)}`;
      for (const name of [`${end}-a`, `${end}-b`]) await join(name);
      await befriend(`${end}-a`, `${end}-b`);
      const last = await come(`${end}-b`);
      await send(`${end}-a`, `${end}-b`, "end");
      await expect.poll(() => last.heard.length).toBe(1);
      return pages.map(({ heard }) => heard.splice(0).map(inWords));
    };

    describe("a stranger's first letter", () => {
      it("is a request: it reaches every page of both, and the second one waits for the yes", async () => {
        await met("ann", "ben");
        const [ann, annsPhone, ben, bensPhone, cid] = [await come("ann"), await come("ann"), await come("ben"), await come("ben"), await come("cid")];
        expect((await talk("ann", "ben")).may).toBe("request");
        const { letter, thread } = done(await send("ann", "ben", " Well played! "));
        expect([letter, thread.state]).toEqual([{ seq: 1, at: clock.now(), mine: true, text: "Well played!" }, "waits"]);
        expect(await lists("ben")).toEqual({ threads: [], requests: ["ann asks 1: them, Well played!"], from: "all" });
        expect(await lists("ann")).toEqual({ threads: ["ben waits 0: me, Well played!"], requests: [], from: "all" });
        const [toAnn, toBen] = [["letter 1 of me, no notice; ben waits 0: me, Well played!"], ["letter 1 of them, a notice; ann asks 1: them, Well played!"]];
        expect(await newsOf(ann, annsPhone, ben, bensPhone, cid)).toEqual([toAnn, toAnn, toBen, toBen, []]);

        expect([await send("ann", "ben", "Hello?"), (await talk("ann", "ben")).may]).toEqual(["409 waits", "waits"]);
        expect((await talk("ben", "ann")).letters.map(({ text }) => text)).toEqual(["Well played!"]);
        expect(await newsOf(ann, ben)).toEqual([[], []]);
      });

      it("opens the talk with a yes, or with an answer, and both hear of that", async () => {
        await met(...PEOPLE);
        const [toBen, toCid] = [await talkOf("ann", "ben", "Hello Ben"), await talkOf("ann", "cid", "Hello Cid")];
        const [ann, ben] = [await come("ann"), await come("ben")];
        expect(done(await answer("ben", toBen, true)).thread.state).toBe("open");
        expect(await newsOf(ann, ben)).toEqual([["talk; ben open 0: me, Hello Ben"], ["talk; ann open 1: them, Hello Ben"]]);
        // Once more, and after it, changes nothing.
        expect([done(await answer("ben", toBen, true)).thread.state, done(await answer("ben", toBen, false)).thread.state]).toEqual(["open", "open"]);
        expect(await newsOf(ann, ben)).toEqual([[], []]);
        expect(done(await send("ann", "ben", "Again?")).letter.seq).toBe(2);

        expect(done(await send("cid", "ann", "Hello Ann")).thread).toMatchObject({ id: toCid, state: "open" });
        expect(done(await send("ann", "cid", "Again?")).letter.seq).toBe(3);
      });

      it("that is refused looks to its author as one that waits, and they hear nothing", async () => {
        await met("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        const [ann, ben, bensPhone] = [await come("ann"), await come("ben"), await come("ben")];
        const before = [await lists("ann"), await talk("ann", "ben"), await send("ann", "ben", "Hello?")];
        expect(done(await answer("ben", threadId, false)).thread.state).toBe("gone");
        expect(await newsOf(ann, ben, bensPhone)).toEqual([[], ["talk; ann gone 0: them, Hello"], ["talk; ann gone 0: them, Hello"]]);
        expect([await lists("ann"), await talk("ann", "ben"), await send("ann", "ben", "Hello?")]).toEqual(before);
        expect(await lists("ben")).toEqual({ threads: [], requests: [], from: "all" });
        expect(await talk("ben", "ann")).toEqual({ thread: null, letters: [], may: "open" });
      });

      it("gets the first of two answers that come at once, whichever that is", async () => {
        await met("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        const ann = await come("ann");
        const both = await Promise.all([answer("ben", threadId, true), answer("ben", threadId, false)]);
        const [state, other] = both.map((one) => done(one).thread.state);
        expect(state).toBe(other);
        expect((await talk("ann", "ben")).may).toBe(state === "open" ? "open" : "waits");
        expect(await newsOf(ann)).toEqual([state === "open" ? ["talk; ben open 0: me, Hello"] : []]);
      });

      it("whose writer was blocked just before is not opened by a yes, and the writer hears nothing", async () => {
        await met("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        const ann = await come("ann");
        await block("ben", "ann");
        expect(done(await answer("ben", threadId, true)).thread.state).toBe("gone");
        expect([await newsOf(ann), (await lists("ann")).threads]).toEqual([[[]], ["ben waits 0: me, Hello"]]);
      });

      it("can be written to so many in a day, and what is no first letter to a stranger does not count", async () => {
        const strangers = Array.from({ length: strangersADay + 1 }, (_, n) => `stranger-${n}`);
        for (const name of strangers) await join(name);
        await met("ann", ...strangers);
        await befriend("ann", "ben");
        for (const name of strangers.slice(1)) {
          const pressId = newPress();
          const { letter } = done(await send("ann", name, "Hello", pressId));
          // No answer came, and the page sends it again.
          expect(done(await send("ann", name, "Hello", pressId)).letter).toEqual(letter);
          expect(await send("ann", name, "Hello?")).toBe("409 waits");
          done(await send("ann", "ben", `To ${name}`));
        }
        expect(await send("ann", strangers[0]!, "Hello")).toBe("409 enough_new");
        done(await send("ann", "ben", "Friends are no strangers"));
        done(await send("stranger-0", "ann", "Hello"));
        done(await send("ann", "stranger-0", "An answer is no first letter"));

        await join("gil");
        await met("ann", "gil");
        expect(await send("ann", "gil", "Hello")).toBe("409 enough_new");
        clock.advance(DAY - (clock.now() % DAY));
        done(await send("ann", "gil", "Hello"));
      });

      it("counts once when one press comes twice at the same moment, and not when it could not be written", async () => {
        await met("ann", "ben");
        const [to, pressId] = [await keyOf("ben"), newPress()];
        let scripts = 0;
        let bothAsk = (): void => undefined;
        const asking = new Promise<void>((resolve) => (bothAsk = resolve));
        // Both are told that she may, before either writes.
        instead = async () => {
          if ((scripts += 1) === 2) bothAsk();
          await asking;
        };
        const both = await Promise.all([1, 2].map(() => asked(sentLetterSchema, "ann", "POST", "/letters/send", { to, pressId, text: "Hello" })));
        expect(both.map((one) => done(one).letter.seq)).toEqual([1, 1]);

        await met("ann", "cid");
        for (let n = 0; n < strangersADay; n += 1) {
          scripts = 0;
          instead = async () => {
            if ((scripts += 1) === 2) throw new Error("no database");
          };
          expect(await send("ann", "cid", "Hello")).toBe("500 internal_error");
        }
        instead = undefined;
        expect(new Set(logged.splice(0))).toEqual(new Set(["[letters] route failed: Error"]));
        const strangers = Array.from({ length: strangersADay }, (_, n) => `stranger-${n}`);
        for (const name of strangers) await join(name);
        await met("ann", ...strangers);
        const answers = [];
        for (const name of strangers) answers.push(typeof (await send("ann", name, "Hello")));
        expect(answers.filter((one) => one === "object")).toHaveLength(strangersADay - 1);
      });
    });

    describe("who may write", () => {
      it("a friend at once; nobody whom one has not met; nobody to oneself or to who is gone", async () => {
        await befriend("ann", "ben");
        expect((await talk("ann", "ben")).may).toBe("open");
        expect(done(await send("ann", "ben", "Hello")).thread.state).toBe("open");
        expect([await send("ann", "cid", "Hello"), (await talk("ann", "cid")).may]).toEqual(["409 not_allowed", "not_allowed"]);
        expect(await send("ann", "ann", "Hello")).toBe("409 yourself");
        expect(await request("ann", "POST", "/letters/send", { to: NOBODY, pressId: newPress(), text: "Hello" })).toEqual([409, { error: "gone" }]);
        for (const key of [NOBODY, "ann", "", await keyOf("ann")]) expect(await request("ann", "GET", `/letters/with/${key}`)).toEqual([404, { error: "not_found" }]);
      });

      it("a player chooses who, and it is kept", async () => {
        await met("ann", "ben");
        await befriend("cid", "ben");
        expect(await choose("ben", "friends")).toEqual([200, { from: "friends" }]);
        expect((await lists("ben")).from).toBe("friends");
        expect([await send("ann", "ben", "Hello"), typeof (await send("cid", "ben", "Hello"))]).toEqual(["409 closed", "object"]);
        await choose("ben", "none");
        expect([await send("ann", "ben", "Hello"), await send("cid", "ben", "Hello")]).toEqual(["409 closed", "409 closed"]);
      });

      it("a block is answered like the choice to get letters from nobody, and neither side hears of it", async () => {
        await met(...PEOPLE);
        const talks = [await talkOf("ann", "ben", "Hello"), await talkOf("ann", "cid", "Hello")];
        await answer("ben", talks[0]!, true);
        await answer("cid", talks[1]!, true);
        await block("ben", "ann");
        await choose("cid", "none");
        const ann = await come("ann");
        const seen = async (other: Name) => {
          const { thread, letters, may } = await talk("ann", other);
          return [may, letters.map(({ text }) => text), thread?.state, await send("ann", other, "Are you there?")];
        };
        expect(await seen("ben")).toEqual(["closed", ["Hello"], "open", "409 closed"]);
        expect(await seen("cid")).toEqual(await seen("ben"));
        expect(await newsOf(ann)).toEqual([[]]);
        expect(await send("ben", "ann", "I have blocked you")).toBe("409 closed");
        expect((await lists("ben")).threads).toEqual([]);
      });

      it("a block takes the talk off every page of who gave it, with what waited in it, and a block taken back brings it again; the other one hears nothing", async () => {
        await met(...PEOPLE);
        const toBen = await talkOf("ann", "ben", "Hello");
        await answer("ben", toBen, true);
        await talkOf("cid", "ben", "May I?");
        const [ann, ben, bensPhone, cid] = [await come("ann"), await come("ben"), await come("ben"), await come("cid")];
        const press = async (deed: "block" | "unblock", other: Name) => expect((await request("ben", "POST", `/friends/${deed}`, { player: await keyOf(other) }))[0]).toBe(200);
        const talks = async () => (await newsOf(ann, ben, bensPhone, cid)).map((news) => news.filter((one) => one.startsWith("talk")));

        await press("block", "ann");
        await press("block", "cid");
        const gone = ["talk; ann gone 0: them, Hello", "talk; cid gone 0: them, May I?"];
        expect(await talks()).toEqual([[], gone, gone, []]);
        await press("unblock", "ann");
        await press("unblock", "cid");
        const back = ["talk; ann open 1: them, Hello", "talk; cid asks 1: them, May I?"];
        expect(await talks()).toEqual([[], back, back, []]);
        const [both, noAnn, none] = [{ letters: 1, requests: 1 }, { letters: 0, requests: 1 }, { letters: 0, requests: 0 }];
        expect([ben.waiting, ben.told, (await come("ben")).waiting]).toEqual([both, [noAnn, none, { letters: 1, requests: 0 }, both], both]);
      });

      it("a block between two without a talk is no news of letters", async () => {
        const ben = await come("ben");
        await request("ben", "POST", "/friends/block", { player: await keyOf("ann") });
        expect([(await newsOf(ben)).flat().filter((one) => one.startsWith("talk")), ben.told]).toEqual([[], []]);
      });

      it("a letter that comes just as its writer is blocked shows no notice of itself", async () => {
        await befriend("ann", "ben");
        const [ann, ben] = [await come("ann"), await come("ben")];
        let scripts = 0;
        instead = async () => {
          // After it was asked whether she may, before she does.
          if ((scripts += 1) === 2) await block("ben", "ann");
        };
        expect(done(await send("ann", "ben", "Hello")).thread.state).toBe("open");
        instead = undefined;
        expect(await newsOf(ann, ben)).toEqual([["letter 1 of me, no notice; ben open 0: me, Hello"], []]);
      });
    });

    describe("a letter", () => {
      it("is masked as in the lobby, has up to 500 characters as a player counts them, and one press sends one", async () => {
        await befriend("ann", "ben");
        const ben = await come("ben");
        const pressId = newPress();
        const first = done(await send("ann", "ben", "A bad hand", pressId));
        expect(first.letter.text).toBe("A **** hand");
        expect(done(await send("ann", "ben", "A bad hand", pressId)).letter).toEqual(first.letter);
        expect(await newsOf(ben)).toEqual([["letter 1 of them, a notice; ann open 1: them, A **** hand"]]);

        const longest = "\u{1F600}".repeat(letterLength);
        expect(done(await send("ann", "ben", longest)).letter.text).toBe(longest);
        for (const text of [`${longest}a`, "", "  ", "a\0b", 1, null]) expect(await send("ann", "ben", text as string)).toBe("400 invalid_input");
      });

      it("comes in pages, the newest first, and the last of them is empty", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Letter 1");
        for (let n = 2; n <= pageLetters + 2; n += 1) await send(n % 2 === 0 ? "ben" : "ann", n % 2 === 0 ? "ann" : "ben", `Letter ${n}`);
        const newest = await talk("ann", "ben");
        expect([newest.thread?.id, newest.letters.length, newest.letters[0]?.seq, newest.letters.at(-1)]).toMatchObject([threadId, pageLetters, 3, { seq: pageLetters + 2, mine: false }]);
        expect((await talk("ann", "ben", "?before=3")).letters.map(({ seq, mine }) => [seq, mine])).toEqual([[1, true], [2, false]]);
        expect((await talk("ann", "ben", "?before=1")).letters).toEqual([]);
        for (const before of ["", "0", "-1", "1.5", "x", "2147483648"]) expect(await request("ann", "GET", `/letters/with/${await keyOf("ben")}?before=${before}`)).toEqual([400, { error: "invalid_input" }]);
      });

      it("is written no faster than in the lobby: five at once, then one in two seconds", async () => {
        await befriend("ann", "ben");
        const to = await keyOf("ben");
        const now = () => asked(sentLetterSchema, "ann", "POST", "/letters/send", { to, pressId: newPress(), text: "Hello" });
        const all = [];
        for (let n = 0; n < 6; n += 1) all.push(await now());
        expect(all.map((one) => (typeof one === "string" ? one : "sent"))).toEqual([...Array(5).fill("sent"), "429 rate_limited"]);
        clock.advance(2_000);
        expect(typeof (await now())).toBe("object");
      });
    });

    describe("what waits", () => {
      it("is told to a page as it comes, and is right also for one that comes later", async () => {
        await befriend("ann", "ben");
        await met("ben", "cid");
        const threadId = await talkOf("ann", "ben", "One");
        await send("ann", "ben", "Two");
        const ben = await come("ben");
        expect(ben.waiting).toEqual({ letters: 2, requests: 0 });
        await send("cid", "ben", "May I?");
        await newsOf(ben);
        expect((await come("ben")).waiting).toEqual({ letters: 2, requests: 1 });
        expect(done(await read("ben", threadId, 1)).thread).toMatchObject({ unread: 1, readSeq: 1 });
        await newsOf(ben);
        expect((await come("ben")).waiting).toEqual({ letters: 1, requests: 1 });
        await answer("ben", (await talk("ben", "cid")).thread!.id, false);
        await newsOf(ben);
        expect((await come("ben")).waiting).toEqual({ letters: 1, requests: 0 });
        // A page that was there all the time was told the same.
        expect(ben.told).toEqual([{ letters: 2, requests: 1 }, { letters: 1, requests: 1 }, { letters: 1, requests: 0 }]);
        expect((await come("ann")).waiting).toEqual({ letters: 0, requests: 0 });
      });

      it("is read on every device of the reader, never goes back, and the author is not told", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "One");
        await send("ann", "ben", "Two");
        const [ann, ben, bensPhone] = [await come("ann"), await come("ben"), await come("ben")];
        await read("ben", threadId, 2);
        expect(await newsOf(ann, ben, bensPhone)).toEqual([[], ["talk; ann open 0: them, Two"], ["talk; ann open 0: them, Two"]]);
        expect(done(await read("ben", threadId, 1)).thread.readSeq).toBe(2);
        expect(await newsOf(ben)).toEqual([[]]);
      });

      it("a letter that is written while the page is just coming is told after what waited, and counts", async () => {
        await befriend("ann", "ben");
        let letIn = (): void => undefined;
        const slow = new Promise<void>((resolve) => (letIn = resolve));
        let isCounted = false;
        afterCount = () => {
          isCounted = true;
          return slow;
        };
        const isComing = come("ben");
        await expect.poll(() => isCounted).toBe(true);
        let scripts = 0;
        instead = async () => void (scripts += 1);
        await send("ann", "ben", "Hello");
        // Whether she may, the letter, and Ben's list for the telling.
        await expect.poll(() => scripts).toBe(3);
        await store.list(idOf("ben"), clock.now());
        [afterCount, instead] = [undefined, undefined];
        letIn();
        const { heard, waiting } = await isComing;
        expect(waiting).toEqual({ letters: 0, requests: 0 });
        await expect.poll(() => heard.map(inWords)).toEqual(["letter 1 of them, a notice; ann open 1: them, Hello"]);
        expect((await come("ben")).waiting).toEqual({ letters: 1, requests: 0 });
      });
    });

    describe("a letter in another language", () => {
      const translate = (who: Name | null, threadId: string, seq: unknown, targetLanguage: unknown = "lv") => request(who, "POST", "/letters/translate", { threadId, seq, targetLanguage });
      const UNKNOWN = [404, { error: "unknown_message" }];

      it("is for its two readers alone: to an outsider it is like one that never was, and nobody can ask for its words in public", async () => {
        await befriend("ann", "ben");
        const text = "We meet on Friday";
        const threadId = await talkOf("ann", "ben", text);
        expect([await translate("cid", threadId, 1), await translate("ben", threadId, 2), await translate("ben", "no-such-talk", 1), await translate("ben", threadId, 2_147_483_646)]).toEqual([UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN]);
        expect(translated).toEqual([]);

        expect(await translate("ben", threadId, 1)).toEqual([200, { translatedText: `${text} (lv)`, targetLanguage: "lv", detectedSourceLanguage: "en" }]);
        // Also now that it is remembered.
        expect(await translate("cid", threadId, 1)).toEqual(UNKNOWN);
        expect(said.has(text)).toBe(false);
        expect(await request(null, "POST", "/chat/translate", { text, targetLanguage: "lv" })).toEqual(UNKNOWN);
        expect(translated).toEqual([`lv: ${text}`]);
      });

      it("is the one with this number, up to its full length", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "One");
        await send("ann", "ben", "a".repeat(letterLength));
        await send("ann", "ben", "Three");
        expect([(await translate("ben", threadId, 2))[0], (await translate("ben", threadId, 1))[0]]).toEqual([200, 200]);
        expect(translated).toEqual([`lv: ${"a".repeat(letterLength)}`, "lv: One"]);
        expect(await translate("ben", threadId, 1, "xx")).toEqual([400, { error: "language_not_served" }]);
      });
    });

    describe("a report", () => {
      const report = (who: Name, threadId: string, reason: unknown = "He is rude") => asked(reportedSchema, who, "POST", "/letters/report", { threadId, reason });
      const kept = async () => (await store.listReports({ isClosed: false, limit: 9, offset: 0 })).map(({ reporter, reported, reason }) => `${reporter.name} of ${reported.name}: ${reason}`);

      it("is made by one of the two alone: to an outsider the talk is not there", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        expect([await report("cid", threadId), await report("ben", "no-such-talk")]).toEqual(["404 not_found", "404 not_found"]);
        expect(await kept()).toEqual([]);
        expect([await report("ann", threadId), await report("ben", threadId)]).toEqual([{ answer: "reported" }, { answer: "reported" }]);
      });

      it("goes to the administrator once until it is closed, in the player's own words, and the other one hears nothing", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        const [ann, ben] = [await come("ann"), await come("ben")];
        const before = [await lists("ann"), await talk("ann", "ben")];
        // Not masked: whoever quotes a bad word has to be understood.
        expect(await report("ben", threadId, "  A bad word, every day ")).toEqual({ answer: "reported" });
        expect(await report("ben", threadId, "Once more")).toEqual({ answer: "already" });
        expect(await kept()).toEqual(["ben of ann: A bad word, every day"]);
        expect(await newsOf(ann, ben)).toEqual([[], []]);
        expect([await lists("ann"), await talk("ann", "ben")]).toEqual(before);
      });

      it("says something, in up to 200 characters as a player counts them", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        const longest = "\u{1F600}".repeat(reasonLength);
        for (const reason of [`${longest}a`, "", "  ", "a\0b", 1, null]) expect(await report("ben", threadId, reason)).toBe("400 invalid_input");
        expect(await report("ben", threadId, longest)).toEqual({ answer: "reported" });
        expect(reasonLength).toBe(200);
      });
    });

    describe("whom one has met today", () => {
      const metBy = async (who: Name) => done(await asked(metTodaySchema, who, "GET", "/letters/met")).met;
      const person = async (name: Name) => ({ u: await keyOf(name), name, avatar: "avatar-01" });

      it("are those of the tables of the last 24 hours, the last one first, and nobody the player has blocked", async () => {
        expect(await metBy("ann")).toEqual([]);
        await met("ann", "ben");
        clock.advance(HOUR);
        await met("ann", "cid");
        expect(await metBy("ann")).toEqual([await person("cid"), await person("ben")]);
        await block("ann", "cid");
        expect(await metBy("ann")).toEqual([await person("ben")]);
        // Who is blocked is never told.
        expect(await metBy("cid")).toEqual([await person("ann")]);
        clock.advance(DAY - HOUR);
        expect(await metBy("ann")).toEqual([]);
      });

      it("are told to nobody else, and not while letters are switched off", async () => {
        await met("ann", "ben");
        expect(await request(null, "GET", "/letters/met")).toEqual([401, { error: "unauthorized" }]);
        isOn = false;
        expect(await request("ann", "GET", "/letters/met")).toEqual([503, { error: "switched_off" }]);
      });
    });

    describe("an account that is deleted", () => {
      /** As the administrator deletes it. */
      const remove = async (name: Name): Promise<void> => {
        const tell = await service.farewell(idOf(name));
        await storage.hardDeleteUser(idOf(name));
        tell();
      };

      it("takes its talks off every open page of the others, with what waited in them", async () => {
        for (const [who, other] of [["ann", "ben"], ["ann", "cid"], ["cid", "ben"]] as const) await befriend(who, other);
        await send("ann", "ben", "Hello");
        await send("cid", "ben", "Hi");
        await send("cid", "ann", "And you");
        const [bens, cids] = [await come("ben"), await come("cid")];
        expect(bens.waiting).toEqual({ letters: 2, requests: 0 });
        await remove("ann");
        expect(await newsOf(bens, cids)).toEqual([["talk; ann gone 0: them, Hello"], ["talk; ann gone 0: me, And you"]]);
        expect([bens.told, cids.told]).toEqual([[{ letters: 1, requests: 0 }], [{ letters: 0, requests: 0 }]]);
        expect((await lists("ben")).threads).toEqual(["cid open 1: them, Hi"]);
        await remove("cid");
        expect(await newsOf(bens)).toEqual([["talk; cid gone 0: them, Hi"]]);
      });

      it("cannot be answered any more by whoever has not heard of it", async () => {
        await met("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        await remove("ann");
        expect([await answer("ben", threadId, true), await answer("ben", threadId, false)]).toEqual(["404 not_found", "404 not_found"]);
      });

      it("is gone also for whoever still waits for its yes after a no, and who has blocked it hears nothing", async () => {
        await met("ann", "ben", "cid");
        await answer("ann", await talkOf("ben", "ann", "Hello"), false);
        await send("ann", "cid", "Hi");
        await block("cid", "ann");
        const [bens, cids] = [await come("ben"), await come("cid")];
        await remove("ann");
        expect(await newsOf(bens, cids)).toEqual([["talk; ann gone 0: me, Hello"], []]);
      });
    });

    describe("who may not, and what goes wrong", () => {
      const POSTS = ["send", "read", "answer", "settings", "translate", "report"];

      it("a guest and an unknown token are let into nothing", async () => {
        for (const who of [null, "nobody"]) {
          for (const path of ["/letters", `/letters/with/${NOBODY}`]) expect(await request(who, "GET", path)).toEqual([401, { error: "unauthorized" }]);
          for (const path of POSTS) expect(await request(who, "POST", `/letters/${path}`, {})).toEqual([401, { error: "unauthorized" }]);
        }
      });

      it("an outsider can neither read nor answer a talk", async () => {
        await met("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        for (const who of ["cid", "ann"]) expect(await answer(who, threadId, true)).toEqual(who === "cid" ? "404 not_found" : expect.objectContaining({ thread: expect.objectContaining({ state: "waits" }) }));
        expect(await read("cid", threadId, 1)).toBe("404 not_found");
        expect((await lists("ben")).requests).toEqual(["ann asks 1: them, Hello"]);
      });

      it("nothing is written or read while letters are switched off", async () => {
        await befriend("ann", "ben");
        const threadId = await talkOf("ann", "ben", "Hello");
        isOn = false;
        expect([await send("ann", "ben", "Hello"), await read("ben", threadId, 1)]).toEqual(["503 switched_off", "503 switched_off"]);
        for (const path of ["/letters", `/letters/with/${await keyOf("ben")}`]) expect(await request("ann", "GET", path)).toEqual([503, { error: "switched_off" }]);
        expect(await request("ben", "POST", "/letters/translate", { threadId, seq: 1, targetLanguage: "lv" })).toEqual([503, { error: "switched_off" }]);
        expect(await request("ben", "POST", "/letters/report", { threadId, reason: "He is rude" })).toEqual([503, { error: "switched_off" }]);
        isOn = true;
        expect((await lists("ben")).threads).toEqual(["ann open 1: them, Hello"]);
      });

      it("only what the page sends is understood", async () => {
        for (const path of POSTS) for (const body of ["{", {}, { from: "me" }, { threadId: "a b", seq: 1, accept: true, targetLanguage: "lv" }]) expect(await request("ann", "POST", `/letters/${path}`, body)).toEqual([400, { error: "invalid_input" }]);
        for (const seq of [0, 1.5, "1", 2_147_483_647]) expect(await request("ann", "POST", "/letters/read", { threadId: "talk", seq })).toEqual([400, { error: "invalid_input" }]);
        for (const [method, path] of [["GET", "/letters/send"], ["POST", "/letters"], ["GET", "/letters/"], ["DELETE", "/letters"]] as const) expect(await request("ann", method, path)).toEqual([404, { error: "not_found" }]);
        expect(await request("ann", "GET", "/lettersome")).toEqual([404, { error: "Not found" }]);
        const preflight = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/letters/send`, { method: "OPTIONS", headers: { origin: ORIGIN } });
        expect([preflight.status, preflight.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
      });

      it("the words are in no log, whatever fails", async () => {
        await befriend("ann", "ben");
        await come("ben");
        const refused = Object.assign(new Error("My secret of account-ann"), { code: "57P01", detail: "Failing row contains (My secret)" });
        let scripts = 0;
        const failFrom = (n: number) => async () => {
          if ((scripts += 1) >= n) throw refused;
        };
        instead = failFrom(2);
        expect(await send("ann", "ben", "My secret")).toBe("500 internal_error");
        expect(logged.splice(0)).toEqual(["[letters] route failed: Error 57P01"]);

        // It is written, and only the telling fails: whoever wrote it does not hear of that.
        scripts = 0;
        instead = failFrom(3);
        expect(typeof (await send("ann", "ben", "My secret"))).toBe("object");
        await expect.poll(() => logged.splice(0)).toEqual(["[letters] somebody was not told of a letter (Error 57P01)"]);
        instead = undefined;
        expect((await lists("ben")).threads).toEqual(["ann open 1: them, My secret"]);
      });
    });
  });
});
