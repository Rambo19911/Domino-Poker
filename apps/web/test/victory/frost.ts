import type { PublicLoadout } from "@domino-poker/shared";
import { vi } from "vitest";

import { letMove } from "../teams/moving";

/** What a page without a screen can tell of Crystal Victory over a table. */

export const OWLS = "3-7-12-4-11-2-v1";
export const CRYSTAL_WINNER: PublicLoadout = { victory: "reward.victory.crystal", crest: { code: OWLS, setting: 20 } };

const APART = 100;
const players = (): Element[] => [...document.querySelectorAll(".playerProfileWrap, .mpmProfileWrap")];
/** As the table calls them: on a phone only a screen reader is told of it. The host has a star before their name. */
const nameOf = (player: Element | undefined): string | undefined =>
  (player?.querySelector(".profileName")?.textContent ?? player?.querySelector("[aria-label]")?.getAttribute("aria-label"))?.replace("★", "");

/** The page can move, each player's picture has a place of its own, and the scene is read from the disk already: that takes real time. */
export async function spreadPlayers(): Promise<void> {
  await import("../../lib/crystal/victoryScene");
  letMove();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const nth = players().indexOf(this);
    return nth < 0 ? new DOMRect() : new DOMRect((nth + 1) * APART, 0, 20, 20);
  });
}

/** The name of the player from whose place the frost runs over the table, and the crest that rises at the end of it. */
export function frostAndCrest(): { readonly from: string | undefined; readonly crest: string | undefined } {
  const front = document.querySelector<HTMLElement>(".victory .icyFront");
  const crest = document.querySelector<HTMLElement>(".victory .icyCrest")?.style.getPropertyValue("--crest");
  return {
    from: front === null ? undefined : nameOf(players()[Math.floor(Number.parseFloat(front.style.left) / APART) - 1]),
    crest: /crest\/(?<code>[^?]+)\?s=1024/u.exec(crest ?? "")?.groups?.code
  };
}
