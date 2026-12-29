import { TEAM_CONFIG } from "@domino-poker/shared";

import { RESERVED_USERNAMES } from "../auth/authFields.js";

/** Why a name or a tag may not be used. */
export type NameRefusal = "too_short" | "too_long" | "sign" | "two_alphabets" | "not_allowed";

/** `text` is what everybody reads. `key` is only compared: two teams with one key would pass for each other. */
export type CheckedName = { readonly ok: true; readonly text: string; readonly key: string } | { readonly ok: false; readonly error: NameRefusal };

/** The small letters of the game's 21 languages. A new language brings its own. */
const LATIN = "a-záàâäãåāăąæćčçďéèêëēėęěģíìîïīįķĺľļłńňñņóòôöõőøœŕřśšșşßťțţúùûüūůűųýÿźżž";
const CYRILLIC = "абвгґдеєёжзиіїйклмнопрстуўфхцчшщыьэюя";

/** With fewer letters it is a number, not a name. */
const FEWEST_LETTERS = 2;

/** Letters with a mark that Unicode does not take apart. */
const MARKED: Readonly<Record<string, string>> = { ł: "l", ø: "o", ß: "ss", æ: "ae", œ: "oe", ґ: "г" };

/** Cyrillic letters drawn like a Latin one, small or as a capital. */
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  а: "a", в: "b", е: "e", і: "i", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x"
};

/** What is drawn alike within Latin, as a small letter or as a capital: "OwIs", "Ow1s" and "Owls". Also as Cyrillic is read. */
const DRAWN_ALIKE: Readonly<Record<string, string>> = { 0: "o", 1: "i", l: "i" };

/** What stands between the letters of a name and is not compared. */
const BETWEEN = /[ '-]/gu;

/** A ' or - that has no letter or digit on one of its sides. */
const LOOSE = /(?<![\p{L}\d])['-]|['-](?![\p{L}\d])/u;

/** The apostrophes of a phone and of a Ukrainian keyboard, which are written as '. */
const APOSTROPHES = /[\u2019\u02bc]/gu;

/** What a player wants to call a team. `blocked`: the words the chat masks; in a name they are refused. */
export function teamName(raw: string, blocked: readonly string[]): CheckedName {
  const text = raw.normalize("NFC").trim().replace(/\s+/gu, " ").replace(APOSTROPHES, "'");
  return check(text, TEAM_CONFIG.nameLength, "0-9 '-", blocked);
}

/** The letters in brackets beside the name. They are capitals, among which I and L are not alike: "OIL" and "OLI" are two tags. */
export function teamTag(raw: string, blocked: readonly string[]): CheckedName {
  const tag = check(raw.normalize("NFC").trim().toUpperCase(), TEAM_CONFIG.tagLength, "", blocked);
  return tag.ok ? { ...tag, key: asSeen(tag.text.toLowerCase()) } : tag;
}

function check(text: string, length: { readonly min: number; readonly max: number }, besideLetters: string, blocked: readonly string[]): CheckedName {
  const characters = [...text].length;
  const small = text.toLowerCase();
  const isOf = (letters: string): boolean => new RegExp(`^[${letters}${besideLetters}]*$`, "u").test(small);
  if (characters < length.min) return refused("too_short");
  if (characters > length.max) return refused("too_long");
  if (!isOf(LATIN + CYRILLIC) || LOOSE.test(small)) return refused("sign");
  if (!isOf(LATIN) && !isOf(CYRILLIC)) return refused("two_alphabets");
  const key = keyOf(small);
  return isAllowed(small, key, blocked) ? { ok: true, text, key } : refused("not_allowed");
}

/** What the keys of names and of tags with `typed` somewhere in them have there. Empty: there is no letter or digit in it, and no name is found by it. */
export function keysToFind(typed: string): { readonly name: string; readonly tag: string } {
  const small = typed.normalize("NFC").toLowerCase().replace(/[^\p{L}\d]/gu, "");
  return { name: keyOf(small), tag: asSeen(small) };
}

const refused = (error: NameRefusal): CheckedName => ({ ok: false, error });

const isAllowed = (small: string, key: string, blocked: readonly string[]): boolean =>
  small.replace(/\P{L}/gu, "").length >= FEWEST_LETTERS && !HOUSE.has(key) && !holdsBlocked(small, blocked);

/**
 * A blocked word counts when it stands by itself, also spelled out ("b a d", "b-a-d"), beside a number ("bad1"),
 * with marks put on ("bäd") or in Cyrillic letters that look like it. Inside a longer word it does not. A mark of its own must be
 * there: without it, it is another word in some language ("kåt" is rude in Swedish, "kat" is a Dutch cat).
 */
function holdsBlocked(small: string, blocked: readonly string[]): boolean {
  const words = new Set(blocked.map((word) => word.replace(APOSTROPHES, "'").replace(BETWEEN, "")));
  const parts = Array.from(small.matchAll(/\p{L}+|\d+/gu), ([part]) => part);
  return [parts, parts.map(withoutMarks), parts.map(asSeen)].some((spelling) => neighboursJoined(spelling).some((joined) => words.has(joined)));
}

/** Every row of neighbours written as one word: of "a b c" it is a, ab, abc, b, bc, c. */
const neighboursJoined = (parts: readonly string[]): string[] =>
  parts.flatMap((_, from) => parts.slice(from).map((_, more) => parts.slice(from, from + more + 1).join("")));

const withoutMarks = (small: string): string => swap(small.normalize("NFD").replace(/\p{M}/gu, ""), MARKED);

const asSeen = (small: string): string => swap(withoutMarks(small), LOOKS_LIKE);

/** Not for blocked words: there "Loi" would be read as another word. */
const keyOf = (small: string): string => swap(asSeen(small.replace(BETWEEN, "")), DRAWN_ALIKE);

const swap = (small: string, letters: Readonly<Record<string, string>>): string => [...small].map((letter) => letters[letter] ?? letter).join("");

/** The names of the house, which an account may not have either, as keys. */
const HOUSE: ReadonlySet<string> = new Set([...RESERVED_USERNAMES].map(keyOf));
