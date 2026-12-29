import { GAME_LANGUAGES, TEAM_CONFIG, TEAM_PRICE, type GameLanguage } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConsoleEmailSender, ResendEmailSender, type Mail } from "../../src/auth/EmailSender.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { Founded } from "../../src/storage/TeamStore.js";
import { leaderMail } from "../../src/teams/leaderMail.js";
import { LEADER_MAIL } from "../../src/teams/leaderMailTexts.js";
import { mountTeams, type MountTeamsOptions, type TeamsModule } from "../../src/teams/mountTeams.js";
import { querySqlite } from "../storage/querySqlite.js";

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const NINE = Date.UTC(2027, 0, 1, 9);
const GAME_URL = "https://game.example";

/** To which leader, and when, is proved on both databases in `storageContract.ts`. */
describe("the mail to a leader who is away", () => {
  let storage: SqliteStorage;
  let module: TeamsModule | undefined;
  let now: number;
  let log: string[];
  let isOn: boolean;
  /** What the mail service has taken, as "address: subject". */
  let sent: string[];
  /** What it does with a mail; the test turns it. */
  let service: (to: string, mail: Mail) => Promise<void>;
  let round: () => Promise<void>;

  /** Ann leads the Owls, and Bob is in them: he was here a day later than she. */
  let owls: string;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    [now, log, isOn, sent] = [NINE, [], true, []];
    service = async (to, { subject }) => void sent.push(`${to}: ${subject}`);
    for (const id of ["ann", "bob", "cat", "dan", "eve"]) await join(id);
    await start();
    owls = await team("ann", "Owls", "bob");
  });
  afterEach(async () => {
    await module?.stop();
    module = undefined;
    storage.close();
  });

  const rows = (sql: string) => querySqlite(storage, sql);
  const seen = (id: string, at: number) => rows(`UPDATE users SET last_seen_at = ${at} WHERE id = '${id}'`);
  const join = async (id: string) => {
    const address = `${id}@post.example`;
    await storage.createUser({ id, username: `name-of-${id}`, usernameNorm: id, email: address, emailNorm: address, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await storage.applyLedger({ id, userId: id, delta: TEAM_PRICE, reason: "admin_adjust", ref: id, now: 1 });
    seen(id, now);
  };
  /** The leader was last here now, and the member a day later. */
  const team = async (leader: string, name: string, member: string): Promise<string> => {
    const { teamId } = (await module!.service.found(leader, { pressId: "press", name, tag: name.slice(0, 3), crest: "1-1-1-1-2-1-v1" })) as Founded;
    rows(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('${member}', '${teamId}', ${now})`);
    seen(leader, now);
    seen(member, now + DAY);
    return teamId;
  };
  /** A server starts and does its first round. Somebody was here just before: so two minutes later it is known who is away. */
  const start = async (change: Partial<MountTeamsOptions> = {}): Promise<void> => {
    await module?.stop();
    seen("eve", now);
    module = await mountTeams({
      db: storage, pictures: storage, accounts: storage, words: { list: () => [], filter: (text) => text }, onBalance: () => undefined, onFounded: () => undefined, arePayoutsOn: () => true,
      hub: { onlineSince: () => undefined, isOnline: () => false, toUser: () => undefined, circleChanged: () => undefined }, clock: () => now, log: (line) => log.push(line),
      draw: async () => ({ 96: Uint8Array.of(1), 256: Uint8Array.of(2), 1024: Uint8Array.of(3) }),
      startLoop: (wake) => {
        round = wake;
        return { kick: () => undefined, stop: async () => undefined };
      },
      leaderMail: { sender: { sendLeaderMail: (to, mail) => service(to, mail) }, isOn: () => isOn, gameUrl: GAME_URL },
      ...change
    });
    await round();
  };
  const roundAt = async (at: number): Promise<void> => {
    now = at;
    await round();
  };
  const toAnn = "ann@post.example: Your team Owls needs its leader";

  it("goes on the seventh day, once, however often it is looked; and again when they come back and stay away anew", async () => {
    await roundAt(NINE + 7 * DAY - 1);
    expect(sent).toEqual([]);
    await roundAt(NINE + 7 * DAY);
    expect(sent).toEqual([toAnn]);
    for (const later of [MINUTE, HOUR, 11 * HOUR, DAY]) await roundAt(NINE + 7 * DAY + later);
    expect(sent).toEqual([toAnn]);

    seen("ann", now);
    seen("bob", now + HOUR);
    await roundAt(now + 7 * DAY);
    expect([sent, log]).toEqual([[toAnn, toAnn], []]);
  });

  it("is sent by one server only, and not again after a restart", async () => {
    now = NINE + 7 * DAY;
    await start();
    // Just after a start it can not be told who is away.
    expect(sent).toEqual([]);
    await roundAt(now + 2 * MINUTE);
    expect(sent).toEqual([toAnn]);
    await start();
    await roundAt(now + 2 * MINUTE);
    expect(sent).toEqual([toAnn]);
  });

  it("is written down before it is sent: a server that dies on the way sends none, and neither does the next", async () => {
    let writtenDown: unknown;
    service = async () => {
      writtenDown = rows("SELECT leader_mail_for FROM teams");
      throw new Error("the server is gone");
    };
    await roundAt(NINE + 7 * DAY);
    expect(writtenDown).toEqual([{ leader_mail_for: NINE }]);
    service = async (to) => void sent.push(to);
    await start();
    await roundAt(now + 2 * MINUTE);
    expect(sent).toEqual([]);
  });

  it("while the switch is off, or there is no mail service, nothing is sent or written down; turned on in time it goes, and too late it does not, for it would name the wrong day", async () => {
    isOn = false;
    await roundAt(NINE + 7 * DAY);
    await start({ leaderMail: undefined });
    await roundAt(now + 2 * MINUTE);
    expect([sent, rows("SELECT leader_mail_for FROM teams")]).toEqual([[], [{ leader_mail_for: null }]]);
    isOn = true;
    await start();
    await roundAt(NINE + 7 * DAY + 12 * HOUR);
    expect(sent).toEqual([]);
    await roundAt(now - 1);
    expect([sent, log]).toEqual([[toAnn], []]);
  });

  it("a service that takes none costs one leader the mail in each round: the others wait for the next, and the log names nobody", async () => {
    await team("cat", "Foxes", "dan");
    const tried: string[] = [];
    service = async (to) => {
      tried.push(to);
      throw Object.assign(new Error(`no such address: ${to}`), { code: "422" });
    };
    await roundAt(NINE + 7 * DAY);
    expect(tried).toHaveLength(1);
    service = async (to) => void tried.push(to);
    await roundAt(now + MINUTE);
    await roundAt(now + MINUTE);
    expect([...tried].sort()).toEqual(["ann@post.example", "cat@post.example"]);
    expect(log).toEqual(["[teams] a mail to a leader was not taken (Error 422). It is not sent again"]);
  });

  it("a switch that is turned off between two leaders holds the second", async () => {
    await team("cat", "Foxes", "dan");
    service = async (to) => {
      sent.push(to);
      isOn = false;
    };
    await roundAt(NINE + 7 * DAY);
    expect(sent).toHaveLength(1);
    isOn = true;
    await roundAt(now + MINUTE);
    expect([...sent].sort()).toEqual(["ann@post.example", "cat@post.example"]);
  });

  it("a service that is slow holds up nothing of the teams but the mails: the server stops after the one on its way", async () => {
    await team("cat", "Foxes", "dan");
    let answer = (): void => undefined;
    service = (to) => {
      sent.push(to);
      return new Promise((resolve) => void (answer = resolve));
    };
    now = NINE + 7 * DAY;
    const running = round();
    await expect.poll(() => sent.length).toBe(1);
    // All else that was due in this round is done.
    expect(rows("SELECT DISTINCT closed_through FROM teams")).toEqual([{ closed_through: "20270107" }]);
    const stopped = module!.stop();
    answer();
    await Promise.all([running, stopped]);
    expect(sent).toHaveLength(1);
  });

  it("is in the language of the account, with the name the team has now", async () => {
    await storage.setUserLanguage("ann", "lv", 1);
    rows(`UPDATE teams SET name = 'Night Owls' WHERE id = '${owls}'`);
    const mails: Mail[] = [];
    service = async (_to, mail) => void mails.push(mail);
    await roundAt(NINE + 7 * DAY);
    expect(mails).toEqual([leaderMail({ team: "Night Owls", language: "lv" }, GAME_URL)]);
    expect(mails[0]!.subject).not.toBe(leaderMail({ team: "Night Owls", language: "en" }, GAME_URL).subject);
  });
});

describe("the words of the mail", () => {
  it("say in English what the game does: three days are left, the reader stays, and the link opens Teams", () => {
    expect(leaderMail({ team: "Night Owls", language: "en" }, GAME_URL)).toEqual({
      subject: "Your team Night Owls needs its leader",
      text: [
        "Hello,",
        "You are the leader of the team Night Owls in Domino Poker, and you have not opened the game for a while.",
        "If you do not come back within 3 days, another member becomes the leader. You stay in the team as a member.",
        "https://game.example/#teams",
        "You get this message once each time you are away for so long."
      ].join("\n\n")
    });
    expect(TEAM_CONFIG.awayDays - TEAM_CONFIG.warnDays).toBe(3);
  });

  it.each(GAME_LANGUAGES)("are whole in %s: the team, the days and the link once each, in the same parts as in English", (language: GameLanguage) => {
    const { subject, text } = leaderMail({ team: "Night Owls", language }, GAME_URL);
    const parts = text.split("\n\n");
    expect([subject.split("Night Owls").length, text.split("Night Owls").length]).toEqual([2, 2]);
    expect(subject).not.toContain("\n");
    expect([parts.length, parts[3], parts[2]!.match(/\d+/gu)]).toEqual([5, "https://game.example/#teams", ["3"]]);
    expect(subject + text).not.toMatch(/[{}]/u);
    expect(text).toContain("Domino Poker");
    if (language !== "en") expect(LEADER_MAIL[language].body).not.toBe(LEADER_MAIL.en.body);
  });

  it("a name of a team is put in as it is, whatever it looks like", () => {
    expect(leaderMail({ team: "$& {days}", language: "en" }, GAME_URL).subject).toBe("Your team $& {days} needs its leader");
  });
});

describe("how the mail goes out", () => {
  const mail: Mail = { subject: "Your team", text: "Hello" };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("goes to the mail service as the other mails do, and one that is refused is a failure that names its kind", async () => {
    const post = vi.fn<typeof fetch>().mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", post);
    const sender = new ResendEmailSender("key-1", "no-reply@example.com");
    await sender.sendLeaderMail("a@x.lv", mail);
    const [url, request] = post.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(request!.body as string)).toEqual({ from: "no-reply@example.com", to: "a@x.lv", ...mail });

    post.mockImplementation(async () => new Response("to a@x.lv", { status: 429 }));
    await expect(sender.sendLeaderMail("a@x.lv", mail)).rejects.toMatchObject({ code: "429" });
  });

  it("does not wait for a service that never answers", async () => {
    const limits: number[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      limits.push(ms);
      return AbortSignal.abort(new DOMException("too late", "TimeoutError"));
    });
    vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => new Promise((_, reject) => (signal!.aborted ? reject(signal!.reason as Error) : undefined)));
    await expect(new ResendEmailSender("key-1", "no-reply@example.com").sendLeaderMail("a@x.lv", mail)).rejects.toMatchObject({ name: "TimeoutError" });
    // Shorter than the server has to stop in.
    expect(limits).toEqual([8_000]);
  });

  it("without a service, on a developer's computer, it is printed without the address", async () => {
    const print = vi.spyOn(console, "log").mockReturnValue(undefined);
    await new ConsoleEmailSender().sendLeaderMail("a@x.lv", mail);
    expect(print.mock.calls.join()).toContain("Your team");
    expect(print.mock.calls.join()).not.toContain("a@x.lv");
  });
});
