import { GAME_LANGUAGES, TEAM_CONFIG } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it } from "vitest";

import { DAY, describeTeamsOverHttp, newPress, NOWHERE, TRANSLATED_A_DAY, type Name } from "./teamWorld.js";

/** The sign that translates, beside a line of a team's chat: a line is asked for by its number, and only who can read it gets it. */

describeTeamsOverHttp("a line of the team's chat in another language", (world) => {
  const { turned, press, send, ask, annsTeam, found, letIn, keyOf, sayToAll, deleteAccount, log, pass } = world;
  const UNKNOWN = "404 unknown_message";
  const translate = (who: Name | null, teamId: string, seq: unknown, targetLanguage: unknown = "lv") => press(who, "chat/translate", { teamId, seq, targetLanguage });
  const inLatvian = (text: string) => ({ translatedText: `${text} (lv)`, targetLanguage: "lv", detectedSourceLanguage: "en" });
  /** Says it, and gives the number of the line. */
  const say = async (who: Name, teamId: string, text: string): Promise<number> => {
    // Nobody is held up here for writing too fast.
    pass(2_000);
    return ((await press(who, "chat", { teamId, pressId: newPress(), text })) as { line: { seq: number } }).line.seq;
  };
  /** What anybody gets who asks for a text, as the page of the lobby does. */
  const askInPublic = async (text: string): Promise<unknown> => {
    const response = await send(null, "POST", "/chat/translate", { text, targetLanguage: "lv" });
    return [response.status, await response.json()];
  };
  /** What the outside service was asked since the last time. */
  const asked = (): readonly string[] => turned.translated.splice(0);

  let teamId: string;
  beforeEach(async () => {
    teamId = await annsTeam();
  });
  afterEach(() => expect(log()).toEqual([]));

  it("is for its readers alone: another team's line is like one that never was, and its words can not be asked for in public", async () => {
    const seq = await say("ann", teamId, "The bank opens at nine");
    await found("cid", "Foxes", "FOX");
    expect(await translate("cid", teamId, seq)).toBe(UNKNOWN);
    expect([await translate("cid", teamId, 99), await translate("cid", NOWHERE, seq), await translate("ben", teamId, 99)]).toEqual([UNKNOWN, UNKNOWN, UNKNOWN]);
    expect(asked()).toEqual([]);

    expect(await translate("ben", teamId, seq)).toEqual(inLatvian("The bank opens at nine"));
    // Also now that it is remembered.
    expect(await translate("cid", teamId, seq)).toBe(UNKNOWN);
    expect(await askInPublic("The bank opens at nine")).toEqual([404, { error: "unknown_message" }]);
  });

  it("is made once for all who read it in one language, from the words as the team reads them", async () => {
    const seq = await say("ann", teamId, "A bad hand");
    await letIn("ann", teamId, "cid");
    expect([await translate("ben", teamId, seq), await translate("cid", teamId, seq)]).toEqual([inLatvian("A **** hand"), inLatvian("A **** hand")]);
    expect(asked()).toEqual(["lv: A **** hand"]);
    expect(await translate("cid", teamId, seq, "de")).toEqual({ translatedText: "A **** hand (de)", targetLanguage: "de", detectedSourceLanguage: "en" });
    expect(asked()).toEqual(["de: A **** hand"]);
  });

  it("can be what somebody asks coins for, until their account is gone", async () => {
    await ask("ben", teamId, 40, "New tiles for the cup");
    // After the lines of the founding and of Ben, who joined.
    expect(await translate("ann", teamId, 3)).toEqual(inLatvian("New tiles for the cup"));
    await deleteAccount("ben");
    expect(await translate("ann", teamId, 3)).toBe(UNKNOWN);
  });

  it("is not there if nobody chose its words, if it is too old, and for who is out of the team", async () => {
    const seq = await say("ann", teamId, "Hello");
    expect([await translate("ben", teamId, 1), await translate("ben", teamId, 2)]).toEqual([UNKNOWN, UNKNOWN]);
    expect(await translate("ben", teamId, seq)).toEqual(inLatvian("Hello"));
    await press("ann", "remove", { teamId, player: await keyOf("ben") });
    expect(await translate("ben", teamId, seq)).toBe(UNKNOWN);
    pass(TEAM_CONFIG.chatDays * DAY);
    expect(await translate("ann", teamId, seq)).toBe(UNKNOWN);
  });

  it("leaves no trace where others could find it: the same words are translated anew in public, and in another team", async () => {
    const words = "We meet on Friday";
    const anns = await say("ann", teamId, words);
    expect(await translate("ben", teamId, anns)).toEqual(inLatvian(words));
    expect(asked()).toHaveLength(1);

    sayToAll(words);
    expect(await askInPublic(words)).toEqual([200, inLatvian(words)]);
    expect(asked()).toHaveLength(1);
    // There the second is answered from memory, as ever.
    expect(await askInPublic(words)).toEqual([200, inLatvian(words)]);
    expect(asked()).toHaveLength(0);

    const foxes = await found("cid", "Foxes", "FOX");
    await say("cid", foxes, "Is anybody here?");
    // Even the number of the line is the same.
    expect(await say("cid", foxes, words)).toBe(anns);
    expect(await translate("cid", foxes, anns)).toEqual(inLatvian(words));
    expect(asked()).toHaveLength(1);
  });

  it("is asked for as often as anybody likes, until the characters of the whole game are used up", async () => {
    const seq = await say("ann", teamId, "Hello");
    const answers = new Set<string>();
    for (let n = 0; n < 1_201; n += 1) answers.add(JSON.stringify(await translate("ben", teamId, seq)));
    expect([[...answers], asked()]).toEqual([[JSON.stringify(inLatvian("Hello"))], ["lv: Hello"]]);

    const long = await say("ann", teamId, "a".repeat(200));
    const room = Math.floor((TRANSLATED_A_DAY - "Hello".length) / 200);
    const languages = GAME_LANGUAGES.slice(0, room + 1);
    const all = await languages.reduce<Promise<unknown[]>>(async (before, language) => [...(await before), await translate("ben", teamId, long, language)], Promise.resolve([]));
    expect([all.length, all.filter((answer) => answer === "429 quota_exceeded").length, all.at(-1)]).toEqual([room + 1, 1, "429 quota_exceeded"]);
    // What is remembered costs nothing, and the next day begins anew.
    expect(await translate("ben", teamId, long, languages[0])).toMatchObject({ targetLanguage: languages[0] });
    pass(DAY);
    expect(await translate("ben", teamId, long, languages.at(-1))).toMatchObject({ targetLanguage: languages.at(-1) });
  });

  it("is refused in words of the page's own: switched off, a language the game does not have, and a service that fails", async () => {
    const seq = await say("ann", teamId, "Hello");
    turned.isTranslating = false;
    expect([await translate("ben", teamId, seq), await translate("cid", teamId, seq)]).toEqual(["503 switched_off", "503 switched_off"]);
    turned.isTranslating = true;
    for (const language of ["", "xx", "LV", "lv-LV", "../lv"]) expect(await translate("ben", teamId, seq, language)).toBe("400 language_not_served");
    expect(asked()).toEqual([]);

    turned.translator = async (text) => {
      throw Object.assign(new Error(`could not translate "${text}"`), { code: 14 });
    };
    expect(await translate("ben", teamId, seq)).toBe("502 translation_failed");
    expect(log()).toEqual(["[private-translate] the service failed: Error 14"]);
    turned.translator = async () => "";
    expect(await translate("ben", teamId, seq)).toBe("502 translation_failed");
    expect(log()).toEqual(["[private-translate] an empty answer"]);
    // It can be pressed again.
    turned.translator = async (text) => `${text} (lv)`;
    expect(await translate("ben", teamId, seq)).toEqual(inLatvian("Hello"));
  });

  it("is asked for by an account, by its number and by nothing else", async () => {
    const seq = await say("ann", teamId, "Hello");
    expect([await translate(null, teamId, seq), await translate("nobody", teamId, seq)]).toEqual(["401 unauthorized", "401 unauthorized"]);
    for (const wrong of [0, -1, 1.5, 2_147_483_648, "3", null, undefined]) expect(await translate("ben", teamId, wrong)).toBe("400 invalid_input");
    for (const wrong of [null, 1, ["lv"]]) expect(await translate("ben", teamId, seq, wrong)).toBe("400 invalid_input");
    const right = { teamId, seq, targetLanguage: "lv" };
    for (const body of [undefined, "{", { seq, targetLanguage: "lv" }, { teamId, seq }, { ...right, text: "Hello" }]) expect(await press("ben", "chat/translate", body)).toBe("400 invalid_input");
    expect(asked()).toEqual([]);
  });

  it("holds nobody else up while the outside service is slow, however many wait for it", async () => {
    const seq = await say("ann", teamId, "Hello");
    let answer = (): void => undefined;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    turned.translator = async (text, language) => {
      await slow;
      return `${text} (${language})`;
    };
    const waiting = Promise.all(GAME_LANGUAGES.flatMap((language) => [translate("ann", teamId, seq, language), translate("ben", teamId, seq, language)]));
    await expect.poll(() => turned.translated.length).toBe(GAME_LANGUAGES.length);

    expect(await say("ben", teamId, "Nobody waits for me")).toBe(seq + 1);
    expect((await send("ann", "GET", "/teams/chat")).status).toBe(200);
    answer();
    expect((await waiting).filter((one) => typeof one === "string")).toEqual([]);
    expect(asked()).toHaveLength(GAME_LANGUAGES.length);
  });

  it("names no word and nobody when the database fails", async () => {
    const seq = await say("ann", teamId, "Hello");
    const printed: unknown[] = [];
    const { error } = console;
    console.error = (...line: unknown[]) => void printed.push(...line);
    turned.broken = /AS words/u;
    expect(await translate("ben", teamId, seq)).toBe("500 internal_error");
    console.error = error;
    expect(printed).toEqual(["[teams] route failed: Error 08006"]);
  });
});
