// Publisko lapu redakcionālais saturs: “How to play”, stratēģija un “About”.
//
// Noteikumu AVOTS šeit nav: autoritatīvais SP teksts paliek `lib/locales/<code>.ts` atslēgās
// `rules*` (`rulesContent.ts` to tikai strukturē sekcijās, prozas tur nav), bet MP teksts —
// `mpRulesContent.ts`. Tikai tos lasa gan dialogs, gan `/[locale]/rules`. Šis
// modulis ir tam, kas noteikumos nav — īsa pamācība, stratēģijas skaidrojumi un projekta
// fakti.
//
// BET GODĪGI: pamācība un stratēģija nenovēršami PĀRSTĀSTA noteikumu faktus (trumpju
// secību, punktu skaitīšanu, 0-6 kārtulu) saviem vārdiem. Tas nav pārpublicējums, taču tas
// VAR novirzīties. Mainot noteikumus, pārskati arī šīs sadaļas. Daļēju aizsardzību dod
// `test/publicContent.test.ts` (prasa dzinēja PRECĪZO trumpju secību) un
// `test/coinRules.test.ts` (monētu skaitļi) — tie sedz skaitļus un secību, ne nozīmi.
//
// Modulis ir tīrs un serverim drošs: bez `window`, `localStorage`, hookiem un bez
// Markdown/MDX parsera (plāna D3: neieviest izpildlaika satura cauruļvadu).
//
// FAKTU PĀRBAUDE (2026-08-01): visi apgalvojumi par bezmaksas pieejamību, valūtu,
// režīmiem un botiem ir salīdzināti ar kodu, nevis ar `docs/*.md`:
//   - monētas nav nopērkamas un nav izmaksājamas — `apps/server/src/storage/CoinStore.ts`
//     virsraksti (`signup | sp_reward | mp_entry | mp_refund | mp_payout | admin_adjust |
//     theme_purchase | bot_purchase | daily_task_reward | weekly_task_reward | slot_bet |
//     slot_payout`) nesatur nevienu pirkuma iemeslu; maksājumu integrācijas nav;
//   - SP un BEZMAKSAS MP istabas darbojas bez konta; maksas istabas prasa pieteikšanos —
//     `apps/server/src/net/messageRouter.ts:309, 344-347`;
//   - MP istabā ir tieši 4 vietas — `apps/server/src/rooms/LobbyManager.ts:33`;
//   - SP ir 3 boti un 3 grūtības (Medium/Hard/Epic), bots darbojas pārlūkā Web Worker —
//     `apps/web/lib/bot/difficulty.ts`, `apps/web/lib/bot/botWorker.ts`.
//
// Stratēģijas saturs ir rakstīts pēc SPĒLES KODA (`packages/core/src/player.ts`,
// `dominoTile.ts`, `gameState.ts`), nevis pēc `docs/game_strategy.md`: tajā dokumentā
// vairāki apgalvojumi ir kļūdaini vai pārspīlēti (piem. “četri viena skaita kauliņi
// nozīmē, ka diviem pretiniekiem tā nav” — patiesībā garantē tikai vienu).

import { FIVES_CONFIG } from "@domino-poker/core/classic";
import { ANALYST_CONFIG, CRYSTAL_BACK, CRYSTAL_BONUSES, CRYSTAL_LEVELS, FIRST_BONUS_LEVEL, FRIENDS_CONFIG, INVITE_COINS, league, leagueReward, LETTERS_CONFIG, PUZZLE_COINS, PUZZLE_CONFIG, PYRAMID_CLEAR_COINS, TEAM_CONFIG, TEAM_PRICE, TREE_STEPS, WHEEL_SPINS_A_DAY } from "@domino-poker/shared";

import { BUILD_PARTS } from "./publicPages";
import { SCREENSHOT_FILES, type PublicImage } from "./publicScreenshots";
import { GITHUB_REPO_URL, type BuildParts, type IndexedLocale } from "./site";
import { formatList, formatNumber } from "./text/format";

/** What tells of a part of the game a build may be without: such a build does not say it. */
interface OfPart {
  readonly part?: keyof BuildParts;
}

const inThisBuild = ({ part }: OfPart): boolean => part === undefined || BUILD_PARTS[part];

export interface HowToPlayStep {
  readonly title: string;
  readonly body: string;
}

export interface HowToPlayContent {
  readonly intro: string;
  readonly steps: readonly HowToPlayStep[];
  readonly fullRulesNote: string;
}

export interface ContentSection extends OfPart {
  readonly heading: string;
  readonly paragraphs: readonly string[];
}

export interface StrategyContent {
  readonly intro: string;
  readonly sections: readonly ContentSection[];
  readonly disclaimer: string;
}

export interface HomeContent {
  readonly intro: string;
  readonly sections: readonly ContentSection[];
  readonly galleryHeading: string;
  /** The link to the game's video, beside the way into the game. */
  readonly watchVideo: string;
}

/** The home page's screenshots, in the order it shows them. */
const HOME_SCREENSHOTS = [SCREENSHOT_FILES.lobby, SCREENSHOT_FILES.bidding, SCREENSHOT_FILES.trick, SCREENSHOT_FILES.bosses, SCREENSHOT_FILES.store, SCREENSHOT_FILES.gifts] as const;

type ScreenshotSlug = (typeof HOME_SCREENSHOTS)[number]["slug"];
type ScreenshotText = { readonly alt: string; readonly caption: string };

