/**
 * Zelta monētu (virtuālās valūtas) ekonomikas konstantes — VIENĪGAIS autoritatīvais
 * avots summām un dalījumiem. Importē GAN serveris (piespiež), GAN web (rāda
 * noteikumos / UI). Nedublēt šīs vērtības nekur citur.
 *
 * Nauda ir VESELI skaitļi (monētas). Serveris ir autoritatīvs visām bilances
 * izmaiņām; klients tikai rāda.
 */

/** Starta bonuss, ko saņem katrs reģistrētais konts (vienreiz, idempotenti). */
export const STARTING_COINS = 5000;

/**
 * Pērkamās vizuālās tēmas cena (kosmētika — monētu izlietne, NE pay-to-win).
 * VIENĪGAIS cenas avots; lieto `store-catalog.ts`. Mainot, mainās visur.
 */
export const THEME_PRICE = 200_000;

/** For clearing the Daily Pyramid, once a day and the same for every place. */
export const PYRAMID_CLEAR_COINS = 1_000;

/** One field of the Daily Wheel. All have the same chance. */
export interface WheelField {
  readonly id: string;
  /** `ring`: opens the inner ring, which pays. `respin`: pays, and the wheel turns once more. */
  readonly kind: "coins" | "respin" | "ring";
  readonly coins: number;
}

/** Clockwise from the pointer, in the order the disc is painted. An id of two digits is a tile. */
export const WHEEL_FIELDS = [
  { id: "00", kind: "ring", coins: 0 },
  { id: "plain1000", kind: "coins", coins: 1_000 },
  { id: "15", kind: "coins", coins: 2_500 },
  { id: "55", kind: "coins", coins: 1_200 },
  { id: "06", kind: "coins", coins: 1_500 },
  { id: "respin", kind: "respin", coins: 500 },
  { id: "11", kind: "coins", coins: 6_000 },
  { id: "44", kind: "coins", coins: 1_000 },
  { id: "16", kind: "coins", coins: 3_000 },
  { id: "66", kind: "coins", coins: 1_500 },
  { id: "plain2000", kind: "coins", coins: 2_000 },
  { id: "chest", kind: "coins", coins: 2_000 }
] as const satisfies readonly WheelField[];

/** The wheel's inner ring, clockwise from the pointer. All fields have the same chance. */
export const WHEEL_RING: readonly number[] = [50_000, 5_000, 10_000, 5_000, 20_000, 10_000, 5_000, 10_000];

/** Free spins in a UTC day, one for each finished game. */
export const WHEEL_SPINS_A_DAY = 3;

/** Every so many days with a spin give one golden spin, straight on the ring. */
export const GOLDEN_EVERY = 7;

/** One step of the Domino Tree. */
export interface TreeStep {
  readonly price: number;
  /** What the fruit of a played day is worth while the tree has this step. */
  readonly fruit: number;
  /** Played days an account needs in total before it can buy the step. */
  readonly days: number;
}

/** From the first step to the last. They are bought in this order. */
export const TREE_STEPS: readonly TreeStep[] = [
  { price: 100_000, fruit: 1_000, days: 0 },
  { price: 300_000, fruit: 3_000, days: 7 },
  { price: 700_000, fruit: 6_000, days: 21 },
  { price: 1_400_000, fruit: 10_000, days: 45 },
  { price: 2_500_000, fruit: 15_000, days: 90 }
];

/** The fruit of so many last played days waits on the tree; an older one has fallen. */
export const TREE_FRUITS_KEPT = 3;

/**
 * No wallet may be filled above this: the database keeps a balance in 32 bits, which end at
 * 2,147,483,647. The bank of a team has no such limit.
 */
export const WALLET_LIMIT = 2_000_000_000;

/** For founding a team, paid by one account. The coins are gone. */
export const TEAM_PRICE = 10_000_000;

/** One level of a team's crystal. */
export interface CrystalLevel {
  readonly price: number;
  /** What the crystal pays the bank for a day on which all ten members were active; `crystalIncome` has the rest. */
  readonly income: number;
  /** Days with a finished game a team needs in total before it can have the level. */
  readonly days: number;
}

