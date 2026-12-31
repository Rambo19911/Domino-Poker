"use client";

import { useEffect, useRef } from "react";

import type { LineBet } from "@domino-poker/core/slots";

import type { TellPurse } from "../../lib/auth/usePurse";
import { apiSlotSpin } from "../../lib/slots/slotsApi";
import { GameApp } from "./app/GameApp";
import { GameController, type SpinResponse } from "./app/GameController";
import { GameStore } from "./app/GameStore";
import { createInitialState } from "./app/GameController";
import { toSpinResult } from "./spinAdapter";
import { spinFailureOf } from "./spinFailure";
import type { SoundSettings } from "./audio/SoundPlayer";

import "./styles/reset.css";
import "./styles/app.css";
import "./styles/dialogs.css";

export interface SlotsGameProps {
  /** Bearer tokens; `null` nozīmē, ka sesija ir beigusies. */
  readonly getToken: () => string | null;
  /** Konta bilance pilnā apmērā (`wholeBalance`), tiklīdz tā mainās; serveris paliek autoritāte. */
  readonly balance: number;
  /** Autoritatīvā bilance uz augšu lobijam, tiklīdz serveris to pasaka. */
  readonly onBalanceChange: TellPurse;
  /** Globālie skaņas iestatījumi (mute/skaļums) no `useAudioSettings`. */
  readonly getSoundSettings: () => SoundSettings;
}

/**
 * Domino Slots PixiJS spēle React komponentē.
 *
 * Montāža ir `ref`-piederīga (standalone versija hardkodēja `#app`), un viss dzīves
 * cikls ir atcelšanas-drošs: `Application.init` un assets ielāde ir asinhronas, tāpēc
 * React Strict Mode dubultā montāža vai lietotājs, kas aizver dialogu ielādes laikā,
 * citādi atstātu otru canvas un noplūdušus klausītājus.
 *
 * Šo komponenti IELĀDĒ tikai dinamiski (`ssr: false`) — sk. `SlotsGameLoader`.
 */
export default function SlotsGame({
  getToken,
  balance,
  onBalanceChange,
  getSoundSettings
}: SlotsGameProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);
  // Callback-i tiek lasīti caur ref, lai efekts nepārstartētu spēli, kad vecāks
  // pārrenderējas — Pixi restarts nozīmētu visu bilžu ielādi no jauna.
  const latest = useRef({ getToken, onBalanceChange, getSoundSettings });
  latest.current = { getToken, onBalanceChange, getSoundSettings };

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;

    let cancelled = false;
    let app: GameApp | null = null;

    const store = new GameStore(createInitialState());
    const controller = new GameController({
      store,
      createSpinId: () => crypto.randomUUID(),
      onBalanceChange: (balance, prize) => latest.current.onBalanceChange(balance, prize),
      spin: async (spinId, lineBet): Promise<SpinResponse> => {
        const token = latest.current.getToken();
        if (token === null) return { ok: false, reason: "unauthorized" };
        const result = await apiSlotSpin(token, spinId, lineBet);
        if (result.ok) {
          return {
            ok: true,
            value: {
              balance: result.data.balance,
              payout: result.data.spin.payout,
              result: toSpinResult(result.data.spin)
            }
          };
        }
        return { ok: false, ...spinFailureOf(result) };
      }
    });
    controllerRef.current = controller;

    void GameApp.start({
      host,
      store,
      controller,
      getSoundSettings: () => latest.current.getSoundSettings(),
      isCancelled: () => cancelled
    })
      .then((started) => {
        if (cancelled) {
          started?.destroy();
          return;
        }
        app = started;
      })
      .catch((error: unknown) => {
        console.error("Slot game failed to start", error);
      });

    return () => {
      cancelled = true;
      controller.dispose();
      app?.destroy();
      app = null;
      // Pixi canvas + DOM slāņi tika pievienoti host'am imperatīvi, tāpēc React
      // par tiem nezina; teardown pēc `destroy()` atstāj tīru konteineru.
      host.replaceChildren();
    };
  }, []);

  // Coins come from elsewhere too while the slots are open (a gift, a prize, the team). After the effect above: the controller
  // is there, and hears the first sum before the pictures are loaded.
  useEffect(() => controllerRef.current?.purseHas(balance), [balance]);

  return <div ref={hostRef} className="slotsGameRoot" />;
}

/** Ērts lineBet tips atkārtotai lietošanai izsaukuma vietās. */
export type { LineBet };