// Atslēgots pēc `slug`, nevis pēc secības: ja masīvu pārkārtotu, indeksu sapārošana
// klusi piešķirtu nepareizu tekstu nepareizajam attēlam. `Record` to padara neiespējamu.
const SCREENSHOT_TEXT: Record<IndexedLocale, Readonly<Record<ScreenshotSlug, ScreenshotText>>> = {
  en: {
    "domino-poker-single-player-lobby": {
      alt: "The Domino Poker lobby: the single-player and multiplayer wheel around the game's coin with the round counter at seven, the Daily Pyramid, the Weekly Cup with its countdown and the Boss Arena on the left, and on the right Classic Domino and a third game to switch to, beside the player's profile with the crest of their team on the rim of the picture. In the row at the top stand the medal of the Weekly League, with the place in the group and the time left, and beside it Friends and letters, which shows that five friends are online.",
      caption:
        "The lobby: pick single player or multiplayer, and choose how many rounds the match lasts."
    },
    "domino-poker-bidding-phase": {
      alt: "A single-player table during bidding, with the bid dialog open and the numbers 0 to 7 to choose from.",
      caption:
        "Bidding: every player commits to a number of tricks, from 0 to 7, before the first tile is played."
    },
    "domino-poker-trick-play": {
      alt: "A single-player table mid-trick: three played tiles in the centre under the number that has to be followed, and the player's own tiles along the bottom with the playable ones lit.",
      caption:
        "Trick play: the number to follow stands above the played tiles, and the tiles you may play light up in your hand."
    },
    "domino-poker-boss-arena": {
      alt: "The Boss Arena: the Architect, the Warden and the Raider side by side, each with a line on how they play, and under them the two weekly challenges with their rewards in coins.",
      caption:
        "The Boss Arena: three bosses who each play in their own way, and two challenges that are new every week."
    },
    "domino-poker-store-season": {
      alt: "The Store's Club tab with the winter collection: a tile back, an avatar frame, a table emblem and a banner in an ice palace, and beside them the winter look with the price of the whole collection.",
      caption:
        "The Store: every season has its own collection, and whoever owns all of it can wear that season's look all year."
    },
    "domino-poker-table-gifts": {
      alt: "An online table of four players with gifts by their pictures, and the window open in which one of sixteen gifts is chosen for a player.",
      caption:
        "An online table: a gift stays by the player's picture until the round ends."
    }
  },
  lv: {
    "domino-poker-single-player-lobby": {
      alt: "Domino Poker lobijs: viena spēlētāja un daudzspēlētāju ripa ap spēles monētu ar raundu skaitītāju uz septiņiem, kreisajā pusē Daily Pyramid, Weekly Cup ar laika atskaiti un Boss Arena, labajā — Classic Domino un trešā spēle, uz kurām var pārslēgties, un spēlētāja profils ar komandas ģerboni uz attēla apmales. Augšējā rindā ir Nedēļas līgas medaļa ar vietu grupā un atlikušo laiku, un tai blakus — Draugi un vēstules, kur redzams, ka pieci draugi ir tiešsaistē.",
      caption:
        "Lobijs: izvēlies viena spēlētāja vai daudzspēlētāju režīmu un to, cik raundu ilgs partija."
    },
    "domino-poker-bidding-phase": {
      alt: "Viena spēlētāja galds solīšanas laikā ar atvērtu solīšanas logu un izvēli no 0 līdz 7.",
      caption:
        "Solīšana: katrs spēlētājs pirms pirmā kauliņa piesaka stiķu skaitu no 0 līdz 7."
    },
    "domino-poker-trick-play": {
      alt: "Viena spēlētāja galds stiķa vidū: centrā trīs izspēlēti kauliņi zem skaitļa, kas jāliek, bet gar apakšmalu — spēlētāja paša kauliņi ar izceltiem liekamajiem.",
      caption:
        "Stiķu izspēle: virs izspēlētajiem kauliņiem redzams skaitlis, kas jāliek, un tavā rokā izceļas kauliņi, kurus drīksti likt."
    },
    "domino-poker-boss-arena": {
      alt: "Boss Arena: blakus Arhitekts, Uzraugs un Sirotājs, katram rindiņa par viņa spēles stilu, bet zem tiem divi nedēļas izaicinājumi ar balvām monētās.",
      caption:
        "Boss Arena: trīs bosi, katrs ar savu spēles stilu, un divi izaicinājumi, kas katru nedēļu sākas no jauna."
    },
    "domino-poker-store-season": {
      alt: "Veikala cilne Club ar ziemas kolekciju: kauliņu muguriņa, avatāra rāmis, galda emblēma un baneris ledus pilī, bet tiem blakus — ziemas izskats ar visas kolekcijas cenu.",
      caption:
        "Veikals: katram gadalaikam ir sava kolekcija, un ikviens, kam tā visa pieder, var izmantot šī gadalaika izskatu visu gadu."
    },
    "domino-poker-table-gifts": {
      alt: "Tiešsaistes galds ar četriem spēlētājiem un dāvanām pie viņu attēliem, atvērts logs, kurā spēlētājam izvēlas vienu no sešpadsmit dāvanām.",
      caption:
        "Tiešsaistes galds: dāvana paliek pie spēlētāja attēla līdz raunda beigām."
    }
  }
};

export function getScreenshots(locale: IndexedLocale): readonly PublicImage[] {
  const texts = SCREENSHOT_TEXT[locale];
  return HOME_SCREENSHOTS.map((file) => ({ ...file, ...texts[file.slug] }));
}


export interface AboutFact extends OfPart {
  readonly label: string;
  readonly value: string;
}

export interface AboutContent {
  readonly intro: string;
  readonly facts: readonly AboutFact[];
  /** What coins are: how they come, what they are spent on, what a team does with them, and what they are not. One paragraph each. */
  readonly coinsNotes: readonly string[];
}

const HOW_TO_PLAY: Record<IndexedLocale, HowToPlayContent> = {
  en: {
    intro:
      "Domino Poker is a trick-taking game for four players. This is the short version — enough to sit down and play your first match.",
    steps: [
      {
        title: "Open the game",
        body: "Single-player and free multiplayer rooms work without an account. You need a free account to earn gold coins, keep statistics, add friends, write letters, be in a team, play in the Weekly League, use the Store, enter the Weekly Challenge or sit in rooms with a coin entry fee."
      },
      {
        title: "Pick a mode",
        body: "Single player deals you into a table with three bots at Medium, Hard or Epic difficulty. Multiplayer seats four players at a real-time table, and the host can fill empty seats with bots. The Boss Arena, in the same lobby, has three bosses to beat once you know the game."
      },
      {
        title: "Choose the match length",
        body: "In single player you set how many rounds the match lasts. The player with the highest total score after the final round wins."
      },
      {
        title: "Bid",
        body: "Each player bids once, from 0 to 7, for how many tricks they expect to take. Your bid is not limited by what the others bid."
      },
      {
        title: "Play the seven tricks",
        body: "You must follow the number that was led if you hold it. If you do not hold it but you do hold a trump, you are forced to play the trump. The trumps are 0-0 and every tile containing a 1."
      },
      {
        title: "Read the score",
        body: "Matching your bid exactly is worth 15 points per trick. Taking more tricks than you bid replaces that with 5 points per trick. Falling short costs 5 points per missing trick. Bidding and taking all seven adds 50 bonus points; bidding seven and missing it costs 50."
      },
      {
        title: "Know the three extras",
        body: "Two things from the Store act during a game. The Sage suggests a move, up to three times a round, and in a multiplayer room the whole table sees how many hints you have used. The slam Lightning turns one random tile of an opponent face up, once per game. The third comes with the crystal of a team: Crystal Eye opens one hidden tile of another player each round, for the team alone."
      }
    ],
    fullRulesNote:
      "The full rules page covers the trump order, aces, the special 0-6 tile, Lightning and the separate multiplayer table rules."
  },
  lv: {
    intro:
      "Domino Poker ir stiķu spēle četriem spēlētājiem. Šī ir īsā versija — pietiekami, lai apsēstos un nospēlētu pirmo partiju.",
    steps: [
      {
        title: "Atver spēli",
        body: "Viena spēlētāja režīms un bezmaksas daudzspēlētāju istabas darbojas bez konta. Bezmaksas konts vajadzīgs, lai krātu zelta monētas un statistiku, pievienotu draugus, rakstītu vēstules, būtu komandā, spēlētu Nedēļas līgā, iepirktos veikalā, piedalītos Nedēļas izaicinājumā vai spēlētu istabās ar monētu dalības maksu."
      },
      {
        title: "Izvēlies režīmu",
        body: "Viena spēlētāja režīmā tu sēdies pie galda ar trim botiem — Medium, Hard vai Epic grūtībā. Daudzspēlētāju režīmā pie reāllaika galda ir četras vietas, un saimnieks tukšās var aizpildīt ar botiem. Boss Arena tajā pašā lobijā ir trīs bosi, ar kuriem mēroties, kad spēle jau iepazīta."
      },
      {
        title: "Izvēlies partijas garumu",
        body: "Viena spēlētāja režīmā tu nosaki, cik raundu ilgst partija. Uzvar spēlētājs ar lielāko kopējo punktu skaitu pēc pēdējā raunda."
      },
      {
        title: "Solī",
        body: "Katrs spēlētājs vienu reizi piesaka no 0 līdz 7 stiķiem, ko cer paņemt. Tavu solījumu neierobežo tas, ko solījuši pārējie."
      },
      {
        title: "Izspēlē septiņus stiķus",
        body: "Ja tev ir izspēlētais skaitlis, tas ir jāizspēlē. Ja tā nav, bet rokā ir trumpis, tas ir jāuzliek — tā ir prasība, ne izvēle. Trumpji ir 0-0 un katrs kauliņš, kurā ir viens."
      },
      {
        title: "Nolasi rezultātu",
        body: "Precīzi izpildīts solījums dod 15 punktus par stiķi. Ja paņem vairāk, nekā solīji, tas nomaina bonusu ar 5 punktiem par stiķi. Par katru trūkstošo stiķi atņem 5 punktus. Solīt un paņemt visus septiņus dod +50 bonusa punktus; solīt septiņus un nepaņemt maksā -50."
      },
      {
        title: "Zini trīs papildinājumus",
        body: "Divas lietas no veikala darbojas pašā spēlē. The Sage iesaka gājienu, līdz trim reizēm raundā, un daudzspēlētāju istabā viss galds redz, cik padomu esi izmantojis. Sitiens Lightning reizi spēlē atver vienu nejaušu pretinieka kauliņu. Trešo dod komandas kristāls: ar Crystal Eye dalībnieks katrā raundā atklāj vienu slēptu cita spēlētāja kauliņu, un tā vērtību redz tikai komanda."
      }
    ],
    fullRulesNote:
      "Pilno noteikumu lapā ir trumpju secība, dūži, īpašais 0-6 kauliņš, Lightning un atsevišķie daudzspēlētāju galda noteikumi."
  }
};