/** From the first level to the last. A team gets them in this order. */
export const CRYSTAL_LEVELS: readonly CrystalLevel[] = [
  { price: 1_000_000, income: 10_000, days: 0 },
  { price: 2_000_000, income: 25_000, days: 3 },
  { price: 3_000_000, income: 45_000, days: 7 },
  { price: 4_500_000, income: 70_000, days: 14 },
  { price: 6_500_000, income: 100_000, days: 21 },
  { price: 9_000_000, income: 135_000, days: 30 },
  { price: 12_000_000, income: 175_000, days: 45 },
  { price: 15_000_000, income: 220_000, days: 60 },
  { price: 19_000_000, income: 270_000, days: 75 },
  { price: 24_000_000, income: 325_000, days: 90 },
  // From here on the days do not grow: who has the tenth level lacks only coins.
  { price: 25_000_000, income: 390_000, days: 90 },
  { price: 26_000_000, income: 460_000, days: 90 },
  { price: 27_000_000, income: 530_000, days: 90 },
  { price: 28_000_000, income: 600_000, days: 90 },
  { price: 29_000_000, income: 670_000, days: 90 },
  { price: 30_000_000, income: 740_000, days: 90 },
  { price: 31_000_000, income: 805_000, days: 90 },
  { price: 33_000_000, income: 870_000, days: 90 },
  { price: 35_000_000, income: 935_000, days: 90 },
  { price: 37_000_000, income: 1_000_000, days: 90 },
  // From here on the income does not grow: each level opens a bonus.
  { price: 40_000_000, income: 1_000_000, days: 90 },
  { price: 44_000_000, income: 1_000_000, days: 90 },
  { price: 48_000_000, income: 1_000_000, days: 90 },
  { price: 52_000_000, income: 1_000_000, days: 90 },
  { price: 56_000_000, income: 1_000_000, days: 90 },
  { price: 60_000_000, income: 1_000_000, days: 90 },
  { price: 66_000_000, income: 1_000_000, days: 90 },
  { price: 72_000_000, income: 1_000_000, days: 90 },
  { price: 79_000_000, income: 1_000_000, days: 90 },
  { price: 86_000_000, income: 1_000_000, days: 90 }
];

/** How much of a level's income a day brings, in percent: `base` when anybody played, and `each` for every active member. */
export const CRYSTAL_SHARE = { base: 40, each: 6 } as const;

/**
 * At these levels every member gets back so many percent of what they have invested since the
 * last of them, and the setting of the team's crest grows.
 */
export const CRYSTAL_BACK = { levels: [5, 10, 15, 20], percent: 10 } as const;

/** At these levels who has invested so many percent of all the crystal has cost by then gets a trophy, for good. */
export const CRYSTAL_KEEPERS = { levels: [10, 20], percent: 1 } as const;

/** For a friend who came by an invitation. */
export const INVITE_COINS = {
  /** To the friend, for the new account; beside `STARTING_COINS`. */
  joined: 5_000,
  /** To the friend, once they have played enough (`FRIENDS_CONFIG`). */
  played: 10_000,
  /** To who invited them, at the same time. */
  inviter: 25_000
} as const;

/** The whole prize of a week on a level (1-10) of the league. A day's part of it is one `prizeDays`th. */
export function leagueReward(level: number): number {
  return 5_000 * level;
}

/** For answering all puzzles of a day, right or wrong. */
export const PUZZLE_COINS = 1_000;

/** The most hints the Sage gives in a round; how many a player gets is `hintsPerRound`. */
export const MAX_HINTS_PER_ROUND = 3;

/** SP grūtības līmeņi, kas dod balvu (atbilst web `BotDifficulty`). */
export type CoinDifficulty = "medium" | "hard" | "epic";

/** SP balva par 1.–2. vietu pēc grūtības (medium/hard/epic). */
export const SP_REWARDS: Readonly<Record<CoinDifficulty, number>> = {
  medium: 50,
  hard: 100,
  epic: 300
};

/**
 * Dienas uzdevums (Daily Tasks) — VIENĪGAIS autoritatīvais raundu-slieksņu + balvu avots.
 * Importē GAN serveris (piespiež slieksni + summu; klients tos NEKAD nesūta), GAN web
 * (rāda). Izpilde = uzvarēt (SP gala vieta 1./2.) VIENU spēli dotajā grūtībā ar raundu
 * skaitu `>= requiredRounds`. Raundu skaits nāk no `/sp/start` tokena (servera-
 * autoritatīvs), tāpēc to nevar viltot. Ikdienas atiestatīšana pēc UTC 00:00; savākšana
 * secīga (`order` 1→4 tajā pašā UTC dienā), progress paralēls un binārs (izpildīts / nav).
 * Piez.: `>=` semantika → viena 50-raundu epic uzvara izpilda GAN order 3 (≥30), GAN 4 (≥50).
 */
