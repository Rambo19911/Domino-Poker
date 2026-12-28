import { TEAM_CONFIG } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { ChatModerationService } from "../../src/admin/ChatModerationService.js";
import { RESERVED_USERNAMES } from "../../src/auth/authFields.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { teamName, teamTag } from "../../src/teams/teamName.js";

/** Each language of the game: a name in it, and the letters of its alphabet beyond a to z (all of them where it is Cyrillic). */
const LANGUAGES: Readonly<Record<string, readonly [name: string, letters: string]>> = {
  en: ["Night Owls", ""],
  be: ["Ваўкі Поўначы", "абвгдеёжзійклмнопрстуўфхцчшыьэюя"],
  cs: ["Žluťoučký Kůň", "áčďéěíňóřšťúůýž"],
  da: ["Æblegrød på Bål", "æøåé"],
  de: ["Süße Grüße", "äöüß"],
  es: ["Los Ñandúes", "áéíñóúü"],
  et: ["Õnnelikud Öökullid", "äõöüšž"],
  fi: ["Yön Pöllöt", "åäöšž"],
  fr: ["Cœurs Français", "àâæçéèêëîïôœùûüÿ"],
  hu: ["Őrült Fűzfák", "áéíóöőúüű"],
  it: ["Città Più Felici", "àèéìíîòóùú"],
  lt: ["Šaunūs Žąsinėliai", "ąčęėįšųūž"],
  lv: ["Ķīpsalas Pūces", "āčēģīķļņšūž"],
  nl: ["Blije Zeeën", "áéëèêïíóöüú"],
  no: ["Blåbær og Rømme", "æøåéèêóòâô"],
  pl: ["Żółte Gęsi", "ąćęłńóśźż"],
  pt: ["Corações de Leão", "áâãàçéêíóôõúü"],
  ro: ["Frații Știu Mâine", "ăâîșțşţ"],
  sk: ["Ľstivé Vĺčatá", "áäčďéíĺľňóôŕšťúýž"],
  sv: ["Gröna Älgar", "åäöéà"],
  uk: ["Ґава Їсть Щось", "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя"]
};

const { nameLength, tagLength } = TEAM_CONFIG;
const refusal = (error: string) => ({ ok: false, error });
const keyOf = (raw: string): string => {
  const answer = teamName(raw, []);
  if (!answer.ok) throw new Error(`"${raw}": ${answer.error}`);
  return answer.key;
};

