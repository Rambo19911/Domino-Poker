import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/parcels/en";
import { parcelMessagesOf, parcelTexts } from "../../lib/parcels/texts";
import type { Message } from "../../lib/text/translate";

const CODES = locales.map((entry) => entry.code as Locale);
const KEYS = Object.keys(en) as (keyof typeof en)[];
const holes = (message: Message): string => [...new Set((typeof message === "string" ? [message] : Object.values(message)).flatMap((text) => text.match(/\{\w+\}/gu) ?? []))].sort().join();

describe.each(CODES)("the words of the parcels: %s", (code) => {
  const messages = parcelMessagesOf(code);

  it("has the English keys, and the holes English has", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) expect(holes(messages[key]), key).toBe(holes(en[key]));
  });

  it("names each box by what it was earned with", () => {
    const t = parcelTexts(code);
    const names = (["dailyTask", "weeklyTask", "bossTask"] as const).map((why) => t("openReward", { what: t(why) }));
    expect(new Set(names).size).toBe(3);
    names.forEach((name, nth) => expect(name).toContain(t((["dailyTask", "weeklyTask", "bossTask"] as const)[nth]!)));
  });
});
