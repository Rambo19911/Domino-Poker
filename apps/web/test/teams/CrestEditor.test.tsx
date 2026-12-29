// @vitest-environment happy-dom
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { CREST_PARTS, parseCrest } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CrestEditor } from "../../components/teams/CrestEditor";
import { teamTexts } from "../../lib/teams/texts";

vi.mock("../../lib/slam/picture", () => ({ loadPicture: () => new Promise(() => undefined) }));
afterEach(cleanup);

/** The rest of what the row of pictures does is tested with the page of a new team (NewTeam.test.tsx). */
it("the row of figures has small pictures of its own, one of each: all of them weigh less than one of the hall", () => {
  render(<CrestEditor design={parseCrest("1-11-1-1-12-1-v1")!} onPick={() => undefined} isPhone={false} t={teamTexts("en")} playClick={() => undefined} />);
  const shown = [...document.querySelectorAll('[data-part="figure"] img')].map((picture) => join(import.meta.dirname, "../../public", picture.getAttribute("src")!));
  expect(new Set(shown).size).toBe(CREST_PARTS.figure.length);
  expect(shown.filter((file) => !existsSync(file))).toEqual([]);
  expect(shown.reduce((sum, file) => sum + statSync(file).size, 0)).toBeLessThan(220_000);
});