describe("a team's name", () => {
  it.each(Object.entries(LANGUAGES))("may be written in the language %s, in small letters and in capitals", (_, [name, letters]) => {
    expect(teamName(name, [])).toMatchObject({ ok: true, text: name });
    for (const letter of letters) {
      expect(teamName(letter.repeat(3), []), letter).toMatchObject({ ok: true, text: letter.repeat(3) });
      expect(teamName(letter.toUpperCase().repeat(3), []), letter).toMatchObject({ ok: true });
    }
  });

  it("is kept as it was written, its spaces made single", () => {
    expect(teamName("  Night \t\u00a0 Owls 7 ", [])).toEqual({ ok: true, text: "Night Owls 7", key: "nightowis7" });
    expect(teamName("Pūces".normalize("NFD"), [])).toMatchObject({ text: "Pūces".normalize("NFC") });
  });

  it("has a length", () => {
    expect(teamName("a".repeat(nameLength.min - 1), [])).toEqual(refusal("too_short"));
    expect(teamName(` ${"a".repeat(nameLength.min - 1)} `, [])).toEqual(refusal("too_short"));
    expect(teamName("a".repeat(nameLength.min), [])).toMatchObject({ ok: true });
    expect(teamName("a".repeat(nameLength.max), [])).toMatchObject({ ok: true });
    expect(teamName("a".repeat(nameLength.max + 1), [])).toEqual(refusal("too_long"));
    // One sign for who writes it, two for the computer.
    expect(teamName("🦉🦉", [])).toEqual(refusal("too_short"));
  });

  it.each(["Night_Owls", "Night–Owls", "Owls!", "Owls 🦉", "Night\u200bOwls", "Совы ъ", "Οwls", "Ｏwls", "İstanbul", "Owls ٣"])(
    "has only letters of the 21 languages, digits, spaces, ' and -: not %s",
    (raw) => expect(teamName(raw, [])).toEqual(refusal("sign"))
  );

  it.each(["Сім'я", "L'Aquila", "Night-Owls", "Rock'n'Roll", "Owls-24", "7-Owls"])("may have ' and - inside: %s", (raw) =>
    expect(teamName(raw, [])).toMatchObject({ ok: true, text: raw })
  );

  it.each(["-Owls", "Owls-", "'Owls", "Owls'", "a--b", "a'-b", "Night -Owls", "Night- Owls"])("has ' and - only between two letters or digits: not %s", (raw) =>
    expect(teamName(raw, [])).toEqual(refusal("sign"))
  );

  it("has every apostrophe written as one", () => {
    expect(teamName("Сім\u2019я", [])).toMatchObject({ ok: true, text: "Сім'я" });
    expect(teamName("L\u02bcAquila", [])).toMatchObject({ ok: true, text: "L'Aquila" });
  });

  it("is of one alphabet", () => {
    expect(teamName("Nіght Owls", [])).toEqual(refusal("two_alphabets"));
    expect(teamName("Owls Совы", [])).toEqual(refusal("two_alphabets"));
    expect(teamName("Совы 24", [])).toMatchObject({ ok: true });
  });

  it("has two letters or more", () => {
    expect(teamName("2026", [])).toEqual(refusal("not_allowed"));
    expect(teamName("U21", [])).toEqual(refusal("not_allowed"));
    expect(teamName("R2D2", [])).toMatchObject({ ok: true });
  });

  it.each([
    ["Night Owls", "nightowls"],
    ["Night-Owls", "Night Owls"],
    ["L'Aquila", "Laquila"],
    ["OwIs", "Owls"],
    ["Ow1s", "Owls"],
    ["0wls", "Owls"],
    ["Pūces", "Puces"],
    ["Łódź", "lodz"],
    ["Rød Grød", "Rod Grod"],
    ["Straße", "STRASSE"],
    ["Æbler", "Aebler"],
    ["Cœurs", "Coeurs"],
    ["Ґава", "Гава"],
    ["Їжаки", "Іжаки"],
    ["СОВА", "COBA"],
    ["АВЕІКМНОРСТУХ", "ABEIKMHOPCTYX"]
  ])("%s and %s are the same name", (one, other) => expect(keyOf(one)).toBe(keyOf(other)));

  it.each([
    ["Night Owls", "Night Owl"],
    ["Owls 1", "Owls 2"],
    ["Совы", "Савы"]
  ])("%s and %s are two names", (one, other) => expect(keyOf(one)).not.toBe(keyOf(other)));

  it("is not one of the house's", () => {
    for (const raw of ["Admin", "Domino Poker", "DÓMINO poker", "Ad min", "Moderator", "Domino-Poker", "Adm1n", "0fficial"]) {
      expect(teamName(raw, []), raw).toEqual(refusal("not_allowed"));
    }
    expect(teamName("Solar System", [])).toMatchObject({ ok: true });
  });
});