const STRATEGY: Record<IndexedLocale, StrategyContent> = {
  en: {
    intro:
      "Domino Poker hides the other three hands, so every bid is a decision made on incomplete information. These are the tendencies worth betting on.",
    sections: [
      {
        heading: "Count trump rank, not trump quantity",
        paragraphs: [
          "The trumps are 0-0 plus every tile containing a 1 — eight in all: 0-0, 1-1, 1-6, 1-5, 1-4, 1-3, 1-2, 1-0, in that order of strength. Note that 0-0 is a trump even though it holds no 1.",
          "0-0 can never be beaten, and 1-1 can only be beaten by 0-0. Four low trumps are worth far less than two high ones, because a player holding a stronger trump is compelled to play it over yours."
        ]
      },
      {
        heading: "The dealer bids last and leads first",
        paragraphs: [
          "Bidding starts to the dealer's left, so the dealer hears all three other bids before committing, and then leads the first trick.",
          "If you are the dealer, you have the most information at the table. If you are not, expect the first trick to be reactive rather than something you steer."
        ]
      },
      {
        heading: "Voids are what pull trumps out",
        paragraphs: [
          "There are only six non-trump tiles carrying each of 2, 3, 4, 5 and 6. Holding four of them guarantees that at least one opponent is void of that number, and if the last two sit in the same hand then two opponents are. Holding five guarantees two.",
          "An opponent who is void and still holds a trump is forced to trump, whether or not they wanted to spend it. Leading a number you hold in bulk is how you strip trumps off the table."
        ]
      },
      {
        heading: "An ace only wins if it matches the led number",
        paragraphs: [
          "Aces are 6-6, 5-5, 4-4, 3-3, 2-2 and 0-6 when it is played as a 0. An ace beats every other non-trump tile carrying the same number — but not a trump, and a tile that does not contain the led number cannot win the trick at all.",
          "Throwing 6-6 on a led 3 loses to any 3. Aces become reliable after the trumps have been drawn, not before."
        ]
      },
      {
        heading: "A bid of zero cannot lose you points",
        paragraphs: [
          "Bid 0 and take nothing and you score nothing. Bid 0 and take two tricks and you score 10.",
          "Zero is the one bid where extra tricks are pure profit, so there is no reason to throw away your strongest tiles just to stay clean."
        ]
      },
      {
        heading: "Overtricks are expensive, not free",
        paragraphs: [
          "Taking more tricks than you bid does not add to your score — it replaces it. Bid 3 and take exactly 3 and the hand is worth 45. Take 5 instead and the whole hand is worth 25.",
          "Once a non-zero bid is safe, the objective flips: your job for the rest of the round is to stop winning. A zero bid is the exception — there, every extra trick is still profit."
        ]
      },
      {
        heading: "You cannot always duck a trick",
        paragraphs: [
          "If a number is led that you do not hold and you still have a trump, the rules force you to play it — and that often wins a trick you were trying to avoid.",
          "Shedding is easier when you lead a low trump yourself: anyone holding a higher one is compelled to take it, which moves the lead away from you and thins the trumps at the same time."
        ]
      }
    ],
    disclaimer:
      "None of this guarantees a win. These are probabilities and table-reading habits, not rules that always hold."
  },
  lv: {
    intro:
      "Domino Poker slēpj pārējās trīs rokas, tāpēc katrs solījums ir lēmums ar nepilnīgu informāciju. Šīs ir tendences, ar kurām ir vērts rēķināties.",
    sections: [
      {
        heading: "Skaiti trumpju stiprumu, nevis skaitu",
        paragraphs: [
          "Trumpji ir 0-0 un katrs kauliņš, kurā ir viens — kopā astoņi: 0-0, 1-1, 1-6, 1-5, 1-4, 1-3, 1-2, 1-0 tieši šādā stipruma secībā. Ievēro, ka 0-0 ir trumpis, lai gan tajā nav vieninieka.",
          "0-0 nevar pārsist neviens, un 1-1 var pārsist tikai 0-0. Četri vāji trumpji ir daudz mazāk vērti nekā divi stipri, jo spēlētājam ar stiprāku trumpi ir pienākums to uzlikt pāri tavējam."
        ]
      },
      {
        heading: "Dalītājs solī pēdējais un sāk pirmais",
        paragraphs: [
          "Solīšana sākas pa kreisi no dalītāja, tātad dalītājs izdzird visus trīs pārējos solījumus, pirms sola pats, un pēc tam sāk pirmo stiķi.",
          "Ja esi dalītājs, tev ir visvairāk informācijas pie galda. Ja neesi, pirmais stiķis būs drīzāk reakcija nekā tava izvēle."
        ]
      },
      {
        heading: "Tukšumi ir tas, kas izvelk trumpjus",
        paragraphs: [
          "Katram no skaitļiem 2, 3, 4, 5 un 6 ir tikai seši ne-trumpja kauliņi. Ja tev ir četri no tiem, vismaz vienam pretiniekam šī skaitļa nav, un, ja abi atlikušie ir vienās rokās, tad tā nav diviem. Pieci tavā rokā garantē divus.",
          "Pretiniekam, kuram skaitļa nav, bet ir trumpis, tas ir jāuzliek — neatkarīgi no tā, vai viņš to gribēja tērēt. Izspēlēt skaitli, kura tev ir daudz, ir veids, kā izvilkt trumpjus no galda."
        ]
      },
      {
        heading: "Dūzis uzvar tikai tad, ja sakrīt ar izspēlēto skaitli",
        paragraphs: [
          "Dūži ir 6-6, 5-5, 4-4, 3-3, 2-2 un 0-6, kad to izspēlē kā 0. Dūzis pārsit jebkuru citu ne-trumpja kauliņu ar to pašu skaitli — bet ne trumpi, un kauliņš, kurā izspēlētā skaitļa nav, stiķi nevar paņemt vispār.",
          "Uzmest 6-6 uz izspēlēta trijnieka nozīmē zaudēt jebkuram trijniekam. Dūži kļūst uzticami pēc tam, kad trumpji ir izvilkti, nevis pirms tam."
        ]
      },
      {
        heading: "Nulles solījums nevar atnest mīnusus",
        paragraphs: [
          "Solī 0 un nepaņem neko — iegūsti nulli. Solī 0 un paņem divus stiķus — iegūsti 10 punktus.",
          "Nulle ir vienīgais solījums, kur papildu stiķi ir tīra peļņa, tāpēc nav iemesla izmest savus stiprākos kauliņus tikai tīrības pēc."
        ]
      },
      {
        heading: "Pārliekie stiķi maksā dārgi, nevis ir bez maksas",
        paragraphs: [
          "Paņemt vairāk stiķu, nekā solīts, punktus nepieliek — tas tos nomaina. Solī 3 un paņem tieši 3, un raunds ir vērts 45. Paņem 5, un viss raunds ir vērts 25.",
          "Kad ne-nulles solījums ir izpildīts, mērķis apgriežas otrādi: atlikušajā raundā tavs uzdevums ir vairs neuzvarēt. Nulles solījums ir izņēmums — tur katrs papildu stiķis joprojām ir peļņa."
        ]
      },
      {
        heading: "No stiķa ne vienmēr var izvairīties",
        paragraphs: [
          "Ja izspēlē skaitli, kura tev nav, bet tev vēl ir trumpis, noteikumi liek to uzlikt — un tas bieži paņem tieši to stiķi, no kura centies izvairīties.",
          "Atbrīvoties ir vieglāk, ja pats izspēlē zemu trumpi: jebkuram ar stiprāku trumpi tas ir jāpārsit, tātad tu atdod vadību un vienlaikus retini trumpjus."
        ]
      }
    ],
    disclaimer:
      "Nekas no šī negarantē uzvaru. Tās ir varbūtības un galda lasīšanas iemaņas, nevis noteikumi, kas vienmēr izpildās."
  }
};

