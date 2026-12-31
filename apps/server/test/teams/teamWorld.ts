import type { AddressInfo } from "node:net";

import { crestCode, crystalBonus, foundedTeamSchema, requestedCoinsSchema, TEAM_CONFIG, TEAM_PRICE, teamRefusedSchema, type LoadoutChoice, type Parcel, type PublicKey, type PublicLoadout, type social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect } from "vitest";

import { createAdminTeamHandler } from "../../src/admin/adminTeamRoutes.js";
import { ChatTranslationService } from "../../src/chat/ChatTranslationService.js";
import { createChatTranslateHandler } from "../../src/chat/chatTranslateRoutes.js";
import { PrivateTranslation } from "../../src/chat/privateTranslate.js";
import { SaidTexts } from "../../src/chat/SaidTexts.js";
import { createProfileHandler } from "../../src/http/profileRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { ParcelService } from "../../src/parcels/ParcelService.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import type { SocialLink } from "../../src/social/SocialGateway.js";
import { circleOf, SocialHub } from "../../src/social/SocialHub.js";
import type { StoredUser } from "../../src/auth/AuthStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { Script, ScriptRunner } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { TeamChatStore } from "../../src/storage/TeamChatStore.js";
import { TeamStore } from "../../src/storage/TeamStore.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { createCrestHandler } from "../../src/teams/crestRoutes.js";
import { mountTeams, type TeamsModule } from "../../src/teams/mountTeams.js";
import { TeamFacts } from "../../src/teams/TeamFacts.js";
import { WornCrests } from "../../src/teams/WornCrests.js";
import { createTeamHandler } from "../../src/teams/teamRoutes.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds, type SentText } from "../noAccountIds.js";

export const ORIGIN = "http://localhost:3000";
const ADMIN_ORIGIN = "http://localhost:3001";
export const ADMIN_IP = "203.0.113.9";
export const NOW = 1_800_000_000_000;
export const DAY = 86_400_000;
const { trustDays, trustGames } = TEAM_CONFIG;
export const CREST = "3-7-12-4-11-2-v1";
/** A team, a request and a player that never were. */
export const NOWHERE = "nowhere_nowhere_nowher";
export const NOBODY = "0123456789abcdef0123456789abcdef";

export type Name = string;
export const idOf = (name: Name): string => `account-${name}`;
let presses = 0;
/** What a page makes for each press. */
export const newPress = (): string => `abcdef00-0000-4000-8000-${String((presses += 1)).padStart(12, "0")}`;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: async () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("team_routes");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** The cookies of a signed-in admin, and the header that shows that the panel itself asks. */
export const SIGNED_IN = { cookie: "admin_session=signed-in; admin_csrf=token", "x-csrf-token": "token" };

/** Characters, for all chats together. */
export const TRANSLATED_A_DAY = 2_000;
const goodTranslator = async (text: string, language: string): Promise<string> => `${text} (${language})`;

export type TeamWorld = ReturnType<typeof teamWorld>;

