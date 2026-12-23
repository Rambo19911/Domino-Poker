// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ClassicRulesDialog } from "../components/classic/ClassicRulesDialog";
import { RulesDialog } from "../components/RulesDialog";
import { MpLobbyDialogs } from "../components/mp/MpLobbyDialogs";
import type { AppStrings } from "../lib/i18n";
import { en } from "../lib/locales/en";
import { lv } from "../lib/locales/lv";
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
