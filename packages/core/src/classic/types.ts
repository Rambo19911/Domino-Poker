import type { LightningSetup, LightningState, TileRevealed } from "../reveal";
import type { DominoTile } from "../types";

/**
 * Classic Domino datu forma (02. daļa, "Kodols"). Tipi izslēdz nelegālus stāvokļus:
 * vieta ir tikai 0–3, `passesInRow` nevar būt 4, rokas ir tikai fāzē `playing` un
 * raunda rezultātā, un "neizšķirts ar punktiem" nav uzrakstāms.
 */

/** Viena no četrām vietām pie galda, 0–3 pulksteņrādītāja virzienā (R5). */
export type Seat = 0 | 1 | 2 | 3;

/** Kauliņa puses acis: dubultsešu komplekts (R1). */
export type Pip = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Kauliņš ar acīm 0–6. Saderīgs ar kopīgo `DominoTile`. */
export interface Tile extends DominoTile {
  readonly side1: Pip;
  readonly side2: Pip;
}

/** Viens no diviem virknes vaļējiem galiem. */
export type End = "left" | "right";

/** Gājiens: viens kauliņš vienā galā. */
export interface Play {
  readonly tile: Tile;
  readonly end: End;
}

/**
 * Kauliņš virknē ar virzienu: `left` skaitlis skatās uz virknes kreiso galu, `right` uz labo.
 * Dubultnieks (`left === right`) vienmēr stāv šķērsām (R6), tāpēc atsevišķa karoga nav.
 */
export interface PlacedTile {
  readonly left: Pip;
  readonly right: Pip;
  /** The seat that played it. Missing in a line from before tiles said it, and in one a bot only thinks of. */
  readonly seat?: Seat | undefined;
}

/** Virkne no kreisā gala uz labo; tukša tikai pirms raunda pirmā gājiena. */
export interface Line {
  readonly tiles: readonly PlacedTile[];
  /**
   * Raunda pirmā kauliņa indekss `tiles` (0 tukšai virknei): tik kauliņu ir nolikts pa kreisi
   * no tā. No tā virkni zīmē, tāpēc visi, arī raunda vidū pienākušie, to redz vienādi.
   */
  readonly first: number;
}

export type Hand = readonly Tile[];
export type Hands = readonly [Hand, Hand, Hand, Hand];
export type Totals = readonly [number, number, number, number];

/**
 * Septiņi karogi, indekss = skaitlis 0–6. Katra vērtība ir derīga skaitļu kopa: dublikātu,
 * secības vai skaitļa ārpus 0–6 nav (tāpēc nevis `Pip[]` un nevis bitu maska).
 */
export type PipFlags = readonly [boolean, boolean, boolean, boolean, boolean, boolean, boolean];

/**
 * Katrai vietai skaitļi, uz kuriem tā šajā raundā izlaida (R7): tad tai nebija neviena kauliņa
 * ar šiem skaitļiem, un rokas tikai sarūk, tāpēc to nav arī tagad. Publiska ziņa: izlaišanu un
 * galus redz visi. Bots no tās zina, kuru skaitļu kam nav (03. daļa).
 */
export type PassedOn = readonly [PipFlags, PipFlags, PipFlags, PipFlags];

/** Izlaišanas pēc kārtas. Ceturtā uzreiz dod aizsprostotu raundu (R8b), tāpēc 4 nav. */
export type PassesInRow = 0 | 1 | 2 | 3;

/** Raunda iznākums. `line` un `hands` ir galds raunda beigās: tos redz visi (01. daļa). */
export type RoundResult =
  | {
      readonly kind: "out";
      readonly winner: Seat;
      readonly gain: number;
      readonly hands: Hands;
      readonly line: Line;
    }
  | {
      readonly kind: "blocked";
      readonly winner: Seat;
      readonly gain: number;
      readonly hands: Hands;
      readonly line: Line;
    }
  | { readonly kind: "blockedTie"; readonly hands: Hands; readonly line: Line };

/**
 * Viena raunda ieguvums un kā raunds beidzās (`kind` kā `RoundResult`). Neizšķirtā raundā
 * (R9) uzvarētāja nav (`seat: null`), un ieguvums ir tieši 0.
 */
export type RoundGain =
  | { readonly round: number; readonly kind: "out" | "blocked"; readonly seat: Seat; readonly gain: number }
  | { readonly round: number; readonly kind: "blockedTie"; readonly seat: null; readonly gain: 0 };

