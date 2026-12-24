// @vitest-environment happy-dom
// Vienspēlētāja spēles cilpa caur ĪSTO komponenti: cilvēks sola un spēlē, klikšķinot uz tā,
// kas redzams ekrānā; boti iet savas kārtas; raundi un spēle beidzas. Aizstāts ir tikai bota
// "prāts" (Web Worker ar ISMCTS) — tā vietā boti izdara pirmo atļauto gājienu. Viss pārējais
// (noteikumi, taimeri, dialogi, raundu maiņa, rezultāta paziņošana) ir īstais kods.
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameState } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { bossNames } from "../lib/boss/bosses";
import { safetyMove } from "../lib/bot/liveness";
import { getAppStrings } from "../lib/i18n";
import type { SpGameResult } from "../lib/sp/spReward";
import type { AudioSettings } from "../lib/useAudioSettings";
import { readSpReviews } from "./review/keptReviews";

const BOT_BID = 1;
const HUMAN_BID = 2;

vi.mock("../lib/bot/botBridge", () => ({
  decideBid: async () => BOT_BID,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state),
  decideHint: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const t = getAppStrings("en");
const audio = { play: () => undefined } as unknown as AudioSettings;

beforeEach(() => {
  vi.useFakeTimers();
  // Dalīšana un dalītāja izvēle lieto Math.random — fiksējam, lai tests ir atkārtojams.
  vi.spyOn(Math, "random").mockImplementation(mulberry32(20261218));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Poga, ko spēlētājs tiešām var nospiest: nav atspējota un nav aizvērties sākušā dialogā. */
function clickable(selector: string): HTMLButtonElement | null {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(selector)];
  return buttons.find((button) => !button.disabled && button.closest("[inert]") === null) ?? null;
}

function click(button: HTMLButtonElement): void {
  act(() => {
    button.click();
  });
}

/** Viens "spēlētāja skatiens uz ekrānu": nospiež to, ko spēle šobrīd prasa, ja kaut ko prasa. */
function actAsHuman(seen: { bids: number; tiles: number; rounds: number }): void {
  const bid = [...document.querySelectorAll<HTMLButtonElement>(".bidDialog .bidButton")].find(
    (button) => button.closest("[inert]") === null && button.textContent?.trim().startsWith(String(HUMAN_BID))
  );
  if (bid) {
    seen.bids += 1;
    return click(bid);
  }
  const number = clickable(".numberDialog .numberChoices button");
  if (number) return click(number);
  const next = clickable(".primaryButton");
  if (next && next.textContent === t.continueGame) {
    seen.rounds += 1;
    return click(next);
  }
  const tile = clickable(".humanTileButton");
  if (tile) {
    seen.tiles += 1;
    return click(tile);
  }
}

async function playUntil(done: () => boolean, seen: { bids: number; tiles: number; rounds: number }) {
  // 2 raundi × 7 stiķi × (4 gājieni × 1 s + 2 s pauze) ≈ 90 s spēles laika; 400 s ir drošs griesti.
  for (let elapsedMs = 0; elapsedMs < 400_000 && !done(); elapsedMs += 250) {
    actAsHuman(seen);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
  }
}

describe("DominoPokerGame single-player loop", () => {
  it.each([
    [["theme.rain"], 0],
    [["bot.sage.apprentice"], 1],
    [["bot.sage.apprentice", "bot.sage.tactician"], 2],
    [["bot.supportHuman"], 3]
  ])("gives as many hints a round as the level owned: %j", async (owned, hints) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ owned })));
    render(
      <DominoPokerGame
        audio={audio}
        difficulty="medium"
        humanProfile={{ avatarUrl: null, displayName: "Tester", title: null }}
        isAuthed
        getToken={() => "token-1"}
        labels={t}
        numberOfRounds={2}
        onExitToLobby={vi.fn()}
      />
    );
    const seen = { bids: 0, tiles: 0, rounds: 0 };
    const useAll = async (): Promise<number> => {
      let used = 0;
      for (let button = clickable(".hintButton"); button !== null && used < 9; button = clickable(".hintButton"), used += 1) {
        expect(button.textContent).toBe(String(hints - used));
        click(button);
        await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
      }
      return used;
    };
    await playUntil(() => clickable(".humanTileButton") !== null, seen);
    expect(await useAll()).toBe(hints);
    await playUntil(() => seen.rounds === 1 && clickable(".humanTileButton") !== null, seen);
    expect(await useAll()).toBe(hints);
    vi.unstubAllGlobals();
  });

  it("plays a whole two-round game to the end and reports the human's result once", async () => {
    const results: SpGameResult[] = [];
    const onExitToLobby = vi.fn();
    const game = (onGameEnd: (result: SpGameResult) => void) => (
      <DominoPokerGame
        audio={audio}
        difficulty="medium"
        humanProfile={{ avatarUrl: null, displayName: "Tester", title: null }}
        labels={t}
        numberOfRounds={2}
        onGameEnd={onGameEnd}
        onExitToLobby={onExitToLobby}
      />
    );
    const { rerender } = render(game((result) => results.push(result)));

    const seen = { bids: 0, tiles: 0, rounds: 0 };
    const okButton = () => {
      const button = clickable(".primaryButton");
      return button && button.textContent === t.ok ? button : null;
    };
    await playUntil(() => okButton() !== null, seen);

    // Cilvēks solīja katrā raundā, izspēlēja visus 7 kauliņus katrā un pēc katra raunda
    // kopsavilkuma nospieda "Continue" (arī pēc pēdējā — tas atver spēles beigas).
    expect(seen).toEqual({ bids: 2, tiles: 14, rounds: 2 });

    // Vecāks (AppShell) var pārrenderēties ar jaunu atzvanu — rezultātu tāpat ziņo tikai vienreiz,
    // citādi balva tiktu pieprasīta divreiz.
    rerender(game((result) => results.push(result)));
    // Jauns atzvans pārstartē beigu dialoga taimeri (dialogs uz 1 s pazūd un atgriežas).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(results).toHaveLength(1);
    const result = results[0]!;
    expect(result.bidMet + result.bidExceeded + result.bidMissed).toBe(2);
    expect(result.rounds.map((round) => round.bid)).toEqual([HUMAN_BID, HUMAN_BID]);
    expect(result.rounds.filter((round) => round.made)).toHaveLength(result.bidMet);

    // Paziņotā vieta ir tā pati, ko spēlētājs redz beigu tabulā.
    const ranking = [...document.querySelectorAll(".finalScores dt")].map((row) => row.textContent);
    expect(ranking).toHaveLength(4);
    expect(result.placement).toBe(ranking.indexOf("Tester") + 1);
    // Sargs: ar šo sēklu cilvēks NAV pirmais, tāpēc "vienmēr 1. vieta" kļūda būtu redzama.
    expect(result.placement).toBeGreaterThan(1);
    click(okButton()!);
    expect(onExitToLobby).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the bots", undefined, ["AI 1", "AI 2", "AI 3"]],
    ["the bosses", { kind: "weekly" }, bossNames("en")]
  ] as const)("keeps a finished game against %s for its review once, with each tile the player chose, and a game that was left not at all", async (_whom, bossMatch, bots) => {
    localStorage.clear();
    const start = (ownsLightning: boolean) =>
      render(
        <StrictMode>
          <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "Tester", title: null }} labels={t} numberOfRounds={2} ownsLightning={ownsLightning} {...(bossMatch ? { bossMatch } : {})} onExitToLobby={vi.fn()} />
        </StrictMode>
      );
    const left = start(false);
    await playUntil(() => clickable(".humanTileButton") !== null, { bids: 0, tiles: 0, rounds: 0 });
    left.unmount();
    expect(readSpReviews()).toEqual([]);

    start(true);
    await playUntil(() => document.querySelector(".finalScores") !== null, { bids: 0, tiles: 0, rounds: 0 });
    const kept = readSpReviews();
    expect(kept).toHaveLength(1);
    const { review, placement } = kept[0]!;
    expect(review).toMatchObject({ rounds: 2, seat: 0, names: ["Tester", ...bots] });
    expect(review.decisions.map(({ round, trick }) => `${round}.${trick}`)).toEqual([1, 2].flatMap((round) => [1, 2, 3, 4, 5, 6, 7].map((trick) => `${round}.${trick}`)));
    expect(review.decisions.every(({ bids }) => bids[0] === HUMAN_BID && bids[1] === BOT_BID)).toBe(true);
    const ranking = [...document.querySelectorAll(".finalScores dt")].map((row) => row.textContent);
    expect(placement).toBe(ranking.indexOf("Tester") + 1);
  });
});
