import { expect, test } from "@playwright/test";

import { serverOrigin } from "./ports";

test("a whole run asks as a guest more often than one address may in an hour", async () => {
  const answers = await Promise.all(Array.from({ length: 130 }, () => fetch(`${serverOrigin}/daily/pyramid`, { headers: { connection: "close" } })));
  expect(answers.filter(({ status }) => status === 429)).toHaveLength(0);
});