/** Teams over HTTP with the accounts of a database, for the suites that press and read there. SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
export const describeTeamsOverHttp = (what: string, suite: (world: TeamWorld) => void): void =>
  describe.each([
    { name: "SQLite", open: openSqlite, available: true },
    { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
  ])(`${what} on $name`, ({ open, available }) => {
    describe.runIf(available)("with the accounts it keeps", () => suite(teamWorld(open)));
  });

function teamWorld(open: () => Promise<{ readonly storage: SqliteStorage | PostgresStorage; readonly drop: () => Promise<void> }>) {
  let storage: SqliteStorage | PostgresStorage;
  let drop: () => Promise<void>;
  let clock: FakeClock;
  let server: ReturnType<typeof createHealthHttpServer>;
  let hub: SocialHub;
  let teams: TeamsModule;
  let worn: WornCrests;
  let loadouts: LoadoutService;
  let store: StoreService;
  let parcels: ParcelService;
  let facts: TeamFacts;
  /** Whose tables were told to look again what they wear, by the account. */
  let redrawn: string[];
  /** What the loop of the teams does once a minute. */
  let round: () => Promise<void>;
  /** Every answer and every message of the test: none may name an account by its id. */
  let sent: SentText[];
  let logged: string[];
  /** What the lobby and the tables have said, for all to read. */
  let said: SaidTexts;
  /** What the test turns by hand. */
  const turned = {
    /** The switches `teams` and `teamPayouts`. */
    isOn: true,
    arePayoutsOn: true,
    /** The switch `crystal`. */
    isCrystalOn: true,
    /** Since when who is here now has been. */
    here: new Map<string, number>(),
    /** The crests that were drawn, or were to be. */
    drawn: [] as string[],
    canDraw: true,
    /** What the teams have asked the database since a test has emptied it, each with the lock it takes. */
    asked: [] as string[],
    /** The questions the database fails to answer. */
    broken: undefined as RegExp | undefined,
    /** The switch `privateTranslate`. */
    isTranslating: true,
    /** What the outside service was asked to translate, each text with the language. */
    translated: [] as string[],
    /** What that service says to a text and a language. */
    translator: goodTranslator
  };
  const counted: ScriptRunner = {
    runScript: (script, keep) => storage.runScript(countedScript(script, turned), keep)
  };

  beforeEach(async () => {
    ({ storage, drop } = await open());
    clock = new FakeClock(NOW);
    Object.assign(turned, { isOn: true, arePayoutsOn: true, isCrystalOn: true, here: new Map(), drawn: [], canDraw: true, asked: [], broken: undefined, isTranslating: true, translated: [], translator: goodTranslator });
    [sent, logged, redrawn, said] = [[], [], [], new SaidTexts()];
    // As the server does it: the tables ask for the look again once the one that is remembered is forgotten.
    worn = new WornCrests({ db: counted, isOn: () => turned.isOn, onChange: (userId) => loadouts.forget(userId), onOpened: (userId) => hub.toUser(userId, { type: "SOCIAL_PARCEL" }), clock: clock.now });
    // Somebody was here just before the server started: whoever is away then is known two minutes later.
    await join("early");
    await sql(`UPDATE users SET last_seen_at = ${NOW - 1}`);
    const log = (line: string): void => void logged.push(line);
    hub = new SocialHub({
      circleOf: async (userId) => circleOf([], await teams.service.matesOf(userId)),
      teamWaits: (userId) => teams.waits(userId),
      onVisit: (userId) => teams.visited(userId),
      lastSeen: { now: async (userIds) => userIds.forEach((userId) => void sql(`UPDATE users SET last_seen_at = @1 WHERE id = @2`, clock.now(), userId)) },
      clock: clock.now, createScheduler: clock.createScheduler, log
    });
    teams = await mountTeams({
      db: counted, pictures: storage, accounts: storage, words: { list: () => ["bad"], filter: (text) => text.replaceAll("bad", "****") }, onBalance: () => undefined, onFounded: () => undefined,
      hub: { onlineSince: (userId) => turned.here.get(userId) ?? hub.onlineSince(userId), isOnline: (userId) => hub.isOnline(userId), circleChanged: (userId) => hub.circleChanged(userId), toUser: (...news) => hub.toUser(...news) },
      arePayoutsOn: () => turned.arePayoutsOn, isCrystalOn: () => turned.isCrystalOn, worn, clock: clock.now, log,
      // The picture says which crest it is of, and in which width.
      draw: async (design) => {
        const code = crestCode(design);
        turned.drawn.push(code);
        if (!turned.canDraw) throw new Error("no such file");
        const picture = (size: number) => new TextEncoder().encode(`${code} ${size}`);
        return { 96: picture(96), 256: picture(256), 1024: picture(1024) };
      },
      startLoop: (wake) => {
        round = wake;
        return { kick: () => undefined, stop: async () => undefined };
      }
    });
    await teams.crests.settled();
    Object.assign(turned, { drawn: [], asked: [] });
    const auth = {
      resolveToken: async (token: string) => {
        if (token === "broken") throw Object.assign(new Error(`no row for ${idOf("ann")}`), { code: "08006" });
        const user = await storage.getUserById(idOf(token));
        if (user !== undefined) return { id: user.id, publicKey: user.publicKey, username: user.username, avatar: user.avatar, avatarVersion: user.updatedAt };
        // Deleted a moment after the token was read.
        return token === "ghost" ? { id: idOf(token), publicKey: NOBODY as never, username: token, avatar: "avatar-01", avatarVersion: 1 } : undefined;
      }
    };
    const { service, chat, crests, house } = teams;
    // One service for all chats, as in the game.
    const translation = new ChatTranslationService({
      translator: {
        translateText: async ({ text, targetLanguage }) => {
          turned.translated.push(`${targetLanguage}: ${text}`);
          return { translatedText: await turned.translator(text, targetLanguage), detectedSourceLanguage: "en" };
        }
      },
      clock: clock.now, dailyCharLimit: TRANSLATED_A_DAY, monthlyCharLimit: 100_000, cacheMaxEntries: 100
    });
    const privately = new PrivateTranslation({ service: translation, isOn: () => turned.isTranslating, maxKept: 100, log });
    const common = { isOn: () => turned.isOn, webOrigins: [ORIGIN], clock: clock.now, dev: false, trustProxy: true };
    const wallet = new WalletService({ coins: storage, clock: clock.now });
    facts = new TeamFacts({ db: counted, clock: clock.now });
    const deeds = { teams: facts };
    loadouts = new LoadoutService({ store: storage, wallet, ...deeds, crestOf: (userId) => worn.of(userId), clock: clock.now, onChange: (userId) => redrawn.push(userId) });
    const profiles = new ProfileService({ store: storage, wallet, loadouts, ...deeds, areTeamsOn: () => turned.isOn });
    store = new StoreService(wallet, deeds);
    parcels = new ParcelService({ db: storage, profiles, ...deeds, onOpened: () => undefined, onLaid: () => undefined, clock: clock.now, log });
    const adminAuth = { resolveSession: async (token: string) => (token === "signed-in" ? { tokenHash: "", createdAt: 1, lastUsedAt: 1, expiresAt: 1, ip: ADMIN_IP } : undefined), prolongSession: async () => false };
    server = createHealthHttpServer({
      apiHandlers: [
        createAdminTeamHandler({ adminAuth, house, webOrigins: [ADMIN_ORIGIN], dev: false }),
        createChatTranslateHandler({ translation, rateLimitPerMinute: 100, isChatText: (text) => said.has(text), ...common }),
        createCrestHandler({ crests, ...common }),
        createProfileHandler({ auth, profiles, ...common }),
        createTeamHandler({ auth, service, chat, lines: new TeamChatStore(counted), translation: privately, accounts: storage, ...common })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    for (const name of ["ann", "ben", "cid"]) await join(name);
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await Promise.all([hub.stop(), teams.stop()]);
    await drop();
    expectNoAccountIds(sent, ["account-"]);
  });

  const sql = (text: string, ...values: readonly (string | number)[]): Promise<unknown> =>
    storage.runScript(
      (function* () {
        return yield { sql: text, values };
      })(),
      () => true
    );
  const join = async (name: Name): Promise<void> => {
    const at = clock.now();
    await storage.createUser({ id: idOf(name), username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: at, updatedAt: at });
  };
  const keyOf = async (name: Name): Promise<string> => (await storage.getUserById(idOf(name)))!.publicKey;
  const pay = (name: Name, coins: number) => storage.applyLedger({ id: newPress(), userId: idOf(name), delta: coins, reason: "admin_adjust", ref: newPress(), now: NOW });
  const purseOf = (name: Name): Promise<number> => storage.getBalance(idOf(name));
  /** The account has its days and its games from now on. */
  const trust = async (name: Name): Promise<void> => {
    await sql(`UPDATE users SET created_at = ${NOW - trustDays * DAY} WHERE id = @1`, idOf(name));
    for (let n = 0; n < trustGames; n += 1) {
      await storage.recordGameResult({ id: `${name} ${n}`, userId: idOf(name), mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: NOW });
    }
  };

  /** They finish a game now. */
  const play = (name: Name) =>
    storage.recordGameResult({ id: newPress(), userId: idOf(name), mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: clock.now() });

  /** A page of the account comes on the social line. */
  const come = async (name: Name): Promise<TeamPage> => {
    const user = (await storage.getUserById(idOf(name)))!;
    const page = new TeamPage(user, sent);
    hub.connected(page);
    await expect.poll(() => page.isThere).toBe(true);
    return page;
  };

  /** `who`: `null` is a guest. `from`: the address the proxy names. */
  const send = async (who: Name | null, method: string, path: string, body?: unknown, from = "203.0.113.1"): Promise<Response> => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: { origin: ORIGIN, "x-forwarded-for": from, ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
    });
    sent.push({ what: `${method} ${path} to ${who}`, text: await response.clone().text() });
    return response;
  };
  /**
   * The admin's panel asks: the answer, or the status with the refusal. It alone names accounts by their id, so what it hears is not among `sent`.
   * `headers`: what its browser sends along; without them it is signed in.
   */
  const admin = async (method: "GET" | "PATCH", path: string, body?: unknown, headers: Readonly<Record<string, string>> = SIGNED_IN): Promise<unknown> => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/admin/${path}`, { method, headers: { origin: ADMIN_ORIGIN, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.headers.get("content-type") === "image/webp") return response.text();
    const answer = (await response.json()) as { readonly error?: string };
    return response.status === 200 ? answer : `${response.status} ${answer.error}`;
  };
  /** What a press comes to: the answer, or the status with the whole refusal. */
  const press = async (who: Name | null, path: string, body?: unknown): Promise<unknown> => {
    const response = await send(who, "POST", `/teams/${path}`, body);
    const answer: unknown = await response.json();
    if (response.status === 200) return answer;
    if (response.status === 409 || response.status === 503) expect(teamRefusedSchema.parse(answer)).toEqual(answer);
    const { error, ...more } = answer as { error: string };
    return Object.keys(more).length === 0 ? `${response.status} ${error}` : [`${response.status} ${error}`, more];
  };

  const wish = (name = "Night Owls", tag = "OWL") => ({ pressId: newPress(), name, tag, crest: CREST });
  const found = async (leader: Name, name?: string, tag?: string): Promise<string> => {
    await pay(leader, TEAM_PRICE);
    return foundedTeamSchema.parse(await press(leader, "create", wish(name, tag))).teamId;
  };
  const letIn = async (leader: Name, teamId: string, player: Name): Promise<void> => {
    expect(await press(player, "apply", { teamId })).toEqual({ isNew: true });
    expect(await press(leader, "applications/answer", { teamId, player: await keyOf(player), accept: true })).toEqual({ isNew: true });
  };
  const bank = (teamId: string, coins: number) => sql(`UPDATE teams SET bank = @1 WHERE id = @2`, coins, teamId);
  const ask = async (who: Name, teamId: string, amount: number, reason = "The cup"): Promise<string> =>
    requestedCoinsSchema.parse(await press(who, "request", { teamId, pressId: newPress(), amount, reason })).requestId;

  /** Ann leads a team with 1,000 coins in its bank, and Ben is in it. */
  const annsTeam = async (): Promise<string> => {
    const teamId = await found("ann");
    await letIn("ann", teamId, "ben");
    await bank(teamId, 1_000);
    return teamId;
  };

  return {
    turned, sql, join, keyOf, pay, purseOf, trust, play, send, admin, press, wish, found, letIn, bank, ask, annsTeam,
    come,
    /** The crest the others see on them, as the tables ask for it. */
    crestOf: async (name: Name) => (await loadouts.resolvePublicLoadout(idOf(name))).crest,
    /** What the crystal of their team has opened for them, as the store lists it. */
    bonusesOf: async (name: Name): Promise<readonly string[]> => (await store.listOwned(idOf(name))).filter((id) => crystalBonus(id) !== undefined),
    /** With which team each of them has what a crystal opens at `level`, Crystal Eye if it is not said; who has it with none is missing. */
    eyeTeamsOf: async (names: readonly Name[], level = 30): Promise<Readonly<Record<Name, string>>> => {
      const teamOf = await facts.teamsWith(names.map(idOf), level);
      return Object.fromEntries(names.flatMap((name) => (teamOf.has(idOf(name)) ? [[name, teamOf.get(idOf(name))!]] : [])));
    },
    /** They put on all of `choice`, and nothing else: what they wear then, or why not. */
    wear: async (name: Name, choice: LoadoutChoice) => {
      const saved = await loadouts.save(idOf(name), choice);
      return saved.ok ? saved.view.loadout : saved.error;
    },
    /** What the others at a table see on them, but for the crest. */
    lookOf: async (name: Name): Promise<PublicLoadout> => {
      const { crest: _crest, ...look } = await loadouts.resolvePublicLoadout(idOf(name));
      return look;
    },
    /** What waits for them in the lobby. */
    boxesOf: async (name: Name): Promise<readonly Parcel[]> => (await parcels.waiting(idOf(name))).parcels,
    openBox: (name: Name, ref: string) => parcels.open(idOf(name), ref),
    buy: (name: Name, item: string) => store.purchase(idOf(name), item, clock.now()),
    /** The admin bans the account, as the server hears it. */
    ban: async (name: Name, until?: number): Promise<void> => {
      const end = until === undefined ? { kind: "permanent" as const } : { kind: "temporary" as const, expiresAt: until };
      await storage.createBan({ id: newPress(), userId: idOf(name), reason: "x", durationLabel: "x", createdAt: clock.now(), createdBy: "admin", ...end });
      teams.banned(idOf(name));
    },
    /** Whose tables were told to look again, since it was last asked. */
    redrawn: (): readonly string[] => redrawn.splice(0).map((userId) => userId.replace("account-", "")).sort(),
    /** The switch `teams` is turned, as the server hears it. */
    turnTeams: (isOn: boolean): Promise<void> => {
      turned.isOn = isOn;
      return worn.switched();
    },
    /** A server that starts now, on the same database. */
    startAnew: async (onChange: (userId: string) => void): Promise<WornCrests> => {
      const other = new WornCrests({ db: counted, isOn: () => true, onChange, clock: clock.now });
      await other.start();
      return other;
    },
    /** All that was done so far is told, to the last page. */
    settled: (): Promise<void> => teams.settled(),
    go: (page: TeamPage): void => hub.disconnected(page),
    round: (): Promise<void> => round(),
    /** What has been written into the log since it was last asked. */
    log: (): readonly string[] => logged.splice(0),
    /** Somebody says it in the lobby. */
    sayToAll: (text: string): void => said.add(text),
    now: (): number => clock.now(),
    pass: (ms: number): void => clock.advance(ms),
    /** As the admin's panel does it. */
    deleteAccount: (name: Name) => storage.hardDeleteUser(idOf(name), teams.farewellTo(idOf(name))),
    /** The admin's audit log, the newest entry first. */
    audit: () => storage.listAdminAudit(100, 0),
    /** As the loop does it on the day. */
    closeDisbanded: (teamId: string) => new TeamStore(storage, { onlineSince: () => undefined, absentSince: () => -Infinity }).closeDisbanded(teamId, clock.now())
  };
}

let pages = 0;

/** A page of an account on the social line. */
export class TeamPage implements SocialLink {
  readonly id = `page-${(pages += 1)}`;
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly name: string;
  private messages: social.ServerMessage[] = [];
  /** It has its first message. */
  isThere = false;

  constructor(account: Pick<StoredUser, "id" | "publicKey" | "username">, private readonly sent: SentText[]) {
    [this.userId, this.publicKey, this.name] = [account.id, account.publicKey, account.username];
  }

  send(message: social.ServerMessage): void {
    this.isThere = true;
    this.messages.push(message);
    this.sent.push({ what: `${message.type} to ${this.name}`, text: JSON.stringify(message) });
  }

  /** What it heard since it was last asked, but for who came and went. */
  heard(): readonly social.ServerMessage[] {
    const heard = this.messages.filter(({ type }) => type !== "SOCIAL_PRESENCE");
    this.messages = this.messages.filter(({ type }) => type === "SOCIAL_PRESENCE");
    return heard;
  }

  /** Who came and who went, since it was last asked. */
  presence(): readonly social.PersonState[] {
    const changes = this.messages.flatMap((message) => (message.type === "SOCIAL_PRESENCE" ? message.changes : []));
    this.messages = this.messages.filter(({ type }) => type !== "SOCIAL_PRESENCE");
    return changes;
  }
}

/** `script`, with the text of each question it asks written down. A database that fails can quote what it was asked to write. */
function* countedScript<T>(script: Script<T>, { asked, broken }: { readonly asked: string[]; readonly broken: RegExp | undefined }): Script<T> {
  let step = script.next();
  while (!step.done) {
    if ("sql" in step.value) {
      asked.push(`${step.value.sql} ${step.value.lock ?? ""}`);
      if (broken?.test(step.value.sql)) throw Object.assign(new Error("Failing row contains (account-ben, Hello)."), { code: "08006" });
    }
    step = script.next(yield step.value);
  }
  return step.value;
}
