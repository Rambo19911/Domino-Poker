import type { Page } from "@playwright/test";

import { seatFrame } from "../../apps/web/test/cup/table/messages";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { pressUntil } from "./press-until";
import { mockUpdate, openAt } from "./update-mocks";

// The screens of the game that have a background of their own, and how a test comes to each.

export interface Screen {
  readonly shell: string;
  readonly open: (page: Page) => Promise<unknown>;
  /** Why this run does not have the screen. */
  readonly missing?: string | false;
}

export const SCREENS = {
  "the lobby": {
    shell: ".lobbyShell",
    open: async (page) => {
      await mockUpdate(page, { signedIn: true });
      await openAt(page, "lobby");
    }
  },
  "the multiplayer lobby": {
    shell: ".mpLobby",
    open: async (page) => {
      await mockUpdate(page, { place: "mp-room", signedIn: true });
      await openAt(page, "mp-room");
    }
  },
  "the table against bots": {
    shell: ".spRoomBg",
    open: async (page) => {
      await mockUpdate(page, { signedIn: true });
      await openAt(page, "lobby");
      await pressUntil(page.locator(".playButton:visible, .compactPlayButton:visible").first(), page.locator(".spRoomBg"));
    }
  },
  "a multiplayer room's table": {
    shell: ".mpRoomBg",
    open: async (page) => {
      await mockUpdate(page, { place: "mp-table", signedIn: true });
      await openAt(page, "mp-table");
    }
  },
  "a table of Classic Domino": {
    shell: ".classicScreen",
    missing: !CLASSIC_RUN && CLASSIC_RUN_NOTE,
    open: async (page) => {
      await mockUpdate(page, { place: "classic-table", signedIn: true });
      await openAt(page, "classic-table");
    }
  },
  "a table of the Weekly Challenge": {
    shell: ".cupTableShell",
    missing: !CUP_RUN && CUP_RUN_NOTE,
    open: async (page) => {
      await mockCup(page, STATES.playing);
      const world = await mockUpdate(page, { over: "cup" });
      world.answers.set("CUP_SUBSCRIBE", [seatFrame({ serverNow: Date.now() })]);
      await openAt(page, "lobby");
    }
  }
} satisfies Readonly<Record<string, Screen>>;
