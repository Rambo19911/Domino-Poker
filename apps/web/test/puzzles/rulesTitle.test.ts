import { REWARDS } from "@domino-poker/shared";
import { expect, it } from "vitest";

import { analystMessagesOf } from "../../lib/analyst/texts";
import { dailyMessagesOf } from "../../lib/daily/texts";
import { locales, type Locale } from "../../lib/i18n";

/** The first letters: the end of a word changes in a sentence. */
const stem = (word: string, letters: number): string => word.toLowerCase().slice(0, letters);

it.each(locales.map(({ code }) => code as Locale))("the rule of the title has its name, and the words of the tab and of the button: %s", (code) => {
  const { rulesTitle, practice } = analystMessagesOf(code);
  expect(rulesTitle).toContain(REWARDS.find(({ id }) => id === "reward.title.the-solver")!.name);
  expect(rulesTitle.toLowerCase()).toContain(stem(dailyMessagesOf(code).dailyTabPuzzles, 4));
  expect(rulesTitle.toLowerCase()).toContain(stem(practice, 5));
});