/** What the day's pyramid pays, as the language writes a number. */
const coins = (locale: IndexedLocale): string => formatNumber(locale, PYRAMID_CLEAR_COINS);

const incomes = CRYSTAL_LEVELS.map(({ income }) => income);
const most = Math.max(...incomes);
/** The crystal of a team: how many levels it has, what it pays at most for a day at the first of them and at all, and from which level on that is. */
const CRYSTAL = { levels: incomes.length, first: incomes[0]!, most, mostFrom: incomes.indexOf(most) + 1 };
/** The level that opens the one bonus that acts in the game. */
const EYE_LEVEL = CRYSTAL_BONUSES.find(({ kind }) => kind === "eye")!.level;
/** The levels at which it gives its members coins back. */
const backLevels = (locale: IndexedLocale): string => formatList(locale, CRYSTAL_BACK.levels.map(String), "conjunction");

/** The Domino Tree as it is planted, and fully grown. */
const [PLANTED, GROWN] = [TREE_STEPS[0]!, TREE_STEPS.at(-1)!];

/** What has to be played before an invited friend brings more coins, for how long a link is remembered, and how many friends bring what coins cannot buy. */
const { inviteGames, inviteDaysPlayed, inviteDays, hostSteps } = FRIENDS_CONFIG;

/** For how long those who sat at one table can write to each other, and for how many days a letter is kept. */
const { meetingHours, keptDays } = LETTERS_CONFIG;

/** The weekly league: its lowest and its highest level, by their tiles, and how it is played and paid. */
const { LEAGUE_CONFIG, LEAGUE_LEVELS } = league;
const [LOWEST, HIGHEST] = [LEAGUE_LEVELS[0]!.tile, LEAGUE_LEVELS.at(-1)!.tile];

/** The whole prize of each level, from the lowest to the highest, with its tile: "5,000 (2-2), ... and 50,000 (0-0)". */
const leaguePrizes = (locale: IndexedLocale): string => formatList(locale, LEAGUE_LEVELS.map(({ tile }, nth) => `${formatNumber(locale, leagueReward(nth + 1))} (${tile})`), "conjunction");

/** The points a match of All Fives can be played to. */
const { min: SHORTEST, max: LONGEST } = FIVES_CONFIG.target;

