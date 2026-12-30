import { act, render } from "@testing-library/react";
import { vi } from "vitest";

import { TeamsLayer } from "../../components/teams/TeamsLayer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { CoinsContext } from "../../lib/store/CoinsContext";
import type { Wardrobe } from "../../lib/teams/wardrobe";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { keyOf } from "../publicKey";

/** The layer of Teams by itself, as the lobby opens it, with the server of `server.ts` behind it. */

/** `askPurse`: the page asks what is in the purse now. */
export const [play, onClose, onSignIn, askPurse] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
export const everyPartIsOn = (): SwitchBoard => new SwitchBoard(async () => []);
export const settle = (ms = 0): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));

export interface Setup {
  /** `null` is a guest; `undefined`: nobody knows yet. */
  readonly who?: string | null | undefined;
  readonly locale?: Locale;
  readonly switches?: SwitchBoard;
  /** The code of the leader's link they came by. */
  readonly invite?: string | null;
  /** What is in the purse; null: that is not known yet. */
  readonly balance?: number | null;
  /** The page has the social line; the test plays its server (`StubSocket`). */
  readonly isOnLine?: boolean;
  /** What the account has in the store, and wears. */
  readonly store?: Partial<Wardrobe>;
}

const NOTHING_KNOWN: Wardrobe = { owned: null, worn: null, load: async () => undefined, wear: async () => true };

let pages = 0;

function layerOf({ who, locale = "en", switches = everyPartIsOn(), invite = null, balance = 1_000, isOnLine = false, store }: Setup, page: number) {
  const auth = {
    status: who === undefined ? ("loading" as const) : who === null ? ("anonymous" as const) : ("authenticated" as const),
    user: who ? { id: who, publicKey: keyOf(who), username: who, avatar: "avatar-01" } : null,
    getToken: () => (who ? `token of ${who} ${page}` : undefined),
    applyBalance: vi.fn(),
    refresh: vi.fn()
  };
  return (
    <SwitchesContext.Provider value={switches}>
      <CoinsContext.Provider value={{ signedIn: Boolean(who), balance: who ? balance : null, refresh: askPurse }}>
        <SocialLineProvider token={isOnLine ? (auth.getToken() ?? null) : null}>
          <TeamsLayer
            auth={auth}
            invite={invite}
            audio={{ play } as unknown as AudioSettings}
            store={{ ...NOTHING_KNOWN, ...store }}
            labels={getAppStrings(locale)}
            locale={locale}
            origin={{ branch: null, wheel: null }}
            onSignIn={onSignIn}
            onClose={onClose}
          />
        </SocialLineProvider>
      </CoinsContext.Provider>
    </SwitchesContext.Provider>
  );
}

/** Opens it. `become`: the same page with somebody else at it, or with something else in the purse. */
export async function openLayer(setup: Setup = { who: "Ben" }): Promise<{ readonly become: (next: Setup) => Promise<void> }> {
  const page = (pages += 1);
  const { rerender } = render(layerOf(setup, page));
  await settle();
  return {
    become: async (next) => {
      rerender(layerOf({ ...setup, ...next }, page));
      await settle();
    }
  };
}
