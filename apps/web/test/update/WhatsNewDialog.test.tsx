// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { update } from "@domino-poker/shared";

import { WhatsNewDialog } from "../../components/WhatsNewDialog";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";

/** The dialog as a player reads it, over a server that answers page by page. */

const audio = { play: vi.fn() } as unknown as AudioSettings;
const note = (version: string, sections: Partial<update.ReleaseSections>, more: Partial<update.ReleaseNote> = {}): update.ReleaseNote => ({
  version,
  appliedAt: Date.parse("2026-12-21T12:00:00Z"),
  appliedWith: null,
  sections: { new: [], fixes: [], changes: [], ...sections },
  ...more
});

/** What the server answers each request with, in turn; a function holds the answer back. */
let answers: (update.ReleaseNotesPage | "down")[];
let asked: URLSearchParams[];
const shown = vi.fn();
const close = vi.fn();

beforeEach(() => {
  answers = [];
  asked = [];
  // Every element is drawn somewhere: the dialog's focus skips what is not.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(new URL(url).searchParams);
      const answer = answers.shift() ?? "down";
      if (answer === "down") throw new TypeError("Failed to fetch");
      return Response.json(answer);
    })
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
async function open(locale: Locale = "en") {
  const view = render(<WhatsNewDialog audio={audio} labels={getAppStrings(locale)} locale={locale} version="8.5" onShown={shown} onClose={close} />);
  await settle();
  return view;
}
const dialog = () => screen.getByRole("dialog");
/** How often the failure is on the screen; the region for screen readers alone is not. */
const failuresSeen = () => within(dialog()).queryAllByText(/^Could not load/u).filter((one) => !one.classList.contains("srOnly")).length;
const entries = () => within(dialog()).getAllByRole("article");
async function press(name: string) {
  const button = within(dialog()).getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  await settle();
}