const ABOUT: Record<IndexedLocale, AboutContent> = {
  en: {
    intro:
      "Domino Poker is a free, open-source trick-taking domino game that runs in the browser. It is a personal project: there is no company behind it, no advertising, and nothing in it costs real money.",
    facts: [
      { label: "Author", value: "Rihards Laškovs" },
      { label: "Licence", value: "Apache-2.0" },
      { label: "Source code", value: GITHUB_REPO_URL },
      { label: "Platform", value: "Any modern browser; installable as a progressive web app" },
      {
        label: "Single player",
        value: "Three bots at Medium, Hard or Epic difficulty, running locally in your browser, and three bosses in the Boss Arena"
      },
      {
        label: "Multiplayer",
        value: "Real-time four-seat tables; the host can fill empty seats with bots"
      },
      {
        label: "Friends and letters",
        value: "A list that shows who is online and in which game, links that lead others straight to a seat at your table, and letters between players"
      },
      {
        label: "Teams",
        value: `Up to ${TEAM_CONFIG.maxMembers} players with a crest, a shared bank of coins, a crystal that pays into it and opens bonuses, and a chat of their own`
      },
      {
        label: "League",
        value: "The Weekly League: one short game a day, the same tiles for the whole group, ten levels, and a prize in coins at the end of the week"
      },
      {
        label: "Daily puzzles",
        value: "Daily Pyramid, the same deal for everyone, and three positions from the game, each with one best tile; new every day"
      },
      {
        label: "Leaderboard",
        value: "Players by win rate, players by how few points they lose in a round, and teams by the rating of their members"
      },
      {
        part: "cup",
        label: "Tournament",
        value: "The Weekly Challenge, a live knockout every Saturday"
      },
      {
        part: "classic",
        label: "Second game",
        value: "Classic Domino, the traditional block game, with its own rules, rooms and leaderboard"
      },
      {
        part: "fives",
        label: "Third game",
        value: "All Fives, domino with points whenever the open ends make a multiple of five, with its own rules, rooms and leaderboard"
      },
      {
        label: "Price",
        value: "Free — no real-money purchases, no subscriptions, no advertising"
      }
    ],
    coinsNotes: [
      `Gold coins are a virtual in-game currency. They are earned by playing, for example ${coins("en")} for clearing the day's Daily Pyramid, and by free spins of the Daily Wheel: a finished game, won or lost, gives an account one, up to ${WHEEL_SPINS_A_DAY} a day, and a spin can never be bought. They also come for inviting a friend, as gifts to open in the lobby: ${formatNumber("en", INVITE_COINS.joined)} for a friend who creates an account by your link, and once that friend has finished ${inviteGames} games on ${inviteDaysPlayed} different days, at least one of them online or in the Weekly League, ${formatNumber("en", INVITE_COINS.played)} more for the friend and ${formatNumber("en", INVITE_COINS.inviter)} for you. The three puzzles of a day pay ${formatNumber("en", PUZZLE_COINS)} coins together, once all three are answered, whether the answers are right or wrong. Practice pays nothing.`,
      `The Weekly League pays a prize for the level a player was on, at the end of each week, as a gift to open in the lobby. The whole prize, from the lowest level to the highest: ${leaguePrizes("en")}. Finished games on ${LEAGUE_CONFIG.prizeDays} days bring the whole prize, and each of them an equal part of it.`,
      `They are spent inside the game: in the Store on the look of your tiles, avatar, profile card and table, on sounds, stickers and gifts for other players, on optional coin-entry rooms, on tickets for games against the bosses, and on the prizes of the Weekly Challenge. They also plant the Domino Tree: once, for ${formatNumber("en", PLANTED.price)} coins, and from then on it gives a fruit with ${formatNumber("en", PLANTED.fruit)} coins for each day with a finished game. More played days and more coins let it grow, up to ${formatNumber("en", GROWN.fruit)} coins a day on its last step, which needs ${formatNumber("en", GROWN.days)} played days. A day without a game takes nothing away, and a tree is never sold back.`,
      `Creating a team costs ${formatNumber("en", TEAM_PRICE)} coins. Members can put coins into the bank of their team, and its leader gives them out to the members; what you put into the bank stays with the team, even if you leave it. They can also invest coins in the crystal of their team, which grows up to level ${CRYSTAL.levels}. For each day on which a member finished a game, it pays coins into the bank, more with every member who played: at most ${formatNumber("en", CRYSTAL.first)} a day at level 1, and at most ${formatNumber("en", CRYSTAL.most)} from level ${CRYSTAL.mostFrom} on. From level ${FIRST_BONUS_LEVEL} on each level opens a bonus for all members that is not sold in the Store. At the levels ${backLevels("en")} each member gets back ${CRYSTAL_BACK.percent}% of what they invested since the last of these levels, as a gift. What is invested stays in the crystal, even if the member leaves the team.`,
      `Two things in the Store do more than change looks. The Sage suggests a move a few times per round, also in multiplayer rooms, where the whole table sees how many hints a player has used; its higher levels explain your finished games. The slam Lightning turns one random tile of an opponent face up for the whole table, once per game. A bonus of a team does more too: with Crystal Eye, which the crystal opens at level ${EYE_LEVEL}, a member opens one hidden tile of another player each round, and the members of the team at the table see its value. Coins cannot be bought, cannot be paid out, and have no real-world value.`
    ]
  },
  lv: {
    intro:
      "Domino Poker ir bezmaksas, atvērtā pirmkoda stiķu domino spēle, kas darbojas pārlūkā. Tas ir personīgs projekts: aiz tā nav uzņēmuma, nav reklāmu, un nekas tajā nemaksā reālu naudu.",
    facts: [
      { label: "Autors", value: "Rihards Laškovs" },
      { label: "Licence", value: "Apache-2.0" },
      { label: "Pirmkods", value: GITHUB_REPO_URL },
      {
        label: "Platforma",
        value: "Jebkurš mūsdienu pārlūks; instalējama kā progresīvā tīmekļa lietotne"
      },
      {
        label: "Viens spēlētājs",
        value: "Trīs boti Medium, Hard vai Epic grūtībā, kas darbojas lokāli tavā pārlūkā, un trīs bosi Boss Arena"
      },
      {
        label: "Daudzspēlētāju režīms",
        value: "Reāllaika galdi ar četrām vietām; saimnieks tukšās vietas var aizpildīt ar botiem"
      },
      {
        label: "Draugi un vēstules",
        value: "Saraksts, kurā redzams, kurš ir tiešsaistē un kurā spēlē, saites, kas citus ved tieši uz vietu pie tava galda, un vēstules starp spēlētājiem"
      },
      {
        label: "Teams",
        value: `Līdz ${TEAM_CONFIG.maxMembers} spēlētājiem ar ģerboni, kopīgu monētu banku, kristālu, kas tai izmaksā monētas un atver bonusus, un savu čatu`
      },
      {
        label: "Līga",
        value: "Nedēļas līga — viena īsa spēle dienā, vienādi kauliņi visai grupai, desmit līmeņi un balva monētās nedēļas beigās"
      },
      {
        label: "Dienas mīklas",
        value: "Daily Pyramid, kur kauliņi visiem izdalīti vienādi, un trīs pozīcijas no spēles, katrā viens labākais kauliņš; katru dienu no jauna"
      },
      {
        label: "Tops",
        value: "Spēlētāji pēc uzvaru īpatsvara, spēlētāji pēc tā, cik maz punktu viņi zaudē raundā, un komandas pēc to dalībnieku reitinga"
      },
      {
        part: "cup",
        label: "Turnīrs",
        value: "Nedēļas izaicinājums — izslēgšanas turnīrs reāllaikā katru sestdienu"
      },
      {
        part: "classic",
        label: "Otra spēle",
        value: "Classic Domino — klasiskais domino ar saviem noteikumiem, istabām un līderu tabulu"
      },
      {
        part: "fives",
        label: "Trešā spēle",
        value: "All Fives — domino, kurā punktus dod atvērto galu summa, kas dalās ar pieciem, ar saviem noteikumiem, istabām un līderu tabulu"
      },
      {
        label: "Cena",
        value: "Bez maksas — nav pirkumu par reālu naudu, nav abonementu, nav reklāmu"
      }
    ],
    coinsNotes: [
      `Zelta monētas ir virtuāla spēles valūta. Tās nopelna spēlējot, piemēram, ${coins("lv")} par dienas piramīdas atrisināšanu spēlē Daily Pyramid, un ar bezmaksas rata griezieniem: par pabeigtu spēli, uzvarētu vai zaudētu, konts saņem vienu griezienu, līdz ${WHEEL_SPINS_A_DAY} dienā, un griezienu nekad nevar nopirkt. Tās var iegūt arī par drauga uzaicināšanu — kā dāvanas, kas jāatver lobijā: ${formatNumber("lv", INVITE_COINS.joined)} draugam, kas ar tavu saiti izveido kontu, un, kad draugs ${inviteDaysPlayed} dažādās dienās pabeidz ${inviteGames} spēles, no kurām vismaz viena ir tiešsaistē vai Nedēļas līgā, vēl ${formatNumber("lv", INVITE_COINS.played)} draugam un ${formatNumber("lv", INVITE_COINS.inviter)} tev. Dienas trīs mīklas kopā dod ${formatNumber("lv", PUZZLE_COINS)} monētu, tiklīdz atbildēts uz visām trim, neatkarīgi no tā, vai atbildes ir pareizas vai nepareizas. Par treniņu monētas nedod.`,
      `Nedēļas līga katras nedēļas beigās piešķir balvu par līmeni, kurā spēlētājs bija; tā ir dāvana, kas jāatver lobijā. Visa balva no zemākā līmeņa līdz augstākajam: ${leaguePrizes("lv")} monētu. Visu balvu dod ${LEAGUE_CONFIG.prizeDays} dienas ar pabeigtu spēli, katra diena — vienādu daļu.`,
      `Monētas tērē spēles iekšienē: veikalā kauliņu, avatāra, profila kartes un galda izskatam, skaņām, uzlīmēm un dāvanām citiem spēlētājiem, neobligātajām istabām ar monētu dalības maksu, biļetēm uz spēlēm pret bosiem un Nedēļas izaicinājuma balvām. Par monētām var arī iestādīt Domino koku: vienreiz, par ${formatNumber("lv", PLANTED.price)} monētām, un pēc tam tas par katru dienu ar pabeigtu spēli dod augli ar ${formatNumber("lv", PLANTED.fruit)} monētām. Vairāk spēles dienu un vairāk monētu ļauj tam augt, līdz pat ${formatNumber("lv", GROWN.fruit)} monētām dienā pēdējā posmā, kam vajag ${formatNumber("lv", GROWN.days)} spēles dienu. Diena bez spēles neko neatņem, un koku nekad nevar pārdot atpakaļ.`,
      `Komandas izveide maksā ${formatNumber("lv", TEAM_PRICE)} monētu. Dalībnieki var iemaksāt monētas savas komandas bankā, un līderis tās izsniedz dalībniekiem; tas, ko iemaksā bankā, paliek komandai, pat ja to pamet. Viņi var arī ieguldīt monētas savas komandas kristālā, kas aug līdz ${CRYSTAL.levels}. līmenim. Par katru dienu, kurā kāds dalībnieks pabeidza spēli, kristāls izmaksā monētas bankai, un ar katru spēlējušo dalībnieku summa ir lielāka: ne vairāk kā ${formatNumber("lv", CRYSTAL.first)} dienā 1. līmenī un ne vairāk kā ${formatNumber("lv", CRYSTAL.most)}, sākot no ${CRYSTAL.mostFrom}. līmeņa. Sākot no ${FIRST_BONUS_LEVEL}. līmeņa, katrs līmenis atver bonusu visiem dalībniekiem, un to veikalā nepārdod. Līmeņos ${backLevels("lv")} katrs dalībnieks kā dāvanu saņem atpakaļ ${CRYSTAL_BACK.percent}% no tā, ko ieguldījis kopš iepriekšējā šāda līmeņa. Ieguldītais paliek kristālā, pat ja dalībnieks pamet komandu.`,
      `Divas lietas veikalā maina ne tikai izskatu. The Sage dažas reizes raundā iesaka gājienu, arī istabās ar citiem spēlētājiem, un tur viss galds redz, cik padomu spēlētājs izmantojis; tā augstākie līmeņi izskaidro tavas pabeigtās spēles. Sitiens Lightning reizi spēlē atver visam galdam vienu nejaušu pretinieka kauliņu. Ne tikai izskatu maina arī viens komandas bonuss: ar Crystal Eye, ko kristāls atver ${EYE_LEVEL}. līmenī, dalībnieks katrā raundā atklāj vienu slēptu cita spēlētāja kauliņu, un tā vērtību redz komandas dalībnieki pie galda. Monētas nevar nopirkt, nevar izmaksāt, un tām nav reālas naudas vērtības.`
    ]
  }
};

