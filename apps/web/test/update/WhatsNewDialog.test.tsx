// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { update } from "@domino-poker/shared";

import { WhatsNewDialog } from "../../components/WhatsNewDialog";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";

/** The dialog as a player reads it, over a server that has these versions, two to a page. */

const audio = { play: vi.fn() } as unknown as AudioSettings;
const AT = new Date(2026, 11, 21, 14, 5).getTime();

interface Release {
  readonly sections: Partial<update.ReleaseSections>;
  readonly appliedWith?: string;
  readonly hourKnown?: boolean;
}

/** Newest first. */
let versions: Record<string, Release>;
/** The language the server has the notes in. */
let lang: string;
let down: boolean;
let asked: string[];
const shown = vi.fn();
const close = vi.fn();

function answer(url: URL): unknown {
  const all = Object.entries(versions);
  if (url.pathname === "/update/releases") {
    const from = all.findIndex(([version]) => version === url.searchParams.get("before")) + 1;
    const page = all.slice(from, from + 2);
    return { hasMore: all.length > from + 2, releases: page.map(([version, { hourKnown = true }]) => ({ version, appliedAt: AT, hourKnown })) };
  }
  const version = url.searchParams.get("version")!;
  const { sections, appliedWith = null } = versions[version]!;
  return { lang, hasMore: false, notes: [{ version, appliedAt: AT, appliedWith, sections: { new: [], fixes: [], changes: [], ...sections } }] };
}