export interface DailyTask {
  /** Stabils slug — ledger `ref` daļa (`daily:{yyyymmdd}:{id}`); nemainīt pēc palaišanas. */
  readonly id: string;
  readonly difficulty: CoinDifficulty;
  /** Minimālais raundu skaits (≥) uzvarētajā spēlē, kas atbloķē balvu. */
  readonly requiredRounds: number;
  readonly rewardCoins: number;
  /** Secīgās savākšanas kārtība (1..4); balvu N var savākt tikai, ja N-1 šodien savākts. */
  readonly order: number;
}

/** 4 dienas uzdevumu katalogs (kārtībā pēc `order`). */
export const DAILY_TASKS = [
  { id: "win10_medium", difficulty: "medium", requiredRounds: 10, rewardCoins: 2000, order: 1 },
  { id: "win20_hard", difficulty: "hard", requiredRounds: 20, rewardCoins: 4000, order: 2 },
  { id: "win30_epic", difficulty: "epic", requiredRounds: 30, rewardCoins: 8000, order: 3 },
  { id: "win50_epic", difficulty: "epic", requiredRounds: 50, rewardCoins: 16000, order: 4 }
] as const satisfies readonly DailyTask[];

/** Derīgie uzdevumu id (route zod-validācijai; serveris nepieņem citus). */
export type DailyTaskId = (typeof DAILY_TASKS)[number]["id"];

/**
 * SP spēles variants — marķē speciālās istabas rezultātu `player_game_results.variant`.
 * `undefined`/NULL = parasta (standard) istaba; `"weekly_bosses"` = nedēļas uzdevumu
 * speciālā istaba ar jauktajiem botiem (inclusion/denyHuman/aggressiveVsHuman). Nāk no
 * `/sp/start` tokena (servera-autoritatīvs snapshot), tāpēc to nevar viltot pēc spēles.
 * Paplašināms nākotnē (piem. citiem speciālajiem režīmiem).
 */
export type SpVariant = "weekly_bosses";

/** Nedēļas uzdevuma tips — nosaka, kuru atvasināto skaitītāju serveris lieto. */
export type WeeklyTaskKind = "mp_finish" | "sp_win";

/**
 * Nedēļas uzdevums (Weekly Tasks) — VIENĪGAIS autoritatīvais slieksņu + balvu + kritēriju
 * avots. Importē GAN serveris (piespiež; klients NEKAD nesūta summu/slieksni), GAN web (rāda).
 * Atiestatīšana katru pirmdienu 00:00 UTC; balvu savākšana NEATKARĪGA (nav secīga kā dienas
 * uzdevumos); progress ir count-based (`min(threshold, count)`), atvasināts no
 * `player_game_results`. "Uzvara" = `placement <= WEEKLY_TASK_PLACEMENT_MAX` (top-2).
 *
 * - `mp_finish` (uzd. 1): skaita jebkuru pabeigtu MP spēli (mode='mp' rinda logā).
 * - `sp_win` (uzd. 2/3/4): SP uzvara ar TIEŠU `exactRounds` raundu skaitu; `variant`
 *   undefined = tikai standard istaba (`variant IS NULL`), `"weekly_bosses"` = tikai speciālā.
 */
export interface WeeklyTask {
  /** Stabils slug — ledger `ref` daļa (`weekly:{yyyymmdd}:{id}`); nemainīt pēc palaišanas. */
  readonly id: string;
  readonly kind: WeeklyTaskKind;
  /** Tikai `sp_win`: SP grūtība, ko skaita. */
  readonly difficulty?: CoinDifficulty;
  /** Tikai `sp_win`: `undefined` = standard (`variant IS NULL`); `"weekly_bosses"` = speciālā istaba. */
  readonly variant?: SpVariant;
  /** Tikai `sp_win`: TIEŠS raundu skaits (`round_count == exactRounds`). */
  readonly exactRounds?: number;
  /** Cik reižu jāizpilda (count-based progress mērķis). */
  readonly threshold: number;
  readonly rewardCoins: number;
  /** Vai uzdevumam ir `[Play]` poga, kas palaiž speciālo istabu (uzd. 3/4). */
  readonly hasPlayButton: boolean;
}