const HOME: Record<IndexedLocale, HomeContent> = {
  en: {
    intro:
      "Domino Poker is a trick-taking card-style game played with dominoes. Four players bid how many tricks they will win, then try to hit that bid exactly. It runs in the browser and costs nothing.",
    galleryHeading: "What the game looks like",
    watchVideo: "Watch on YouTube",
    sections: [
      {
        heading: "How a round works",
        paragraphs: [
          "A round uses a double-six domino set. Each of the four players is dealt seven tiles, bids from 0 to 7, and then plays out seven tricks.",
          "Points come from accuracy, not greed: matching your bid exactly is worth 15 points per trick, while overshooting it drops every trick to 5."
        ]
      },
      {
        heading: "Single player",
        paragraphs: [
          "Play against three bots at Medium, Hard or Epic difficulty. The bots run locally in your browser, and you choose how many rounds the match lasts.",
          "No account is needed to play single player. With a free one, your wins earn gold coins.",
          "In the Boss Arena you meet the Architect, the Warden and the Raider, three bosses who each play in their own way and show on their faces what they think of your game. Two weekly challenges against them pay gold coins, and a ticket buys one game for boss points, titles and a trophy."
        ]
      },
      {
        heading: "Multiplayer",
        paragraphs: [
          "Multiplayer seats four players at a real-time table. The host can fill empty seats with bots, and can start the match once all four seats are taken.",
          "Free rooms are open to everyone; rooms with a gold-coin entry fee require an account.",
          "At an online table you can react with an emoji or a sticker, give another player a gift, and press a player's picture to open their card with their team, trophies, league level and wins."
        ]
      },
      {
        heading: "Friends and letters",
        paragraphs: [
          "Ask a player to be your friend by their exact name, or on the card that opens when you press their picture. Your list shows who is online and in which game. When a friend waits at a table with a free seat, one press takes you there; if the table has an entry fee, you see it first.",
          "While your own room waits, you can call a friend to it with one press or send anybody a link, for a private room too. The link leads straight to a seat, and a free room needs no account.",
          `A friend's link is remembered for ${inviteDays} days, so whoever comes by it can play first and create an account later. With the account the two are friends, and a gift with gold coins waits for the new player; after enough games there is one more for each of the two. For ${hostSteps.title}, ${hostSteps.frame} and ${hostSteps.trophy} invited friends who play there is a title, a frame and a trophy that coins cannot buy.`,
          `Write letters to friends, to members of your team and to players you sat with at a table in the last ${meetingHours} hours. The first letter to a player you have only met at a table is a request: once it is accepted, you can write to each other. You choose who may write to you: all of them, friends only, or nobody. A letter is kept for ${keptDays} days, and one press translates it into your language. You can block a player, or report a talk to the administrator.`
        ]
      },
      {
        heading: "Teams",
        paragraphs: [
          `Up to ${TEAM_CONFIG.maxMembers} players can form a team with a name, a crest, a bank and a chat of their own. Apply to one from the list, or come by the link of its leader, who decides who joins. An application nobody answers ends after ${TEAM_CONFIG.requestDays} days. You need an account, and you can be in one team at a time.`,
          `You can also create a team of your own for ${formatNumber("en", TEAM_PRICE)} coins. You choose its name and put its crest together from a shield, a pattern, a figure, two colours and a frame.`,
          "Members put coins into the bank, and the leader gives them out, for example for the entry fee of a room. The whole team sees every movement, and what you put in stays with the team.",
          `In the hall of the team stands its crystal. Members invest coins in it, it grows up to level ${CRYSTAL.levels}, and it pays coins into the bank for each day on which they play, up to ${formatNumber("en", CRYSTAL.most)} a day. What is invested stays in the crystal. At the levels ${backLevels("en")} each member gets back ${CRYSTAL_BACK.percent}% of what they invested since the last of these levels, as a gift, and the crest gets a richer setting. The crest is seen on the edge of a member's avatar at every table.`,
          `Each level from ${FIRST_BONUS_LEVEL} to ${CRYSTAL.levels} opens a bonus for all members, for as long as they are in the team. They are not sold in the Store: tile backs of crystal with the crest, a nameplate, a living frame, the crest in light over the table, a slam, a crystal gate through which you come to the table, tiles with light inside, a victory, and a look for the whole game. The last one, Crystal Eye at level ${EYE_LEVEL}, acts in Domino Poker: once a round you open one hidden tile of another player, and the members of your team at the table see its value. The rules are on the page about Teams.`
        ]
      },
      {
        heading: "Weekly League",
        paragraphs: [
          `Once a day you play ${LEAGUE_CONFIG.rounds} rounds of Domino Poker against bots, at any time of the day. Everybody in your group of up to ${LEAGUE_CONFIG.groupSize} players gets the same tiles, so the results can be compared.`,
          `The points of a week decide whether you go up or down. There are ten levels, each with a domino tile as its sign, from ${LOWEST} to ${HIGHEST}. At the end of the week a prize in coins waits in the lobby, larger on each higher level. Whoever reaches ${HIGHEST} keeps a trophy, a title and a table emblem that coins cannot buy.`,
          "You need an account. The rules are on the page about the Weekly League."
        ]
      },
      {
        heading: "Leaderboard",
        paragraphs: [
          "Players are ranked by the share of online games they win. Only games of four registered players count.",
          `The tab Analyst ranks players by how few points they lose in a round. Match Analyst reviews every game of Domino Poker in the online rooms and in the Weekly League, and a bid or a tile that was not the best costs points. A place needs ${ANALYST_CONFIG.leastRounds} rounds in the week. Whoever has Match Analyst from the Store sees the review of such a game at once when the server is done with it.`,
          `The tab Teams ranks teams with at least ${TEAM_CONFIG.rankedMembers} members by the average rating of their members. The first three teams of Monday wear a laurel on their crest for that week.`
        ]
      },
      {
        heading: "Daily Pyramid",
        paragraphs: [
          "A puzzle for one player: take away pairs of free tiles that make 12 until the pyramid is gone. Everyone gets the same deal each day, and every deal can be cleared.",
          "The best of the day are on one list. You can practise on as many new pyramids as you like, without an account."
        ]
      },
      {
        heading: "Daily Rewards",
        paragraphs: [
          `Finish a game, win or lose, and your account gets a free spin of the Daily Wheel, up to ${WHEEL_SPINS_A_DAY} a day. Every prize is gold coins, the chances are shown beside the wheel, and a spin can never be bought.`,
          `Plant the Domino Tree once, for ${formatNumber("en", PLANTED.price)} coins, and each day you finish a game it grows a fruit with coins. A day without a game takes nothing away, and everyone sees your tree on your player card.`,
          `The tab Puzzles brings three positions from the game every day, the same for everybody. You choose the tile to play and see what each tile would have brought, and why. All three answered pay ${formatNumber("en", PUZZLE_COINS)} coins, whether the answers are right or wrong. After them you can practise on other puzzles for as long as you like, without coins. ${PUZZLE_CONFIG.titleAt} right answers to the daily puzzles earn the title The Solver.`,
          "The daily and weekly tasks are in the same window, and they pay gold coins too."
        ]
      },
      {
        part: "cup",
        heading: "The Weekly Challenge",
        paragraphs: [
          "A live knockout tournament every Saturday, from tables of four to a final. The finalists share a pool of gold coins, and players can add to it as patrons."
        ]
      },
      {
        part: "classic",
        heading: "Classic Domino",
        paragraphs: [
          "The traditional block game waits in the same lobby, with bots, open rooms and a leaderboard of its own."
        ]
      },
      {
        part: "fives",
        heading: "All Fives",
        paragraphs: [
          "The third game in the lobby gives points during the round: when the open ends add up to a multiple of five, whoever just played scores that many.",
          `You choose the points to play to, from ${SHORTEST} to ${LONGEST}, against bots or in open rooms. All Fives has a leaderboard of its own too.`
        ]
      },
      {
        heading: "The Store and your look",
        paragraphs: [
          "Gold coins are earned by playing and spent in the Store: on what your tiles are made of, their backs, avatar frames, titles, banners, emblems, themes and sounds. In the Vault you forge your own 28 tiles step by step, and every season has a collection of its own: own all of it, and the whole game can wear that season, with its scenery, its colours and what falls from the sky.",
          "The other players see what you wear, and the bots wear things from the Store too. Two things do more than change looks: The Sage suggests moves, and its fourth level, Match Analyst, judges every bid and every tile of your finished games; and the slam Lightning turns one random tile of an opponent face up, once per game."
        ]
      }
    ]
  },
  lv: {
    intro:
      "Domino Poker ir stiķu spēle, ko spēlē ar domino kauliņiem. Četri spēlētāji piesaka, cik stiķus paņems, un tad cenšas savu solījumu izpildīt precīzi. Tā darbojas pārlūkā un neko nemaksā.",
    galleryHeading: "Kā spēle izskatās",
    watchVideo: "Skatīties YouTube",
    sections: [
      {
        heading: "Kā norit raunds",
        paragraphs: [
          "Raundā izmanto dubultsešinieku domino komplektu. Katrs no četriem spēlētājiem saņem septiņus kauliņus, piesaka no 0 līdz 7 un pēc tam izspēlē septiņus stiķus.",
          "Punktus dod precizitāte, nevis alkatība: precīzi izpildīts solījums ir 15 punkti par stiķi, bet, pārsniedzot solījumu, par katru paņemto stiķi saņem tikai 5 punktus."
        ]
      },
      {
        heading: "Viens spēlētājs",
        paragraphs: [
          "Spēlē pret trim botiem Medium, Hard vai Epic grūtībā. Boti darbojas lokāli tavā pārlūkā, un tu izvēlies, cik raundu ilgst partija.",
          "Viena spēlētāja režīmam konts nav vajadzīgs. Ar bezmaksas kontu uzvaras dod zelta monētas.",
          "Boss Arena tevi gaida Arhitekts, Uzraugs un Sirotājs — trīs bosi, katrs ar savu spēles stilu, un viņu sejās redzams, ko viņi domā par tavu spēli. Divi nedēļas izaicinājumi pret viņiem dod zelta monētas, bet ar biļeti vari nospēlēt vienu spēli par bosu punktiem, tituliem un trofeju."
        ]
      },
      {
        heading: "Daudzspēlētāju režīms",
        paragraphs: [
          "Daudzspēlētāju režīmā pie reāllaika galda ir četras vietas. Saimnieks tukšās vietas var aizpildīt ar botiem un var sākt partiju, kad visas četras vietas ir aizņemtas.",
          "Bezmaksas istabas ir pieejamas visiem; istabām ar zelta monētu dalības maksu vajag kontu.",
          "Pie tiešsaistes galda vari reaģēt ar emocijzīmi vai uzlīmi, uzdāvināt citam spēlētājam dāvanu un, nospiežot uz spēlētāja attēla, atvērt kartīti ar komandu, trofejām, līgas līmeni un uzvarām."
        ]
      },
      {
        heading: "Draugi un vēstules",
        paragraphs: [
          "Uzaicini spēlētāju draugos: ieraksti precīzu vārdu vai nospied uz spēlētāja attēla un atver kartīti. Tavā sarakstā redzams, kurš ir tiešsaistē un kurā spēlē. Ja draugs gaida pie galda ar brīvu vietu, tur nokļūsti ar vienu pogas spiedienu; ja ir dalības maksa, vispirms to redzi.",
          "Kamēr tava istaba gaida spēlētājus, ar vienu pogas spiedienu vari pasaukt draugu vai jebkuram nosūtīt saiti; tas der arī privātai istabai. Saite ved tieši uz vietu pie galda, un bezmaksas istabā konts nav vajadzīgs.",
          `Drauga saiti spēle atceras ${inviteDays} dienas, tāpēc vispirms var paspēlēt un kontu izveidot vēlāk. Līdz ar kontu abi kļūst par draugiem, un jauno spēlētāju gaida dāvana ar zelta monētām; kad nospēlēts pietiekami daudz spēļu, katru no abiem gaida vēl viena. Par ${hostSteps.title}, ${hostSteps.frame} un ${hostSteps.trophy} uzaicinātiem draugiem, kas spēlē, saņem titulu, rāmi un trofeju, ko par monētām nevar nopirkt.`,
          `Raksti vēstules draugiem, savas komandas dalībniekiem un spēlētājiem, ar kuriem pēdējās ${meetingHours} stundās sēdēji pie viena galda. Pirmā vēstule spēlētājam, kuru satiki tikai pie galda, ir lūgums: tiklīdz tas ir pieņemts, varat rakstīt viens otram. Tu izvēlies, kas tev drīkst rakstīt: visi šie spēlētāji, tikai draugi vai neviens. Vēstule tiek glabāta ${keptDays} dienas, un ar vienu klikšķi to var iztulkot tavā valodā. Tu vari bloķēt spēlētāju vai ziņot administratoram par saraksti.`
        ]
      },
      {
        heading: "Teams",
        paragraphs: [
          `Komandā var apvienoties līdz ${TEAM_CONFIG.maxMembers} spēlētājiem, un tai ir savs nosaukums, ģerbonis, banka un čats. Piesakies komandai no saraksta vai ar tās līdera saiti — līderis izlemj, kas pievienojas. Ja uz pieteikumu neviens neatbild, tas beidzas pēc ${TEAM_CONFIG.requestDays} dienām. Tev vajadzīgs konts, un vienlaikus vari būt tikai vienā komandā.`,
          `Vari arī izveidot savu komandu par ${formatNumber("lv", TEAM_PRICE)} monētām. Tu izvēlies tās nosaukumu un saliec ģerboni no vairoga, raksta, figūras, divām krāsām un rāmja.`,
          "Dalībnieki iemaksā monētas bankā, un līderis tās izsniedz, piemēram, istabas dalības maksai. Visa komanda redz katru darījumu, un tas, ko iemaksā, paliek komandai.",
          `Komandas zālē stāv tās kristāls. Dalībnieki tajā iegulda monētas, tas aug līdz ${CRYSTAL.levels}. līmenim, un par katru dienu, kurā viņi spēlē, tas izmaksā monētas bankai — līdz ${formatNumber("lv", CRYSTAL.most)} dienā. Ieguldītais paliek kristālā. Līmeņos ${backLevels("lv")} katrs dalībnieks kā dāvanu saņem atpakaļ ${CRYSTAL_BACK.percent}% no tā, ko ieguldījis kopš iepriekšējā šāda līmeņa, un ģerbonis iegūst greznāku ietvaru. Ģerbonis ir redzams dalībnieka avatara malā pie katra galda.`,
          `Katrs līmenis no ${FIRST_BONUS_LEVEL}. līdz ${CRYSTAL.levels}. atver bonusu visiem dalībniekiem uz tik ilgu laiku, kamēr viņi ir komandā. Tos veikalā nepārdod: kauliņu mugurpuses no kristāla ar ģerboni, vārda plāksne, dzīvs rāmis, ģerbonis gaismā virs galda, sitiens, kristāla vārti, pa kuriem ienāc pie galda, kauliņi ar gaismu iekšpusē, uzvaras skats un noformējums visai spēlei. Pēdējais, Crystal Eye ${EYE_LEVEL}. līmenī, darbojas spēlē Domino Poker: reizi raundā tu atklāj vienu slēptu cita spēlētāja kauliņu, un tā vērtību redz tavas komandas dalībnieki pie galda. Noteikumi ir lapā par Teams.`
        ]
      },
      {
        heading: "Nedēļas līga",
        paragraphs: [
          `Reizi dienā, jebkurā laikā, tu izspēlē ${LEAGUE_CONFIG.rounds} raundus Domino Poker pret botiem. Visi tavā grupā, līdz ${LEAGUE_CONFIG.groupSize} spēlētājiem, saņem vienādus kauliņus, tāpēc rezultātus var salīdzināt.`,
          `Nedēļas punkti izšķir, vai pakāpies augstāk vai noslīdi zemāk. Ir desmit līmeņi, un katra zīme ir domino kauliņš, no ${LOWEST} līdz ${HIGHEST}. Nedēļas beigās lobijā gaida balva monētās, un katrā augstākā līmenī tā ir lielāka. Kas sasniedz ${HIGHEST}, patur trofeju, titulu un galda emblēmu, ko par monētām nevar nopirkt.`,
          "Ir vajadzīgs konts. Noteikumi ir lapā par Nedēļas līgu."
        ]
      },
      {
        heading: "Tops",
        paragraphs: [
          "Spēlētājus sarindo pēc uzvarēto tiešsaistes spēļu īpatsvara. Skaitās tikai spēles ar četriem reģistrētiem spēlētājiem.",
          `Cilnē Analyst spēlētājus sarindo pēc tā, cik maz punktu viņi zaudē raundā. Match Analyst izvērtē katru Domino Poker spēli tiešsaistes istabās un Nedēļas līgā, un solījums vai kauliņš, kas nebija labākais, maksā punktus. Vietai nepieciešami ${ANALYST_CONFIG.leastRounds} raundi nedēļā. Kam ir Match Analyst no veikala, tas šādas spēles izvērtējumu redz uzreiz, tiklīdz serveris to pabeidzis.`,
          `Cilnē Teams komandas ar vismaz ${TEAM_CONFIG.rankedMembers} dalībniekiem sarindo pēc to dalībnieku vidējā reitinga. Pirmdienas topa pirmajām trim komandām to nedēļu ap ģerboni ir lauru vainags.`
        ]
      },
      {
        heading: "Daily Pyramid",
        paragraphs: [
          "Mīkla vienam spēlētājam: noņem pa diviem brīviem kauliņiem, kas kopā dod 12, līdz piramīda ir tukša. Katru dienu visiem kauliņi ir izdalīti vienādi, un katru piramīdu var atrisināt.",
          "Dienas labākie ir vienā sarakstā. Trenēties vari ar jaunām piramīdām, cik vien gribi, arī bez konta."
        ]
      },
      {
        heading: "Ikdienas balvas",
        paragraphs: [
          `Pabeidz spēli, uzvarot vai zaudējot, un tavs konts saņem bezmaksas rata griezienu, līdz ${WHEEL_SPINS_A_DAY} dienā. Visas balvas ir zelta monētas, iespējas ir redzamas blakus ratam, un griezienu nekad nevar nopirkt.`,
          `Iestādi Domino koku vienreiz, par ${formatNumber("lv", PLANTED.price)} monētām, un katru dienu, kad pabeidz spēli, tajā izaug auglis ar monētām. Diena bez spēles neko neatņem, un tavu koku visi redz tavā spēlētāja kartītē.`,
          `Cilnē Mīklas katru dienu parādās trīs pozīcijas no spēles, visiem vienādas. Tu izvēlies, kuru kauliņu likt, un redzi, ko katrs kauliņš būtu devis un kāpēc. Atbildot uz visām trim, saņem ${formatNumber("lv", PUZZLE_COINS)} monētu neatkarīgi no tā, vai atbildes ir pareizas vai nepareizas. Pēc tam vari trenēties ar citām mīklām, cik vien gribi, bez monētām. Par ${PUZZLE_CONFIG.titleAt} pareizām atbildēm uz dienas mīklām piešķir titulu The Solver.`,
          "Tajā pašā logā ir dienas un nedēļas uzdevumi, un arī tie dod zelta monētas."
        ]
      },
      {
        part: "cup",
        heading: "Nedēļas izaicinājums",
        paragraphs: [
          "Izslēgšanas turnīrs reāllaikā katru sestdienu: no galdiem pa četriem līdz finālam. Finālisti sadala zelta monētu balvu fondu, un spēlētāji to var papildināt kā mecenāti."
        ]
      },
      {
        part: "classic",
        heading: "Classic Domino",
        paragraphs: [
          "Tajā pašā lobijā ir arī klasiskais domino ar botiem, atvērtām istabām un savu līderu tabulu."
        ]
      },
      {
        part: "fives",
        heading: "All Fives",
        paragraphs: [
          "Trešā spēle lobijā dod punktus jau raunda laikā: ja atvērto galu summa dalās ar pieciem, tikpat punktu saņem tas, kurš tikko lika kauliņu.",
          `Tu izvēlies, līdz cik punktiem spēlēt, no ${SHORTEST} līdz ${LONGEST}, pret botiem vai atvērtajās istabās. Arī All Fives ir sava līderu tabula.`
        ]
      },
      {
        heading: "Veikals un tavs izskats",
        paragraphs: [
          "Zelta monētas nopelna spēlējot un tērē veikalā: kauliņu materiālam un muguriņām, avatāra rāmjiem, tituliem, baneriem, emblēmām, tēmām un skaņām. Seifā soli pa solim izkal savus 28 kauliņus, bet katram gadalaikam ir sava kolekcija: iegūsti to visu, un visa spēle varēs ietērpties šajā gadalaikā — ar tā ainavu, krāsām un to, kas krīt no debesīm.",
          "Pārējie spēlētāji redz, ko tu nēsā, un arī boti nēsā lietas no veikala. Divas lietas maina ne tikai izskatu: The Sage iesaka gājienus, bet tā ceturtais līmenis Match Analyst izvērtē katru solījumu un katru kauliņu tavās pabeigtajās spēlēs; savukārt sitiens Lightning reizi spēlē atver vienu nejaušu pretinieka kauliņu."
        ]
      }
    ]
  }
};


