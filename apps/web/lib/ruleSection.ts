import type { ClassicRuleSection } from "./classic/rulesDoc";

/** A section of a game's rules: one text is a paragraph, more are a list. */
export function ruleSection(id: string, title: string, first: string, ...more: string[]): ClassicRuleSection {
  return { id, title, blocks: [more.length === 0 ? { kind: "text", text: first } : { kind: "list", items: [first, ...more] }] };
}
