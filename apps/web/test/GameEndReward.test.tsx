// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { GameState } from "@domino-poker/core";

import { GameEndDialog } from "../components/GameDialogs";
import { getAppStrings } from "../lib/i18n";
import type { SeatLooks } from "../lib/seatLooks";
import type { AudioSettings } from "../lib/useAudioSettings";

afterEach(cleanup);

const t = getAppStrings("en");
const audio = { play: () => undefined } as unknown as AudioSettings;

// Atšķirīgi totalScore → getStandings/getWinner nelieto tiebreakerus, tāpēc minimāls
// GameState ir pietiekams šim UI testam.
const gameState = {
  phase: "gameEnd",
  players: [
    { id: "1", name: "You", isAI: false, totalScore: 30 },
    { id: "2", name: "Bot A", isAI: true, totalScore: 20 },
    { id: "3", name: "Bot B", isAI: true, totalScore: 10 },
    { id: "4", name: "Bot C", isAI: true, totalScore: 5 }
  ]
} as unknown as GameState;

const NOBODY: SeatLooks = [undefined, undefined, undefined, undefined];

describe("GameEndDialog SP reward banner", () => {
  it("shows the '+N' reward banner when an award was granted", () => {
    const { baseElement } = render(
      <GameEndDialog gameState={gameState} looks={NOBODY} audio={audio} labels={t} spAward={300} onClose={() => {}} />
    );
    const reward = baseElement.querySelector(".gameEndReward");
    expect(reward).not.toBeNull();
    expect(reward?.querySelector(".gameEndRewardValue")?.textContent).toBe("+300");
  });

  it("hides the banner when no award (null)", () => {
    const { baseElement } = render(
      <GameEndDialog gameState={gameState} looks={NOBODY} audio={audio} labels={t} spAward={null} onClose={() => {}} />
    );
    expect(baseElement.querySelector(".gameEndReward")).toBeNull();
  });

  it("hides the banner when the award is zero (capped / too fast / not eligible)", () => {
    const { baseElement } = render(
      <GameEndDialog gameState={gameState} looks={NOBODY} audio={audio} labels={t} spAward={0} onClose={() => {}} />
    );
    expect(baseElement.querySelector(".gameEndReward")).toBeNull();
  });

  it("renders a place-award GIF per row, ranked by score (top row = 1st place)", () => {
    const { baseElement } = render(
      <GameEndDialog gameState={gameState} looks={NOBODY} audio={audio} labels={t} spAward={300} onClose={() => {}} />
    );
    const rows = baseElement.querySelectorAll(".finalScores > div");
    expect(rows).toHaveLength(4);
    // Augstākais totalScore (You, 30) ir 1. rindā ar winner-number-1 GIF.
    expect(rows[0]?.querySelector("dt")?.textContent).toBe("You");
    expect(rows[0]?.querySelector("img.finalScorePlace")?.getAttribute("src")).toContain(
      "winner-number-1"
    );
    expect(rows[3]?.querySelector("img.finalScorePlace")?.getAttribute("src")).toContain(
      "winner-number-4"
    );
  });
});

it("each name in the results has the stripe of the nameplate its seat wears, whatever place it took", () => {
  const swapped = { ...gameState, players: [gameState.players[3], gameState.players[1], gameState.players[2], gameState.players[0]] } as unknown as GameState;
  const { baseElement } = render(
    <GameEndDialog gameState={swapped} looks={[{ plate: "plate.gold" }, { plate: "plate.steel" }, undefined, { plate: "plate.aurora" }]} audio={audio} labels={t} spAward={null} onClose={() => {}} />
  );
  const names = [...baseElement.querySelectorAll<HTMLElement>(".finalScores dt")];
  expect(names.map((name) => [name.textContent, name.dataset.plate])).toEqual([["You", "aurora"], ["Bot A", "steel"], ["Bot B", undefined], ["Bot C", "gold"]]);
});