beforeEach(() => {
  versions = {
    "8.5": { sections: { new: ["Chat at **cup** tables."], changes: ["Turns are 20 seconds."] } },
    "8.4": { sections: { fixes: ["No player twice."] }, appliedWith: "8.5" },
    "8.3": { sections: { new: ["c"] } }
  };
  lang = "en";
  down = false;
  asked = [];
  // Every element is drawn somewhere: the dialog's focus skips what is not.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string) => {
      const url = new URL(address);
      asked.push(url.pathname + url.search);
      if (down) throw new TypeError("Failed to fetch");
      return Response.json(answer(url));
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
const dialogOf = (locale: Locale) => <WhatsNewDialog audio={audio} labels={getAppStrings(locale)} locale={locale} version="8.5" onShown={shown} onClose={close} />;
async function open(locale: Locale = "en") {
  const view = render(dialogOf(locale));
  await settle();
  return view;
}
const dialog = () => screen.getByRole("dialog");
/** How often the failure is on the screen; the region for screen readers alone is not. */
const failuresSeen = () => within(dialog()).queryAllByText(/^Could not load/u).filter((one) => !one.classList.contains("srOnly")).length;
const entries = () => within(dialog()).getAllByRole("article");
const rowOf = (entry: HTMLElement) => within(entry).getAllByRole("button")[0]!;
const isOpen = () => entries().map((entry) => rowOf(entry).getAttribute("aria-expanded"));
async function click(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
  await settle();
}
const press = (name: string) => click(within(dialog()).getByRole("button", { name }));

describe("What's new", () => {
  it("names itself and the version that is played, and has the focus", async () => {
    await open();
    expect(screen.getByRole("dialog", { name: "What's new" })).toBeTruthy();
    expect(dialog().textContent).toContain("Current version: 8.5");
    expect(document.activeElement).toBe(within(dialog()).getByRole("button", { name: "Close" }));
  });

  it("has a row for each version, newest first and open; a closed one says its version, date and time, and nothing more", async () => {
    await open();
    expect(isOpen()).toEqual(["true", "false"]);
    const [newest, older] = entries();
    expect(within(newest!).getAllByRole("heading", { level: 4 }).map((one) => one.textContent)).toEqual(["New", "Changes"]);
    expect(newest!.querySelector("li strong")!.textContent).toBe("cup");
    expect(within(newest!).getAllByRole("listitem").map((one) => one.textContent)).toEqual(["Chat at cup tables.", "Turns are 20 seconds."]);
    expect(older!.textContent).toBe("8.421 December 2026 at 14:05");
    expect(older!.querySelector("time")!.dateTime).toBe(new Date(AT).toISOString());
    expect(shown).toHaveBeenCalledExactlyOnceWith("8.5");
  });

  it("asks for a version's notes only as it is opened, and once", async () => {
    await open();
    expect(asked).toEqual(["/update/releases", "/update/notes?lang=en&version=8.5"]);
    const older = entries()[1]!;
    await click(rowOf(older));
    expect(asked.slice(2)).toEqual(["/update/notes?lang=en&version=8.4"]);
    expect(isOpen()).toEqual(["true", "true"]);
    expect(within(older).getByRole("listitem").textContent).toBe("No player twice.");
    expect(older.textContent).toContain("came with 8.5");
    await click(rowOf(older));
    expect(isOpen()).toEqual(["true", "false"]);
    expect(within(older).queryByRole("listitem")).toBeNull();
    await click(rowOf(older));
    expect(within(older).getByRole("listitem")).toBeTruthy();
    expect(asked).toHaveLength(3);
  });

  it("tells no hour of a version of which only the day is known", async () => {
    versions["8.4"] = { sections: {}, hourKnown: false };
    await open();
    expect(entries()[1]!.textContent).toBe("8.421 December 2026");
  });

  it("says one line of a version players would not notice", async () => {
    versions = { "8.5": { sections: {} } };
    await open();
    expect(entries()[0]!.textContent).toContain("Small improvements and fixes");
    expect(within(entries()[0]!).queryAllByRole("list")).toEqual([]);
  });

  it("draws HTML in a note as the text it is", async () => {
    versions = { "8.5": { sections: { new: ["<img src=x onerror=alert(1)> **<b>x</b>**"] } } };
    await open();
    expect(entries()[0]!.querySelector("img, b")).toBeNull();
    expect(entries()[0]!.textContent).toContain("<img src=x onerror=alert(1)> <b>x</b>");
  });

  it("asks in the player's language, dates in it, and marks notes that came in English", async () => {
    await open("lv");
    expect(asked[1]).toContain("lang=lv");
    expect(entries()[0]!.textContent).toContain("2026. gada 21. decembris");
    expect(within(entries()[0]!).getAllByRole("listitem")[0]!.closest("[lang]")!.getAttribute("lang")).toBe("en");
    expect(within(entries()[0]!).getAllByRole("heading", { level: 4 })[0]!.textContent).toBe("Jaunumi");
  });

  it("shows older versions under the ones it has, closed, and keeps the keyboard in the dialog when there are no more", async () => {
    await open();
    await press("Show older");
    expect(asked.at(-1)).toBe("/update/releases?before=8.4");
    expect(isOpen()).toEqual(["true", "false", "false"]);
    expect(within(dialog()).queryByRole("button", { name: "Show older" })).toBeNull();
    expect(dialog().contains(document.activeElement)).toBe(true);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("says that it loads, and asks once however often it is pressed", async () => {
    render(dialogOf("en"));
    expect(within(dialog()).getByRole("status").textContent).toBe("Loading…");
    await settle();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    const before = vi.mocked(fetch).mock.calls.length;
    await press("Show older");
    await press("Loading…");
    expect(vi.mocked(fetch).mock.calls.length).toBe(before + 1);
  });

  it("offers another try when nothing came, and shows the list after it", async () => {
    down = true;
    await open();
    expect(failuresSeen()).toBe(1);
    expect(shown).not.toHaveBeenCalled();
    down = false;
    await press("Try again");
    expect(entries()).toHaveLength(2);
    expect(dialog().textContent).not.toContain("Could not load the list.");
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it("keeps the list when an older page does not come, and tries that page again", async () => {
    await open();
    down = true;
    await press("Show older");
    expect(entries()).toHaveLength(2);
    expect(failuresSeen()).toBe(1);
    down = false;
    await press("Try again");
    expect(asked.at(-1)).toBe("/update/releases?before=8.4");
    expect(entries()).toHaveLength(3);
  });

  it("offers another try when one version's notes do not come, and keeps the keyboard at that version", async () => {
    await open();
    down = true;
    const older = entries()[1]!;
    await click(rowOf(older));
    expect(failuresSeen()).toBe(1);
    down = false;
    await click(within(older).getByRole("button", { name: "Try again" }));
    expect(within(older).getByRole("listitem").textContent).toBe("No player twice.");
    expect(failuresSeen()).toBe(0);
    expect(document.activeElement).toBe(rowOf(older));
  });

  it("says so when there are no notes at all", async () => {
    versions = {};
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
