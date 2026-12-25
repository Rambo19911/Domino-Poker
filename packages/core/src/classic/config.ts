/**
 * Visi Classic Domino skaitļi vienā vietā (01. daļa). Noteikumu dialogs, istabas un
 * kodols tos ņem no šī objekta, tāpēc teksts nevar atšķirties no servera uzvedības.
 *
 * `passPauseMs` un `roundPauseMs` vērtības plāns nenosaka; tās ir šīs šķēles izvēle
 * (kā MP `TRICK_PAUSE_MS` 1700 un bota temps 800), un tās var mainīt tikai šeit.
 */
export const CLASSIC_CONFIG = Object.freeze({
  /** R2: katram 7 kauliņi, bazāra nav. */
  handSize: 7,
  /** R3: pirmajā raundā sāk ar šo kauliņu. */
  openingTile: Object.freeze({ side1: 6, side2: 6 } as const),
  /** R11: mērķis uz riteņa loka. */
  target: Object.freeze({ min: 50, max: 300, step: 50, default: 100 } as const),
  /** R13, J18: gājiena pulkstenis. */
  turnMs: 20_000,
  /** J5: atskaite no pilna galda līdz spēlei. */
  countdownMs: 10_000,
  /** J9: "Play again" atskaite. */
  rematchCountdownMs: 20_000,
  /** Cik ilgi redz "Pass" virs spēlētāja. */
  passPauseMs: 1_500,
  /** Pauze ar raunda rezultātu pirms `NEXT_ROUND`. */
  roundPauseMs: 8_000,
  /** K7: tik noilgumu pēc kārtas → atzīme (A). */
  idleMarkAfterTimeouts: 3,
  /** J17: bankas daļas procentos divām labākajām tiesīgajām vietām (07. daļa, "Izmaksa"). */
  potSharePercent: Object.freeze({ first: 70, second: 30 } as const)
} as const);

/** All Fives: its own default target; the hand, the target's range and the times are Classic's. */
export const FIVES_CONFIG = Object.freeze({
  handSize: CLASSIC_CONFIG.handSize,
  target: Object.freeze({ ...CLASSIC_CONFIG.target, default: 150 } as const),
  turnMs: CLASSIC_CONFIG.turnMs,
  countdownMs: CLASSIC_CONFIG.countdownMs,
  rematchCountdownMs: CLASSIC_CONFIG.rematchCountdownMs,
  passPauseMs: CLASSIC_CONFIG.passPauseMs,
  roundPauseMs: CLASSIC_CONFIG.roundPauseMs,
  /** Cik ilgi redz gājiena punktus un to, kas tos deva; nākamais bots tos sagaida. */
  pointsShownMs: 1_400
} as const);
