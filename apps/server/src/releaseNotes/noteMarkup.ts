import { update } from "@domino-poker/shared";

/**
 * A note's text goes to the translator as HTML, because only there Google keeps
 * what it is told to keep: `<span translate="no">` for the names, `<b>` for bold.
 * It comes back as the plain text with `**bold**` that clients draw; whatever the
 * translator did to the tags, no markup is ever left half.
 */

/** The names of the games are the same in every language. */
const NAMES = /Domino Poker|Weekly Challenge|Weekly Cup|Classic Domino|Domino Slots/gu;

const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " };

export function namesIn(text: string): readonly string[] {
  return text.match(NAMES) ?? [];
}

export function toTranslatableHtml(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/\*\*(.+?)\*\*/gu, "<b>$1</b>")
    .replace(NAMES, '<span translate="no">$&</span>');
}

export function fromTranslatedHtml(html: string): string {
  const text = html
    .replace(/<b\b[^>]*>(\s*)(.*?)(\s*)<\/b>/gisu, "$1**$2**$3")
    .replace(/<[^>]*>/gu, "")
    .replace(/&(?:#x([\da-f]{1,5})|#(\d{1,6})|[a-z]+);/giu, decodeEntity);
  return (update.hasOnlyWholeBold(text) ? text : text.replaceAll("**", "")).replace(/\s+/gu, " ").trim();
}

function decodeEntity(entity: string, hex: string | undefined, decimal: string | undefined): string {
  if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
  if (decimal !== undefined) return String.fromCodePoint(Number(decimal));
  return ENTITIES[entity] ?? entity;
}
