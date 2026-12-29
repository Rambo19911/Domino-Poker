// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { withNodes } from "../../lib/teams/withNodes";

/** A sentence with a name in bold or a sum in gold in it. */

const draw = (text: string): HTMLElement => render(<p>{withNodes(text, { name: <b>Ben</b>, coins: <i>100</i> })}</p>).container.querySelector("p")!;
/** What is never parted into two rows. */
const whole = (line: HTMLElement): readonly string[] => [...line.querySelectorAll(".tmWhole")].map(({ textContent }) => textContent!);

afterEach(cleanup);

describe("a text with nodes in its holes", () => {
  it.each([
    ["{name} gets {coins}.", "Ben gets 100.", ["Ben", "100."]],
    ["Without {name}, who leaves", "Without Ben, who leaves", ["Ben,"]],
    ["„{name}“?", "„Ben“?", ["„Ben“?"]],
    ["Garder {name} ?", "Garder Ben ?", ["Ben ?"]],
    ["Everybody stays.", "Everybody stays.", []]
  ])("keeps the signs beside a hole in one row with it: %s", (text, said, kept) => {
    const line = draw(text);
    expect(line.textContent).toBe(said);
    expect(whole(line)).toEqual(kept);
  });
});