/** "Uzvaras vieta" = top-2 (placement ≤ 2) — konsekventi ar SP "uzvaras" definīciju. */
export const WEEKLY_TASK_PLACEMENT_MAX = 2;

/** 4 nedēļas uzdevumu katalogs. */
export const WEEKLY_TASKS = [
  { id: "mp_finish_20", kind: "mp_finish", threshold: 20, rewardCoins: 40000, hasPlayButton: false },
  {
    id: "sp_epic50_x2",
    kind: "sp_win",
    difficulty: "epic",
    exactRounds: 50,
    threshold: 2,
    rewardCoins: 100000,
    hasPlayButton: false
  },
  {
    id: "boss30",
    kind: "sp_win",
    difficulty: "epic",
    variant: "weekly_bosses",
    exactRounds: 30,
    threshold: 1,
    rewardCoins: 150000,
    hasPlayButton: true
  },
  {
    id: "boss50",
    kind: "sp_win",
    difficulty: "epic",
    variant: "weekly_bosses",
    exactRounds: 50,
    threshold: 1,
    rewardCoins: 400000,
    hasPlayButton: true
  }
] as const satisfies readonly WeeklyTask[];

/** Derīgie nedēļas uzdevumu id (route zod-validācijai; serveris nepieņem citus). */
export type WeeklyTaskId = (typeof WEEKLY_TASKS)[number]["id"];

/**
 * MP poda dalījums starp top-2 reģistrētajiem cilvēkiem (botus izlaiž): 1. vieta
 * 70%, 2. vieta 30%. Noapaļošanas atlikums (pēc `Math.floor`) → 1. vietai.
 */
export const POT_SPLIT: readonly [number, number] = [0.7, 0.3];

/** Minimālā maksas istabas dalības maksa; 0 = bezmaksas istaba. */
export const MIN_ENTRY_FEE = 1;

/**
 * Maksas istabas dalības maksas saprātīguma augšējā robeža (drošības/precizitātes
 * sargs, NE produkta limits). Faktiskā robeža paliek hosta bilance (serveris to
 * piespiež atomiski pie debeta). Šī tikai bloķē absurdas/precizitāti laužošas
 * vērtības boundary validācijā (`createRoomSchema`), saglabājot drošu veselu skaitli.
 */
export const MAX_ENTRY_FEE = 1_000_000_000;

/**
 * Domino Slots likmes. IZŅĒMUMS no šī faila "vienīgā avota" likuma: definīcija
 * dzīvo `@domino-poker/core/slots` (`SLOT_MATH_CONFIG`), jo `core` NEDRĪKST
 * importēt `shared` — tas būtu cikls (`shared` jau ir atkarīgs no `core`). Šeit
 * tikai re-eksports, lai ekonomikas audits atrod visas monētu summas vienuviet.
 *
 * Soļi ir 20/40/60/100/200; kopējā likme = 11 x lineBet = 220..2200 monētas.
 * Mērogs ir 5x lejup no standalone spēles, nevis 10x, jo katram solim jādalās ar
 * 20 — citādi Major boost dod daļskaitļa monētas un `multiplyByHundredths` met
 * kļūdu. Pierādījums: `packages/core/test/slots/betScale.test.ts`.
 */
export { SLOT_MATH_CONFIG } from "@domino-poker/core/slots";

/**
 * Sadala podu starp diviem labākajiem cilvēkiem (70/30), atlikumu pievienojot
 * 1. vietai. Ja ir tikai viens cilvēks, viņš saņem visu podu. Atgriež veselus
 * skaitļus, kas vienmēr summējas līdz `pot`.
 *
 * @param pot kopējais pods (veseli skaitļi ≥ 0)
 * @param humanCount cik reģistrētu cilvēku ir kvalificēti izmaksai (0, 1 vai 2)
 */
export function splitPot(pot: number, humanCount: number): readonly [number, number] {
  if (pot <= 0 || humanCount <= 0) {
    return [0, 0];
  }
  if (humanCount === 1) {
    return [pot, 0];
  }
  const second = Math.floor(pot * POT_SPLIT[1]);
  return [pot - second, second];
}