describe("What's new", () => {
  it("names itself and the version that is played, and has the focus", async () => {
    await open();
    expect(screen.getByRole("dialog", { name: "What's new" })).toBeTruthy();
    expect(dialog().textContent).toContain("Current version: 8.5");
    expect(document.activeElement).toBe(within(dialog()).getByRole("button", { name: "Close" }));
  });

  it("tells each version newest first: its date, what it came with, and only the sections it has", async () => {
    answers = [
      {
        lang: "en",
        hasMore: false,
        notes: [note("8.5", { new: ["Chat at **cup** tables."], changes: ["Turns are 20 seconds."] }), note("8.4", { fixes: ["No player twice."] }, { appliedWith: "8.5" })]
      }
    ];
    await open();
    const [newest, older] = entries();
    expect(within(newest!).getByRole("heading", { level: 3 }).textContent).toBe("8.5");
    expect(newest!.textContent).toContain("21 December 2026");
    expect(newest!.querySelector("time")!.dateTime).toBe("2026-12-21T12:00:00.000Z");
    expect(newest!.textContent).not.toContain("came with");
    expect(within(newest!).getAllByRole("heading", { level: 4 }).map((one) => one.textContent)).toEqual(["New", "Changes"]);
    expect(newest!.querySelector("strong")!.textContent).toBe("cup");
    expect(within(newest!).getAllByRole("listitem").map((one) => one.textContent)).toEqual(["Chat at cup tables.", "Turns are 20 seconds."]);
    expect(older!.textContent).toContain("came with 8.5");
    expect(within(older!).getAllByRole("heading", { level: 4 }).map((one) => one.textContent)).toEqual(["Fixes"]);
    expect(shown).toHaveBeenCalledExactlyOnceWith("8.5");
  });

  it("says one line of a version players would not notice", async () => {
    answers = [{ lang: "en", hasMore: false, notes: [note("8.5", {})] }];
    await open();
    expect(entries()[0]!.textContent).toContain("Small improvements and fixes");
    expect(within(entries()[0]!).queryAllByRole("list")).toEqual([]);
  });

  it("draws HTML in a note as the text it is", async () => {
    answers = [{ lang: "en", hasMore: false, notes: [note("8.5", { new: ["<img src=x onerror=alert(1)> **<b>x</b>**"] })] }];
    await open();
    expect(entries()[0]!.querySelector("img, b")).toBeNull();
    expect(entries()[0]!.textContent).toContain("<img src=x onerror=alert(1)> <b>x</b>");
  });

  it("asks in the player's language, dates in it, and marks notes that came in English", async () => {
    answers = [{ lang: "en", hasMore: false, notes: [note("8.5", { new: ["Chat."] })] }];
    await open("lv");
    expect(asked[0]!.get("lang")).toBe("lv");
    expect(entries()[0]!.textContent).toContain("2026. gada 21. decembris");
    expect(within(entries()[0]!).getByRole("listitem").closest("[lang]")!.getAttribute("lang")).toBe("en");
    expect(within(entries()[0]!).getByRole("heading", { level: 4 }).textContent).toBe("Jaunumi");
  });

  it("shows older versions under the ones it has, and keeps the keyboard in the dialog when there are no more", async () => {
    answers = [
      { lang: "en", hasMore: true, notes: [note("8.5", { new: ["a"] })] },
      { lang: "en", hasMore: true, notes: [note("8.4", { new: ["b"] })] },
      { lang: "en", hasMore: false, notes: [note("8.3", { new: ["c"] })] }
    ];
    await open();
    await press("Show older");
    expect(asked[1]!.get("before")).toBe("8.5");
    expect(entries()).toHaveLength(2);
    expect(document.activeElement).toBe(within(dialog()).getByRole("button", { name: "Show older" }));
    await press("Show older");
    expect(asked[2]!.get("before")).toBe("8.4");
    expect(entries().map((one) => within(one).getByRole("heading", { level: 3 }).textContent)).toEqual(["8.5", "8.4", "8.3"]);
    expect(within(dialog()).queryByRole("button", { name: "Show older" })).toBeNull();
    expect(dialog().contains(document.activeElement)).toBe(true);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("says that it loads, and asks once however often it is pressed", async () => {
    answers = [{ lang: "en", hasMore: true, notes: [note("8.5", { new: ["a"] })] }];
    render(<WhatsNewDialog audio={audio} labels={getAppStrings("en")} locale="en" version="8.5" onShown={shown} onClose={close} />);
    expect(within(dialog()).getByRole("status").textContent).toBe("Loading…");
    await settle();
    expect(within(dialog()).getByRole("status").textContent).toBe("");
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    const before = vi.mocked(fetch).mock.calls.length;
    await press("Show older");
    await press("Loading…");
    expect(vi.mocked(fetch).mock.calls.length).toBe(before + 1);
  });

  it("offers another try when nothing came, and shows the list after it", async () => {
    answers = ["down", { lang: "en", hasMore: false, notes: [note("8.5", { new: ["a"] })] }];
    await open();
    expect(failuresSeen()).toBe(1);
    expect(shown).not.toHaveBeenCalled();
    await press("Try again");
    expect(entries()).toHaveLength(1);
    expect(dialog().textContent).not.toContain("Could not load the list.");
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it("keeps the list when an older page does not come, and tries that page again", async () => {
    answers = [{ lang: "en", hasMore: true, notes: [note("8.5", { new: ["a"] })] }, "down", { lang: "en", hasMore: false, notes: [note("8.4", { new: ["b"] })] }];
    await open();
    await press("Show older");
    expect(entries()).toHaveLength(1);
    expect(failuresSeen()).toBe(1);
    await press("Try again");
    expect(asked[2]!.get("before")).toBe("8.5");
    expect(entries()).toHaveLength(2);
  });

  it("says so when there are no notes at all", async () => {
    answers = [{ lang: "en", hasMore: false, notes: [] }];
    await open();
    expect(dialog().textContent).toContain("Nothing to read here yet.");
    expect(shown).not.toHaveBeenCalled();
  });

  it("closes on Escape and with its button", async () => {
    await open();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    await press("Close");
    expect(close).toHaveBeenCalledTimes(2);
  });
});