export interface PlayingPhase {
  readonly kind: "playing";
  readonly hands: Hands;
  readonly line: Line;
  /** Kam jāliek. Fāzē `playing` šim spēlētājam vienmēr ir vismaz viens atļauts gājiens. */
  readonly turn: Seat;
  readonly passesInRow: PassesInRow;
  readonly lead: Seat;
  /** Uz kuriem skaitļiem kura vieta šajā raundā izlaida; jauns raunds sāk bez neviena. */
  readonly passedOn: PassedOn;
}

export interface RoundOverPhase {
  readonly kind: "roundOver";
  readonly result: RoundResult;
  readonly nextLead: Seat;
}

export interface MatchOverPhase {
  readonly kind: "matchOver";
  /** Pēdējā raunda iznākums, lai rezultātu ekrāns var parādīt pēdējās rokas. */
  readonly result: RoundResult;
  /** Vietas pēc R12: indekss 0 = 1. vieta. */
  readonly standings: readonly Seat[];
}

export type ClassicPhase = PlayingPhase | RoundOverPhase | MatchOverPhase;

/** Which of the two games a match is: Classic Domino or All Fives. */
export type Rules = "classic" | "fives";

export interface ClassicState {
  readonly rules: "classic";
  readonly seed: string;
  /** 50..300, solis 50 (R11, `CLASSIC_CONFIG.target`). */
  readonly target: number;
  readonly totals: Totals;
  /** Raunda numurs, no 1. */
  readonly round: number;
  /** Gājiena kārtas numurs spēlē; aug katru reizi, kad kārta pāriet. Novēlotu komandu atsaka. */
  readonly turnId: number;
  readonly phase: ClassicPhase;
  /** Katra raunda ieguvums secībā: R12 neizšķirta izšķiršanai un rezultāta tabulai. */
  readonly gains: readonly RoundGain[];
  /** Missing in a match nobody owns Lightning in. */
  readonly lightning?: LightningState<Tile> | undefined;
}

/** Spēles sākuma iestatījumi. Tie paši dati vajadzīgi `replayClassic`. */
export interface ClassicSetup {
  /** Missing means Classic: a match stored before All Fives names no rules. */
  readonly rules?: Rules | undefined;
  readonly seed: string;
  readonly target: number;
  /** The people who own Lightning. The core does not know who is a bot: the caller names people only. */
  readonly lightning?: LightningSetup | undefined;
}

export type ClassicCommand =
  | {
      readonly type: "PLAY";
      readonly seat: Seat;
      readonly turnId: number;
      readonly tile: Tile;
      readonly end: End;
    }
  | { readonly type: "TIMEOUT"; readonly seat: Seat; readonly turnId: number }
  | { readonly type: "NEXT_ROUND" };

/** Kas izdarīja gājienu: spēlētājs, pulkstenis (R13) vai kodols ar 6-6 (R3). */
export type PlaySource = "player" | "timeout" | "opening";

export type ClassicEvent =
  | { readonly type: "ROUND_STARTED"; readonly round: number; readonly lead: Seat }
  | {
      readonly type: "PLAYED";
      readonly seat: Seat;
      readonly tile: Tile;
      readonly end: End;
      readonly source: PlaySource;
    }
  /** Follows the `PLAYED` of a charged tile, before any pass or the end of the round. */
  | TileRevealed<Tile>
  | { readonly type: "PASSED"; readonly seat: Seat }
  | {
      readonly type: "ROUND_ENDED";
      readonly round: number;
      readonly result: RoundResult;
      readonly totals: Totals;
    }
  | { readonly type: "MATCH_ENDED"; readonly standings: readonly Seat[]; readonly totals: Totals };

export type ClassicErrorCode =
  | "invalid_setup"
  | "invalid_command"
  | "wrong_phase"
  | "not_your_turn"
  | "stale_turn"
  | "tile_not_in_hand"
  | "illegal_play"
  | "no_legal_play";

export interface ClassicError {
  readonly code: ClassicErrorCode;
  readonly message: string;
}

/** `applyClassicCommand` iznākums. Ar kļūdu `state` ir tas pats objekts un notikumu nav. */
export interface ClassicResult {
  readonly state: ClassicState;
  readonly events: readonly ClassicEvent[];
  readonly errors: readonly ClassicError[];
}

/** Spēles sākuma (un atkārtošanas) iznākums: vai nu stāvoklis, vai kļūdas. */
export type ClassicStartResult =
  | { readonly ok: true; readonly state: ClassicState; readonly events: readonly ClassicEvent[] }
  | { readonly ok: false; readonly errors: readonly ClassicError[] };
