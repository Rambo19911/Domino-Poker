// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ClassicRulesDialog } from "../components/classic/ClassicRulesDialog";
import { RulesDialog } from "../components/RulesDialog";
import { MpLobbyDialogs } from "../components/mp/MpLobbyDialogs";
import { usePyramidRules } from "../components/pyramid/PyramidRulesDialog";
import { getAppStrings, type AppStrings, type Locale } from "../lib/i18n";
import { en } from "../lib/locales/en";
import { lv } from "../lib/locales/lv";
import { getMpRulesDoc, mpRulesContent } from "../lib/mpRulesContent";
import type { AudioSettings } from "../lib/useAudioSettings";

afterEach(cleanup);

const audio = { play: () => {}, isMuted: false, toggleMute: () => {} } as unknown as AudioSettings;

describe("RulesDialog gold-coin section (Phase 5)", () => {
  it("renders the gold-coin rules section in English", () => {
    render(<RulesDialog audio={audio} labels={en} onClose={() => {}} />);
    expect(screen.getByText(en.rulesCoinsTitle)).toBeTruthy();
    expect(screen.getByText(en.rulesCoinsIntro)).toBeTruthy();
  });

  it("renders the gold-coin rules section in Latvian", () => {
    render(<RulesDialog audio={audio} labels={lv} onClose={() => {}} />);
    expect(screen.getByText(lv.rulesCoinsTitle)).toBeTruthy();
    expect(screen.getByText(lv.rulesCoinsIntro)).toBeTruthy();
  });
});

/** The scrolling room of a window with rules can be reached by Tab, and says whose it is. */
const isStop = (window: HTMLElement): boolean => {
  const room = window.querySelector<HTMLElement>(".rulesContent")!;
  return room.tabIndex === 0 && room.getAttribute("role") === "group" && room.getAttribute("aria-labelledby") === window.getAttribute("aria-labelledby");
};

it("the rules against the computer are a stop for the keyboard", () => {
  render(<RulesDialog audio={audio} labels={en} onClose={() => {}} />);
  expect(isStop(screen.getByRole("dialog"))).toBe(true);
});

it("the rules of the Daily Pyramid are one too", () => {
  render(<PyramidRules />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(isStop(screen.getByRole("dialog"))).toBe(true);
});

function PyramidRules() {
  const [open, window] = usePyramidRules("en");
  return (
    <>
      <button type="button" onClick={open}>
        Open
      </button>
      {window}
    </>
  );
}

/** The rule comes from a player who owns something: everyone has to be able to read it. */
const LIGHTNING_RULE = {
  en: "A player who owns Lightning has one charged tile per game. When it is played, one random tile of another player is turned face up until it is played.",
  lv: "Spēlētājam, kuram pieder Lightning, katrā spēlē ir viens uzlādēts kauliņš."
} as const;

it.each([["en", en], ["lv", lv]] as const)("the rules tell of Lightning, against the computer: %s", (locale, labels) => {
  render(<RulesDialog audio={audio} labels={labels} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: "Lightning" })).toBeTruthy();
  expect(screen.getByText((text) => text.startsWith(LIGHTNING_RULE[locale]))).toBeTruthy();
});

it.each([["en", en], ["lv", lv]] as const)("the rules of Classic Domino tell of it too: %s", (locale, labels) => {
  render(<ClassicRulesDialog audio={audio} labels={labels} locale={locale} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: "Lightning" })).toBeTruthy();
  expect(screen.getByText((text) => text.startsWith(LIGHTNING_RULE[locale]))).toBeTruthy();
});

describe("MP rules dialog gold-coin section (Phase 5)", () => {
  function renderMpRules(labels: AppStrings) {
    render(
      <MpLobbyDialogs
        isCreateOpen={false}
        isJoinCodeOpen={false}
        isRulesOpen
        isDeleteRoomOpen={false}
        isConnected
        hostBalance={undefined}
        audio={audio}
        labels={labels}
        onCreate={() => {}}
        onCancelCreate={() => {}}
        onJoin={() => {}}
        onCancelJoin={() => {}}
        onCloseRules={() => {}}
        onConfirmDeleteRoom={() => {}}
        onCancelDeleteRoom={() => {}}
      />
    );
  }

  it.each(Object.keys(mpRulesContent))("begins with how to play, and only then tells of rooms, coins and clocks: %s", (code) => {
    renderMpRules(getAppStrings(code as Locale));
    const parts = [...document.querySelectorAll(".rulesSection")].map((part) => part.textContent!);
    const [bids, tiles, points] = parts;
    expect(bids).toMatch(/7/u);
    expect(tiles).toContain("0-0, 1-1, 1-6");
    expect(points).toContain("105");
    const { intro, sections } = getMpRulesDoc(code);
    expect(parts[3]).toBe(intro.join(""));
    // Nothing is left out, and Lightning is the last.
    expect(parts).toHaveLength(sections.length + 2);
    expect(new Set(parts).size).toBe(parts.length);
  });

  it("is a stop for the keyboard, which moves the text then", () => {
    renderMpRules(en);
    expect(isStop(screen.getByRole("dialog"))).toBe(true);
  });

  it("shows the paid-room rules heading in English", () => {
    renderMpRules(en);
    expect(screen.getByRole("heading", { name: "Gold Coins and Paid Rooms" })).toBeTruthy();
  });

  it("shows the paid-room rules heading in Latvian", () => {
    renderMpRules(lv);
    expect(screen.getByRole("heading", { name: "Zelta monētas un maksas istabas" })).toBeTruthy();
  });

  it.each([["en", en], ["lv", lv]] as const)("tells of Lightning too: %s", (locale, labels) => {
    renderMpRules(labels);
    expect(screen.getByRole("heading", { name: "Lightning" })).toBeTruthy();
    expect(screen.getByText((text) => text.startsWith(LIGHTNING_RULE[locale]))).toBeTruthy();
  });
});
