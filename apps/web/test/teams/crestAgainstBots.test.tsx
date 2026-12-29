// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../../components/DominoPokerGame";
import { getAppStrings } from "../../lib/i18n";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import type { AudioSettings } from "../../lib/useAudioSettings";

/** Whether the newest tile has hit the table, and what was asked for so far. */
const table = vi.hoisted(() => ({ isDown: false, asked: [] as string[] }));
vi.mock("../../lib/slam/useLanding", async (original) => {
  const real = await original<typeof import("../../lib/slam/useLanding")>();
  return { ...real, useLanding: (...given: Parameters<typeof real.useLanding>) => ({ ...real.useLanding(...given), down: table.isDown }) };
});
vi.mock("../../lib/slam/picture", async (original) => ({ ...(await original<object>()), loadPicture: async (src: string) => void table.asked.push(src) }));
vi.mock("../../lib/idle", () => ({
  whenIdle: (run: () => void) => {
    run();
    return () => undefined;
  }
}));
// The bots think forever: the table stays as it was dealt.
vi.mock("../../lib/bot/botBridge", () => ({ decideBid: () => new Promise(() => undefined), decideMove: () => new Promise(() => undefined) }));

afterEach(cleanup);

it("against bots only the player has a crest, and it is asked for once no tile is on its way", async () => {
  const LOOK = { crest: { code: "3-7-12-4-11-2-v1", setting: 5 } } as const;
  const game = () => (
    <LoadoutContext.Provider value={LOOK}>
      <DominoPokerGame audio={{ play: vi.fn() } as unknown as AudioSettings} difficulty="medium" humanProfile={{ avatarUrl: "/me.svg", displayName: "Tester", title: "King" }} labels={getAppStrings("en")} numberOfRounds={2} onGameEnd={vi.fn()} onExitToLobby={vi.fn()} />
    </LoadoutContext.Provider>
  );
  const { rerender } = render(game());
  await act(async () => undefined);
  expect(table.asked.filter((src) => src.includes("crest"))).toEqual([]);
  table.isDown = true;
  await act(async () => rerender(game()));
  expect(table.asked.filter((src) => src.includes("crest"))).toEqual([expect.stringContaining("/teams/crest/3-7-12-4-11-2-v1?s=96"), "/assets/teams/crest/T55-setting-5.avif"]);
  const wearers = [...document.querySelectorAll(".playerProfileWrap:has(> .seatCrest)")];
  expect(wearers.map((avatar) => avatar.querySelector(".profileName")!.textContent)).toEqual(["Tester"]);
});