describe("a blocked word in a team's name", () => {
  it.each(["bad", "Bad Owls", "Owls BAD", "b a d", "The B ad Owls", "bäd", "b ä d", "bad1", "7bad7 owls", "b-a-d", "b'ad", "Bad-Owls"])("refuses %s", (raw) =>
    expect(teamName(raw, ["other", "bad"])).toEqual(refusal("not_allowed"))
  );

  it.each(["Badlands", "Sinbad", "Forbade It", "Bald Owls", "Ba Dlands"])("lets a longer word pass that only holds it: %s", (raw) =>
    expect(teamName(raw, ["bad"])).toMatchObject({ ok: true })
  );

  it("is not seen in a word that only has one key with it", () => {
    expect(keyOf("Loi")).toBe(keyOf("Lol"));
    expect(teamName("Loi", ["lol"])).toMatchObject({ ok: true });
    expect(teamName("L0l", ["lol"])).toMatchObject({ ok: true });
    expect(teamName("Clan", ["cian"])).toMatchObject({ ok: true });
  });

  it("is found in letters of the other alphabet that look the same", () => {
    expect(teamName("ВАТ", ["bat"])).toEqual(refusal("not_allowed"));
  });

  it("is found in Cyrillic, with a mark put on as well", () => {
    expect(teamName("Кава", ["кава"])).toEqual(refusal("not_allowed"));
    expect(teamName("Ўсё", ["усе"])).toEqual(refusal("not_allowed"));
  });

  it("with marks of its own does not refuse the word without them, which is another one elsewhere", () => {
    expect(teamName("Kåt", ["kåt"])).toEqual(refusal("not_allowed"));
    expect(teamName("Zwarte Kat", ["kåt"])).toMatchObject({ ok: true });
  });

  it("may be several words or hold a digit", () => {
    expect(teamName("Very Bad Word", ["bad word"])).toEqual(refusal("not_allowed"));
    expect(teamName("Bad Owls", ["bad word"])).toMatchObject({ ok: true });
    expect(teamName("The B4 D Owls", ["b4d"])).toEqual(refusal("not_allowed"));
    expect(teamName("A B-Word", ["b-word"])).toEqual(refusal("not_allowed"));
    expect(teamName("L'Idiot", ["l\u2019idiot"])).toEqual(refusal("not_allowed"));
  });

  it("refuses whatever the chat would mask", async () => {
    const storage = new SqliteStorage({ filename: ":memory:" });
    const chat = new ChatModerationService(storage, new AdminAuditService(storage, () => 0), () => 0);
    await chat.add("Kūka", {});
    await chat.add("bad word", {});
    for (const raw of ["KŪKA", "Lielā kūka", "A Bad Word"]) {
      expect(chat.filter(raw), raw).toContain("****");
      expect(teamName(raw, chat.list()), raw).toEqual(refusal("not_allowed"));
    }
    await storage.close();
  });
});

describe("a team's tag", () => {
  it("is of letters, kept in capitals", () => {
    expect(teamTag(" dom ", [])).toEqual({ ok: true, text: "DOM", key: "dom" });
    expect(teamTag("pūc", [])).toEqual({ ok: true, text: "PŪC", key: "puc" });
    expect(teamTag("сови", [])).toMatchObject({ ok: true, text: "СОВИ" });
    expect(teamTag("pūc".normalize("NFD"), [])).toMatchObject({ ok: true, text: "PŪC".normalize("NFC") });
  });

  it("has a length, that of its capitals", () => {
    expect(teamTag("A".repeat(tagLength.min - 1), [])).toEqual(refusal("too_short"));
    expect(teamTag("A".repeat(tagLength.min), [])).toMatchObject({ ok: true });
    expect(teamTag("A".repeat(tagLength.max), [])).toMatchObject({ ok: true });
    expect(teamTag("A".repeat(tagLength.max + 1), [])).toEqual(refusal("too_long"));
    expect(teamTag("grüß", [])).toEqual(refusal("too_long"));
  });

  it.each(["D0M", "D M", "D-M", "D'M", "D.M"])("has no other signs: not %s", (raw) => expect(teamTag(raw, [])).toEqual(refusal("sign")));

  it("is of one alphabet", () => {
    expect(teamTag("DОM", [])).toEqual(refusal("two_alphabets"));
  });

  it("has one key with a tag that looks the same", () => {
    expect(teamTag("СОМ", [])).toMatchObject({ ok: true, key: "com" });
    expect(teamTag("COM", [])).toMatchObject({ ok: true, key: "com" });
    // In capitals I and L are not alike.
    expect(teamTag("OWL", [])).toMatchObject({ ok: true, key: "owl" });
    expect(teamTag("OWI", [])).toMatchObject({ ok: true, key: "owi" });
  });

  it("is no blocked word and no name of the house", () => {
    expect(teamTag("BÄD", ["bad"])).toEqual(refusal("not_allowed"));
    expect(teamTag("mod", [])).toEqual(refusal("not_allowed"));
    expect(RESERVED_USERNAMES.has("mod")).toBe(true);
  });
});
