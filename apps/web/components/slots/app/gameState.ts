import { SLOT_MATH_CONFIG } from '@domino-poker/core/slots';
import type { Coins } from '@domino-poker/core/slots';
import type { LineBet } from '@domino-poker/core/slots';
import type { SpinResult } from '@domino-poker/core/slots';

export type GamePhase =
  | 'BOOT'
  | 'LOADING'
  | 'IDLE'
  /** A spin is sent, and the server has not answered yet. */
  | 'REQUESTING'
  | 'SPINNING'
  | 'SETTLING'
  | 'PRESENTING_WIN'
  | 'RULES_OPEN'
  | 'AUTOSPIN_CONFIG'
  | 'ERROR';

export interface AutoSpinState {
  readonly remaining: number;
  readonly stopRequested: boolean;
}

/**
 * Grieziena atteikuma iemesli. Standalone spēlei pietika ar diviem lokāliem
 * gadījumiem; servera-autoritatīvā versijā pievienojas HTTP kļūmes.
 */
export type SpinError = 'NOT_ENOUGH_COINS' | 'SESSION_EXPIRED' | 'RATE_LIMITED' | 'SPIN_FAILED';

export interface GameState {
  readonly phase: GamePhase;
  readonly balance: Coins;
  readonly lineBet: LineBet;
  readonly lastWin: Coins;
  readonly autoSpin: AutoSpinState | null;
  readonly pendingSpin: SpinResult | null;
  /**
   * The spin that was sent, until the server has told what became of it: its bet may be taken. It was sent at `lineBet`,
   * so that stays as it is (`canChangeBet`), and the next spin asks for this one again.
   */
  readonly unansweredSpinId: string | null;
  readonly error: SpinError | null;
}

/**
 * The Spin button stays on while a spin waits for its answer, though a press then does nothing: switched off, it would
 * lose the keyboard's focus, and a refused spin could not be asked for again with Enter.
 */
export function isSpinOn({ phase }: GameState): boolean {
  return phase === 'IDLE' || phase === 'REQUESTING';
}

export function canChangeBet({ phase, autoSpin, unansweredSpinId }: GameState): boolean {
  return phase === 'IDLE' && autoSpin === null && unansweredSpinId === null;
}

export function totalBetOf(lineBet: LineBet): Coins {
  return BigInt(lineBet) * BigInt(SLOT_MATH_CONFIG.activeLines);
}
