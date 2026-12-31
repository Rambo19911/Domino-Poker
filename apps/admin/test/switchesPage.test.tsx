// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SwitchesPage from "../app/(panel)/switches/page";
import { SwitchesServer } from "./switchesServer";

/** The page as the admin uses it, before a server that keeps the switches as the real one does. */

const router = { replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let server: SwitchesServer;

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The page reads the server again. */
const readAgain = (): Promise<void> => pass(5_000);
const open = async (): Promise<void> => {
  render(<SwitchesPage />);
  await pass(0);
};
const press = async (button: HTMLElement): Promise<void> => {
  fireEvent.click(button);
  await pass(0);
};
const button = (name: string): HTMLButtonElement => screen.getByRole("button", { name });
const text = (): string => document.body.textContent ?? "";
/** What stands above everything else. */
const summary = (): string | null => screen.getByRole("status").textContent;
const row = (part: string): string => screen.getByRole("cell", { name: new RegExp(`^${part}`, "u") }).closest("tr")!.textContent!;

const dialog = (): HTMLElement | null => screen.queryByRole("dialog");
/** The dialog's own button, not the one of the row behind it. */
const confirmButton = (name: string): HTMLButtonElement => within(dialog()!).getByRole("button", { name });
const why = (reason: string): boolean => fireEvent.change(within(dialog()!).getByRole("textbox"), { target: { value: reason } });
const dialogError = (): string | undefined => dialog()!.querySelector(".error")?.textContent;
/** Asks to switch, and waits as long as it takes to read what the dialog says. */
const askTo = async (name: string): Promise<void> => {
  await press(button(name));
  await pass(1_000);
};

beforeEach(() => {
  vi.useFakeTimers();
  server = SwitchesServer.stub();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

const REASON = "Too many connections";
/** Another panel has switched Social off. */
const offElsewhere = (reason = REASON): void => server.turn("social", false, reason);

describe("the switches", () => {
  it("are shown as the server tells them, a part that is added later too", async () => {
    server.add({ key: "partAddedLater", on: true, whenOff: "Its button goes", lastChange: null });
    offElsewhere();
    await open();
    expect(summary()).toBe("Switched off now: Social.");
    expect(row("Social")).toBe("SocialConnections: 12OffNobody sees who is online and no news of friends comes; the friends themselves stay in the list2026-12-28 10:00:01 by adminToo many connectionsSwitch on");
    expect(row("Invite bonus")).toBe("Invite bonusOnWhoever is invited becomes a friend at once; the coins for it come when this is on againneverSwitch off");
    expect(row("Part added later")).toBe("Part added laterOnIts button goesneverSwitch off");
    expect(row("Analyst")).toBe("AnalystQueue: 3OnNothing changes for them: their own browser looks over their games as always; the games of this week wait for the server's verdict until this is on againneverSwitch off");
  });

  it("pressing Off opens the confirmation, with what players see then, and sends nothing yet", async () => {
    await open();
    expect(summary()).toBe("Everything is on.");
    await askTo("Switch off Social");
    expect(dialog()!.textContent).toContain("Switch off Social?");
    expect(dialog()!.textContent).toContain("Nobody sees who is online and no news of friends comes; the friends themselves stay in the list");
    expect(confirmButton("Switch off").disabled).toBe(true);
    await press(confirmButton("Back"));
    expect(dialog()).toBeNull();
    expect(server.sent).toEqual([]);
  });

  it("off needs a reason, and the page shows it at once", async () => {
    await open();
    await askTo("Switch off Invite bonus");
    why("  Paid twice ");
    await press(confirmButton("Switch off"));
    expect(server.sent).toEqual([{ key: "inviteBonus", on: false, reason: "Paid twice" }]);
    expect(dialog()).toBeNull();
    expect(summary()).toBe("Switched off now: Invite bonus.");
    expect(row("Invite bonus")).toContain("Paid twice");
  });

  it("on asks only whether, says why it was off, and keeps a reason of its own", async () => {
    offElsewhere();
    await open();
    await askTo("Switch on Social");
    expect(dialog()!.textContent).toContain("It has been off since 2026-12-28 10:00:01 UTC: “Too many connections”.");
    expect(within(dialog()!).queryByRole("textbox")).toBeNull();
    expect(server.sent).toEqual([]);
    await press(confirmButton("Switch on"));
    expect(server.sent).toEqual([{ key: "social", on: true, reason: "Switched on again" }]);
    expect(summary()).toBe("Everything is on.");
  });

  it("a double press does not go through the dialog nobody has read", async () => {
    offElsewhere();
    await open();
    await readAgain();
    await press(button("Switch on Social"));
    await pass(300);
    await press(confirmButton("Switch on"));
    expect(server.sent).toEqual([]);
    await pass(300);
    await press(confirmButton("Switch on"));
    expect(server.sent).toHaveLength(1);
  });

  it("a reason the server would not take is not sent, and the dialog says what is wrong with it", async () => {
    await open();
    await askTo("Switch off Social");
    const said = (reason: string): [boolean, string | undefined] => {
      why(reason);
      return [!confirmButton("Switch off").disabled, dialogError()];
    };
    expect(said("   ")).toEqual([false, undefined]);
    expect(said(" no ")).toEqual([false, "The reason needs at least 3 characters."]);
    expect(said("bad")).toEqual([true, undefined]);
    expect(said("a".repeat(300))).toEqual([true, undefined]);
    expect(said("a".repeat(301))).toEqual([false, "The reason is too long: 301 characters, and 300 is the most."]);
    // What was begun and left is not there the next time.
    await press(confirmButton("Back"));
    await askTo("Switch off Social");
    expect((within(dialog()!).getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("two panels at once", () => {
  it("the second does not switch by an old picture", async () => {
    await open();
    await askTo("Switch off Social");
    why("I saw it too");
    offElsewhere("The first was faster");
    await press(confirmButton("Switch off"));
    expect(server.sent).toEqual([]);
    expect(dialog()!.textContent).toContain("Social was switched after this window was opened. It has been off since 2026-12-28 10:00:01 UTC: “The first was faster”.");
    expect(confirmButton("Switch off").disabled).toBe(true);
    await press(confirmButton("Back"));
    expect(summary()).toBe("Switched off now: Social.");
    // Seen as it is now, it can be switched.
    await askTo("Switch on Social");
    await press(confirmButton("Switch on"));
    expect(server.sent).toHaveLength(1);
  });

  it("an open dialog tells it by itself, also when the switch is back where it was", async () => {
    offElsewhere("First");
    await open();
    await askTo("Switch on Social");
    server.turn("social", true, "Switched on again");
    offElsewhere("It broke again");
    await readAgain();
    expect(dialog()!.textContent).toContain("It has been off since 2026-12-28 10:00:03 UTC: “It broke again”. Go back");
    expect(confirmButton("Switch on").disabled).toBe(true);
  });

  it("a part that is gone, for an older release runs again, leaves the page standing", async () => {
    await open();
    await askTo("Switch off Social");
    server.switches = server.switches.filter(({ key }) => key !== "social");
    await readAgain();
    expect(dialog()).not.toBeNull();
    expect(summary()).toBe("Everything is on.");
  });

  it("another part that is switched meanwhile is in nobody's way", async () => {
    await open();
    await askTo("Switch off Invite bonus");
    why(REASON);
    offElsewhere();
    await readAgain();
    expect(dialogError()).toBeUndefined();
    await press(confirmButton("Switch off"));
    expect(summary()).toBe("Switched off now: Social, Invite bonus.");
  });
});

describe("when the server does not answer", () => {
  const switchOff = async (): Promise<void> => {
    await open();
    await askTo("Switch off Social");
    why(REASON);
    await press(confirmButton("Switch off"));
  };

  it("the page says so, keeps what it knew, and lets nothing be switched until the server is back", async () => {
    offElsewhere();
    await open();
    server.fates.GET = ["lost"];
    await readAgain();
    expect(text()).toContain("The server does not answer, so nothing can be switched now.");
    // What was true then may not be true now, and the page does not say it is.
    expect(summary()).toBe("When it last answered, this was switched off: Social.");
    expect(button("Switch on Social").disabled).toBe(true);
    await readAgain();
    expect(text()).not.toContain("does not answer");
    expect(button("Switch on Social").disabled).toBe(false);
  });

  it("opened just then, the page says that, and shows the switches once they come", async () => {
    server.fates.GET = ["late", "lost"];
    await open();
    expect(text()).toContain("Loading…");
    cleanup();
    await open();
    expect(text()).toContain("The server does not answer");
    expect(text()).not.toContain("Loading…");
    await readAgain();
    expect(summary()).toBe("Everything is on.");
  });

  it("an answer lost on the way leaves nobody guessing: it was done", async () => {
    server.fates.POST = ["done but not told"];
    await switchOff();
    expect(dialog()!.textContent).toContain("it is not known whether this was done");
    expect(summary()).toBe("When it last answered, everything was on.");
    await readAgain();
    expect(dialog()!.textContent).not.toContain("not known");
    expect(dialog()!.textContent).toContain("It has been off since 2026-12-28 10:00:01 UTC: “Too many connections”.");
    expect(confirmButton("Switch off").disabled).toBe(true);
    expect(server.sent).toHaveLength(1);
  });

  it("or it was not done, and can be pressed again with the same reason", async () => {
    server.fates.POST = ["lost"];
    await switchOff();
    expect(dialog()!.textContent).toContain("it is not known whether this was done");
    await readAgain();
    expect(dialogError()).toBe("The server is back, and this was not done. Press again.");
    server.fates.POST = ["late"];
    await press(confirmButton("Switch off"));
    expect(dialogError()).toBeUndefined();
    server.release();
    await pass(0);
    expect(server.sent).toEqual([{ key: "social", on: false, reason: REASON }]);
    expect(dialog()).toBeNull();
  });

  it("nothing is sent to a server that is away already", async () => {
    server.fates.GET = ["answered", "lost"];
    await switchOff();
    expect(server.sent).toEqual([]);
    expect(dialog()!.textContent).toContain("so nothing was switched. Try again in a moment.");
  });

  it("a slow answer from before the change does not bring the old state back", async () => {
    await open();
    server.fates.GET = ["late"];
    await readAgain();
    await askTo("Switch off Social");
    why(REASON);
    await press(confirmButton("Switch off"));
    server.release();
    await pass(0);
    expect(summary()).toBe("Switched off now: Social.");
  });

  it("the page does not ask while a change is on its way, and the dialog cannot be pressed twice", async () => {
    server.fates.POST = ["late"];
    await switchOff();
    const { asked } = server;
    await readAgain();
    expect(server.asked).toBe(asked);
    expect(confirmButton("Switch off").disabled).toBe(true);
    server.release();
    await pass(0);
    expect(dialog()).toBeNull();
    expect(server.sent).toHaveLength(1);
    await readAgain();
    expect(server.asked).toBe(asked + 1);
  });
});

describe("when the session is over", () => {
  it.each([
    ["while the page is looked at", "GET", readAgain],
    ["when the change is about to be sent", "GET", () => press(confirmButton("Switch off"))],
    ["when it is sent", "POST", () => press(confirmButton("Switch off"))]
  ] as const)("%s, it leads to the sign-in and nothing is switched", async (_when, method, act) => {
    await open();
    await askTo("Switch off Social");
    why(REASON);
    expect(router.replace).not.toHaveBeenCalled();
    server.fates[method] = ["signed out"];
    await act();
    expect(router.replace).toHaveBeenCalledWith("/");
    expect(server.sent).toEqual([]);
  });

  it("a page whose session the server does not accept says what to do, in the dialog that was pressed", async () => {
    server.fates.POST = ["refused"];
    await open();
    await askTo("Switch off Social");
    why(REASON);
    await press(confirmButton("Switch off"));
    expect(dialog()!.textContent).toContain("Sign out, sign in and try again.");
    // The page itself was answered: its buttons work, and what one dialog said is not in the next.
    expect(confirmButton("Switch off").disabled).toBe(false);
    await press(confirmButton("Back"));
    await askTo("Switch off Invite bonus");
    expect(dialogError()).toBeUndefined();
  });

  it("and at the top when it was only read", async () => {
    server.fates.GET = ["refused"];
    await open();
    expect(text()).toContain("Sign out, sign in and try again.");
    cleanup();
    server.fates.GET = ["answered", "refused"];
    await open();
    await askTo("Switch off Social");
    why(REASON);
    await press(confirmButton("Switch off"));
    expect(dialog()!.textContent).toContain("Sign out, sign in and try again.");
    expect(server.sent).toEqual([]);
  });
});

describe("the load of the processor", () => {
  const shown = async (load: number): Promise<[string, boolean]> => {
    server.busy.load = load;
    await open();
    const { textContent, parentElement } = screen.getByText(/%$|not known/u);
    cleanup();
    return [textContent!, parentElement!.classList.contains("hot")];
  };

  it("stands above the switches, and stands out when the processor can do no more", async () => {
    expect([await shown(0.374), await shown(0.999), await shown(1), await shown(2.5)]).toEqual([["37%", false], ["100%", false], ["100%", true], ["250%", true]]);
  });

  it("is not known where the server is this computer and says 0; from elsewhere 0 is 0", async () => {
    expect(await shown(0)).toEqual(["not known here", false]);
    vi.stubEnv("NEXT_PUBLIC_ADMIN_API_BASE", "https://admin.example.com");
    vi.resetModules();
    const { apiSwitches } = await import("../lib/api");
    expect(await apiSwitches()).toMatchObject({ view: { load: 0 } });
    vi.unstubAllEnvs();
  });
});

describe("the stock of puzzles", () => {
  const shown = async (until: string | null, daysLeft: number): Promise<[string, boolean]> => {
    server.puzzleStock = { until, daysLeft };
    await open();
    const beside = screen.getByRole("cell", { name: /^Puzzles/u }).querySelector("strong + div")!;
    cleanup();
    return [beside.textContent!, beside.classList.contains("hot")];
  };

  it("says beside its switch until which day it lasts, in red from 60 days before", async () => {
    expect([await shown("20271231", 61), await shown("20271231", 60)]).toEqual([["New ones until 2027-12-31", false], ["New ones until 2027-12-31", true]]);
  });

  it("stays red once it is over, and when there was never one", async () => {
    expect([await shown("20271231", 0), await shown(null, 0)]).toEqual([["New ones until 2027-12-31", true], ["No puzzles yet", true]]);
  });

  it("and no other part stands in red for it", async () => {
    server.puzzleStock = { until: null, daysLeft: 0 };
    await open();
    expect(document.querySelectorAll("td .hot")).toHaveLength(1);
  });
});