export function getHome(locale: IndexedLocale): HomeContent {
  const home = HOME[locale];
  return { ...home, sections: home.sections.filter(inThisBuild) };
}


export function getHowToPlay(locale: IndexedLocale): HowToPlayContent {
  return HOW_TO_PLAY[locale];
}

/**
 * What stands before the rules on the public rules page: which game this is. An older
 * game has the same name (twenty tiles, poker hands), and a search engine answers with
 * that one unless the page says it is another.
 */
const RULES_INTRO: Record<IndexedLocale, readonly string[]> = {
  en: [
    "Domino Poker is a trick-taking game for four players. Each player is dealt seven tiles from a double-six set, bids from 0 to 7 tricks, and scores by how closely the tricks taken match the bid.",
    "It is not the older game of the same name, where two to four players hold five of twenty tiles, bet, and compare poker hands. There are no poker hands here: these are the rules of the trick-taking game you can play free in your browser on this site."
  ],
  lv: [
    "Domino Poker ir stiķu spēle četriem spēlētājiem. Katrs saņem septiņus kauliņus no dubultsešinieku komplekta, sola no 0 līdz 7 stiķiem un krāj punktus pēc tā, cik precīzi paņemtie stiķi atbilst solījumam.",
    "Tā nav senākā spēle ar tādu pašu nosaukumu, kurā diviem līdz četriem spēlētājiem ir pa pieciem no divdesmit kauliņiem, tiek izdarītas likmes un salīdzinātas pokera kombinācijas. Šeit pokera kombināciju nav: šie ir noteikumi stiķu spēlei, ko šajā vietnē vari spēlēt bez maksas pārlūkā."
  ]
};

export function getRulesIntro(locale: IndexedLocale): readonly string[] {
  return RULES_INTRO[locale];
}

export function getStrategy(locale: IndexedLocale): StrategyContent {
  return STRATEGY[locale];
}

export function getAbout(locale: IndexedLocale): AboutContent {
  const about = ABOUT[locale];
  return { ...about, facts: about.facts.filter(inThisBuild) };
}
