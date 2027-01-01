import { TRUMPS } from "@domino-poker/core";
import { FIVES_CONFIG } from "@domino-poker/core/classic";
import { ANALYST_CONFIG, CRYSTAL_BACK, CRYSTAL_BONUSES, CRYSTAL_LEVELS, FRIENDS_CONFIG, INVITE_COINS, LETTERS_CONFIG, league, PUZZLE_COINS, PUZZLE_CONFIG, PYRAMID_CLEAR_COINS, TEAM_CONFIG, TEAM_PRICE, TREE_STEPS, WHEEL_SPINS_A_DAY } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_DOCUMENTS } from "../lib/publicDocuments";
import { existsSync, readFileSync } from "node:fs";

import {
  getAbout,
  getHome,
  getHowToPlay,
  getRulesIntro,
  getScreenshots,
  getStrategy
} from "../lib/publicContent";
import { getPublicChrome } from "../lib/publicNav";
import { SCREENSHOT_FILES, SCREENSHOT_WIDTHS } from "../lib/publicScreenshots";
import { PUBLIC_PAGES } from "../lib/publicPages";
import { GITHUB_REPO_URL, INDEXED_LOCALES } from "../lib/site";
import { formatList, formatNumber } from "../lib/text/format";

/** Visas satura virknes vienā plūsmā — ērti kopīgām pārbaudēm. */
function allStrings(locale: (typeof INDEXED_LOCALES)[number]): string[] {
  const howTo = getHowToPlay(locale);
  const strategy = getStrategy(locale);
  const about = getAbout(locale);
  const home = getHome(locale);
  const chrome = getPublicChrome(locale);
  return [
    howTo.intro,
    howTo.fullRulesNote,
    ...getRulesIntro(locale),
    ...howTo.steps.flatMap((step) => [step.title, step.body]),
    strategy.intro,
    strategy.disclaimer,
    ...strategy.sections.flatMap((section) => [section.heading, ...section.paragraphs]),
    about.intro,
    ...about.coinsNotes,
    ...about.facts.flatMap((fact) => [fact.label, fact.value]),
    home.intro,
    home.galleryHeading,
    home.watchVideo,
    ...home.sections.flatMap((section) => [section.heading, ...section.paragraphs]),
    ...getScreenshots(locale).flatMap((image) => [image.alt, image.caption]),
    chrome.navLabel,
    chrome.playCta,
    chrome.otherLanguageName,
    chrome.footerNote,
    chrome.contentsLabel,
    chrome.rulesSinglePlayer,
    chrome.rulesMultiplayer,
    ...PUBLIC_PAGES.map((page) => chrome.nav[page])
  ];
}

// Formulējumi, kas šim projektam būtu NEPATIESI. Pamatots ar koda auditu:
// monētas nav nopērkamas un nav izmaksājamas (`apps/server/src/storage/CoinStore.ts`
// virsrakstu kopa nesatur pirkuma iemeslu), maksājumu integrācijas nav, abonementu nav,
// un grūtības ir tieši trīs: Medium/Hard/Epic (`apps/web/lib/bot/difficulty.ts`).
//
// Frāzes ir apzināti tādas, kas var parādīties TIKAI apgalvojumā, ne noliegumā.
// Atsevišķi VĀRDI šeit neder: patiess noliegums “no subscriptions” satur “subscription”,
// un “nav abonementu” satur “abonement”. Tāpēc sarakstā ir tikai iegādes darbības vārdu
// savienojumi, kas noliegumā negrammatiski neparādās.
const FORBIDDEN = [
  "buy coins",
  "buy gold",
  "purchase coins",
  "coin pack",
  "cash out",
  "cashout",
  "top up your balance",
  "in-app purchase",
  "monthly subscription",
  "subscription required",
  "guaranteed win",
  "easy difficulty",
  "nopirkt monētas",
  "pirkt monētas",
  "pirkt zeltu",
  "monētu paka",
  "abonementa maksa",
  "maksas abonements",
  "garantēta uzvara",
  "izmaksa uz kontu"
];

function findForbidden(text: string): string[] {
  const lowered = text.toLowerCase();
  return FORBIDDEN.filter((phrase) => lowered.includes(phrase));
}

describe("publiskā satura sargs", () => {
  it("aizliegto frāžu meklētājs tiešām nostrādā", () => {
    // Bez šī tests varētu būt tukšs: ja meklētājs būtu salauzts, viss izskatītos tīrs.
    // Apgalvojumi JĀNOĶER (frāzes var pārklāties, tāpēc pārbaudām iekļaušanu).
    const badEn = findForbidden("You can buy coins with a Monthly Subscription.");
    expect(badEn).toContain("buy coins");
    expect(badEn).toContain("monthly subscription");

    const badLv = findForbidden("Vari nopirkt monētas, samaksājot par maksas abonements.");
    expect(badLv).toContain("nopirkt monētas");
    expect(badLv).toContain("maksas abonements");
    // Patiesi NOLIEGUMI nedrīkst trāpīt sargā — tieši tie satur bīstamos vārdus.
    expect(findForbidden("Free — no purchases, no subscriptions, no advertising")).toEqual([]);
    expect(findForbidden("Bez maksas — nav pirkumu, nav abonementu, nav reklāmu")).toEqual([]);
    expect(findForbidden("Nekas no šī negarantē uzvaru.")).toEqual([]);
    expect(findForbidden("Tās nevar nopirkt, nevar izmaksāt.")).toEqual([]);
  });

  for (const locale of INDEXED_LOCALES) {
    it(`${locale}: nesatur nevienu nepatiesu monetizācijas apgalvojumu`, () => {
      for (const text of allStrings(locale)) {
        expect(findForbidden(text), text).toEqual([]);
      }
    });

    it(`${locale}: neviena satura virkne nav tukša`, () => {
      for (const text of allStrings(locale)) {
        expect(text.trim().length).toBeGreaterThan(0);
      }
    });
  }

  it("arī lapu metadati neapgalvo neko nepatiesu", () => {
    // Plāna 7.3 prasība attiecas uz JEBKURU apgalvojumu, tāpēc sargs sedz arī
    // `publicDocuments.ts` nosaukumus un aprakstus, ne tikai lapu pamattekstu.
    for (const doc of PUBLIC_DOCUMENTS) {
      for (const text of [doc.title, doc.description, doc.heading]) {
        expect(findForbidden(text), text).toEqual([]);
      }
    }
  });
});

describe("trumpju definīcija atbilst dzinējam", () => {
  const trumpList = TRUMPS.map((tile) => `${tile.side1}-${tile.side2}`).join(", ");

  it("dzinējā ir trumpis BEZ vieninieka, tāpēc 'katrs kauliņš ar 1' nav pilna definīcija", () => {
    // Šis ir viss testa iemesls: `0-0` ir trumpis, kurā vieninieka nav. Teksts, kas
    // saka tikai “katrs kauliņš, kurā ir viens”, klusi noklusē vienu — un stiprāko —
    // trumpi, un ir pretrunā ar blakus uzskaitītajiem astoņiem.
    const withoutOne = TRUMPS.filter((tile) => tile.side1 !== 1 && tile.side2 !== 1);
    expect(withoutOne.length).toBeGreaterThan(0);
  });

  for (const locale of INDEXED_LOCALES) {
    it(`${locale}: satur pilnu trumpju sarakstu dzinēja secībā`, () => {
      expect(allStrings(locale).join(" ")).toContain(trumpList);
    });

    it(`${locale}: katra trumpju definīcija nosauc arī 0-0`, () => {
      // Jebkurš teikums, kas trumpjus skaidro caur vieninieku, nedrīkst noklusēt 0-0.
      const definitions = allStrings(locale).filter(
        (text) => text.includes("containing a 1") || text.includes("kurā ir viens")
      );
      expect(definitions.length).toBeGreaterThan(0);
      for (const text of definitions) {
        expect(text, text).toContain("0-0");
      }
    });
  }
});

describe("How to play", () => {
  it("abās valodās ir vienāds soļu skaits", () => {
    const [first, second] = INDEXED_LOCALES;
    expect(getHowToPlay(second).steps).toHaveLength(getHowToPlay(first).steps.length);
  });

  it("ir īsa pamācība, nevis pilno noteikumu dublikāts", () => {
    for (const locale of INDEXED_LOCALES) {
      const howTo = getHowToPlay(locale);
      expect(howTo.steps.length).toBeGreaterThanOrEqual(4);
      expect(howTo.steps.length).toBeLessThanOrEqual(8);
      // Katram solim jābūt īsam: pamācība nedrīkst izaugt par otru noteikumu kopiju.
      for (const step of howTo.steps) {
        expect(step.body.length, step.title).toBeLessThan(400);
      }
    }
  });

  it("norāda uz pilnajiem noteikumiem", () => {
    for (const locale of INDEXED_LOCALES) {
      expect(getHowToPlay(locale).fullRulesNote.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("Sākumlapa un čaula", () => {
  it("abās valodās ir vienāds sākumlapas sekciju skaits", () => {
    const [first, second] = INDEXED_LOCALES;
    expect(getHome(second).sections).toHaveLength(getHome(first).sections.length);
  });

  it("navigācijā ir etiķete katrai publiskajai lapai", () => {
    for (const locale of INDEXED_LOCALES) {
      const chrome = getPublicChrome(locale);
      for (const page of PUBLIC_PAGES) {
        expect(chrome.nav[page].trim().length, `${locale}:${page}`).toBeGreaterThan(0);
      }
      // Etiķetēm jābūt atšķirīgām, citādi navigācija nav lasāma.
      const labels = PUBLIC_PAGES.map((page) => chrome.nav[page]);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it("valodas pārslēgs norāda uz OTRU valodu, ne uz sevi", () => {
    // `otherLanguageName` ir etiķete, ko rāda ŠAJĀ valodā, tāpēc tā nedrīkst sakrist.
    expect(getPublicChrome("en").otherLanguageName).not.toBe(
      getPublicChrome("lv").otherLanguageName
    );
  });
});

describe("Ekrānattēli", () => {
  it("abās valodās ir 2–6 attēli ar vienādu kopu", () => {
    const [first, second] = INDEXED_LOCALES;
    const a = getScreenshots(first);
    const b = getScreenshots(second);
    expect(a.length).toBeGreaterThanOrEqual(2);
    expect(a.length).toBeLessThanOrEqual(6);
    expect(b).toHaveLength(a.length);
    expect(b.map((i) => i.slug)).toEqual(a.map((i) => i.slug));
  });

  it("katram attēlam ir jēgpilns alt, kas NEDUBLĒ redzamo parakstu", () => {
    for (const locale of INDEXED_LOCALES) {
      for (const image of getScreenshots(locale)) {
        // Tukšs `alt` ir tikai dekoratīviem attēliem; šie nes informāciju.
        expect(image.alt.trim().length, `${locale}:${image.slug}`).toBeGreaterThan(20);
        expect(image.caption.trim().length, `${locale}:${image.slug}`).toBeGreaterThan(20);
        expect(image.alt, `${locale}:${image.slug}`).not.toBe(image.caption);
      }
    }
  });

  it("the site declares the screenshots of the home page, and one each of the hall of a team, of the league's window and of the Classic Domino, the Daily Pyramid and the All Fives table", () => {
    expect(Object.keys(SCREENSHOT_FILES)).toEqual(["lobby", "bidding", "trick", "bosses", "store", "gifts", "teams", "league", "classicTable", "pyramidTable", "fivesTable"]);
    expect(getScreenshots("en").map((image) => image.slug)).toEqual([
      SCREENSHOT_FILES.lobby.slug,
      SCREENSHOT_FILES.bidding.slug,
      SCREENSHOT_FILES.trick.slug,
      SCREENSHOT_FILES.bosses.slug,
      SCREENSHOT_FILES.store.slug,
      SCREENSHOT_FILES.gifts.slug
    ]);
    expect([...SCREENSHOT_WIDTHS]).toEqual([800, 1440]);
  });

  it("visi atsauktie faili tiešām eksistē public/images mapē", () => {
    // Bez šī trūkstošs attēls parādītos tikai produkcijā kā salauzta bilde.
    for (const image of Object.values(SCREENSHOT_FILES)) {
      for (const width of SCREENSHOT_WIDTHS) {
        const path = new URL(
          `../public/images/${image.slug}-${width}.webp`,
          import.meta.url
        );
        expect(existsSync(path), `${image.slug}-${width}.webp`).toBe(true);
      }
    }
  });

  it("norādītie izmēri atbilst REĀLAJIEM failiem, nevis konstantei", () => {
    // `width`/`height` novērš izkārtojuma lēkāšanu (CLS) tikai tad, ja tie ir patiesi.
    // Tāpēc izmēri tiek nolasīti no pašu WebP failu galvenēm: ja kāds pārģenerē attēlus
    // citā izmērā un aizmirst atjaunot konstantes, šis tests krīt.
    // Every declared screenshot, whichever page shows it.
    for (const image of Object.values(SCREENSHOT_FILES)) {
      const declaredRatio = image.width / image.height;

      for (const variant of SCREENSHOT_WIDTHS) {
        const path = new URL(`../public/images/${image.slug}-${variant}.webp`, import.meta.url);
        const bytes = readFileSync(path);
        const label = `${image.slug}-${variant}`;

        expect(bytes.toString("ascii", 0, 4), label).toBe("RIFF");
        expect(bytes.toString("ascii", 8, 12), label).toBe("WEBP");
        // Nolasīšanas nobīdes ir derīgas tikai VP8 (lossy) blokam, tāpēc to pārbauda.
        expect(bytes.toString("ascii", 12, 16), label).toBe("VP8 ");

        // VP8 kadra galvene: 14 bitu platums 26. baitā, augstums 28. baitā.
        const width = bytes.readUInt16LE(26) & 0x3fff;
        const height = bytes.readUInt16LE(28) & 0x3fff;
        expect(width, `${label} platums`).toBe(variant);
        // Abiem variantiem jāsaglabā tā pati proporcija, ko deklarē `width`/`height`.
        expect(Math.abs(width / height - declaredRatio), `${label} proporcija`).toBeLessThan(0.01);

        if (variant === image.width) {
          expect(height, `${label} augstums`).toBe(image.height);
        }
      }
    }
  });
});

describe("Stratēģija", () => {
  it("abās valodās ir vienāds sekciju skaits", () => {
    const [first, second] = INDEXED_LOCALES;
    expect(getStrategy(second).sections).toHaveLength(getStrategy(first).sections.length);
  });

  it("katrai sekcijai ir virsraksts un vismaz viena rindkopa", () => {
    for (const locale of INDEXED_LOCALES) {
      const strategy = getStrategy(locale);
      expect(strategy.sections.length).toBeGreaterThan(0);
      for (const section of strategy.sections) {
        expect(section.heading.trim().length).toBeGreaterThan(0);
        expect(section.paragraphs.length, section.heading).toBeGreaterThan(0);
      }
    }
  });

  it("satur skaidru atrunu, ka uzvara netiek solīta", () => {
    for (const locale of INDEXED_LOCALES) {
      expect(getStrategy(locale).disclaimer.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("About", () => {
  it("abās valodās ir vienāds faktu skaits", () => {
    const [first, second] = INDEXED_LOCALES;
    expect(getAbout(second).facts).toHaveLength(getAbout(first).facts.length);
  });

  it("satur projekta pamatfaktus", () => {
    for (const locale of INDEXED_LOCALES) {
      const values = getAbout(locale).facts.map((fact) => fact.value);
      expect(values).toContain("Rihards Laškovs");
      expect(values).toContain("Apache-2.0");
      // URL nāk no `site.ts`, nevis no otras kopijas šajā failā.
      expect(values).toContain(GITHUB_REPO_URL);
    }
  });

  it("nosauc visas trīs reālās grūtības un neizdomā ceturto", () => {
    for (const locale of INDEXED_LOCALES) {
      const text = getAbout(locale)
        .facts.map((fact) => fact.value)
        .join(" ");
      expect(text).toContain("Medium");
      expect(text).toContain("Hard");
      expect(text).toContain("Epic");
    }
  });

  it("skaidri pasaka, ka monētām nav reālas naudas vērtības", () => {
    expect(getAbout("en").coinsNotes.join(" ")).toContain("no real-world value");
    expect(getAbout("lv").coinsNotes.join(" ")).toContain("nav reālas naudas vērtības");
  });

  it("says what coins are in paragraphs a reader gets through: in no language is one longer than 1200 signs", () => {
    for (const locale of INDEXED_LOCALES) {
      for (const paragraph of getAbout(locale).coinsNotes) expect(paragraph.length, `${locale}: ${paragraph.slice(0, 40)}`).toBeLessThan(1200);
    }
  });

  it("tells of the Daily Pyramid, and how many coins it pays, in both languages", () => {
    const coins = new RegExp(`${PYRAMID_CLEAR_COINS / 1000}[,.\\s]?000`, "u");
    for (const locale of INDEXED_LOCALES) {
      expect(getAbout(locale).coinsNotes.join(" "), locale).toMatch(coins);
      expect(getAbout(locale).facts.map(({ value }) => value).join(), locale).toContain("Daily Pyramid");
      expect(getHome(locale).sections.map(({ heading }) => heading), locale).toContain("Daily Pyramid");
    }
  });

  it("tells of the free spins, how many there are a day, and that a spin can not be bought", () => {
    const said = {
      en: { heading: "Daily Rewards", spins: `up to ${WHEEL_SPINS_A_DAY} a day`, notSold: "a spin can never be bought" },
      lv: { heading: "Ikdienas balvas", spins: `līdz ${WHEEL_SPINS_A_DAY} dienā`, notSold: "griezienu nekad nevar nopirkt" }
    };
    for (const locale of INDEXED_LOCALES) {
      const { heading, spins, notSold } = said[locale];
      const home = getHome(locale).sections.find((section) => section.heading === heading)?.paragraphs.join(" ");
      for (const text of [getAbout(locale).coinsNotes.join(" "), home]) {
        expect(text, locale).toContain(spins);
        expect(text, locale).toContain(notSold);
      }
    }
  });

  it("tells of the Domino Tree by the shared amounts, that a day without a game takes nothing away, and that it is never sold back", () => {
    const said = {
      en: { heading: "Daily Rewards", name: "Domino Tree", noLoss: "A day without a game takes nothing away", notSold: "a tree is never sold back" },
      lv: { heading: "Ikdienas balvas", name: "Domino koku", noLoss: "Diena bez spēles neko neatņem", notSold: "koku nekad nevar pārdot atpakaļ" }
    };
    const [first, last] = [TREE_STEPS[0]!, TREE_STEPS.at(-1)!];
    for (const locale of INDEXED_LOCALES) {
      const { heading, name, noLoss, notSold } = said[locale];
      const coinsNote = getAbout(locale).coinsNotes.join(" ");
      for (const amount of [first.price, first.fruit, last.fruit, last.days]) {
        expect(coinsNote, locale).toContain(formatNumber(locale, amount));
      }
      expect(coinsNote, locale).toContain(notSold);
      const home = getHome(locale).sections.find((section) => section.heading === heading)?.paragraphs.join(" ");
      expect(home, locale).toContain(formatNumber(locale, first.price));
      for (const text of [coinsNote, home]) {
        expect(text, locale).toContain(name);
        expect(text, locale).toContain(noLoss);
      }
    }
  });
});

describe("Friends on the public pages", () => {
  const said = {
    en: { name: "Friends and letters", gifts: "gift", noAccount: "needs no account", letter: "letter", account: "write letters" },
    lv: { name: "Draugi un vēstules", gifts: "dāvan", noAccount: "konts nav vajadzīgs", letter: "vēstul", account: "rakstītu vēstules" }
  };

  it("are told of in both languages: for how long a link is remembered, that a free room needs no account, and what coins cannot buy", () => {
    for (const locale of INDEXED_LOCALES) {
      const { name, gifts, noAccount } = said[locale];
      const home = getHome(locale).sections.find(({ heading }) => heading === name)?.paragraphs.join(" ");
      const { inviteDays, hostSteps } = FRIENDS_CONFIG;
      for (const words of [gifts, noAccount, `${inviteDays}`, `${hostSteps.title}, ${hostSteps.frame} `, `${hostSteps.trophy}`]) expect(home, locale).toContain(words);
      expect(getAbout(locale).facts.map(({ label }) => label), locale).toContain(name);
    }
  });

  it("have letters: to whom one can write, for how long a letter is kept, and that they want an account", () => {
    const { meetingHours, keptDays } = LETTERS_CONFIG;
    for (const locale of INDEXED_LOCALES) {
      const { name, letter, account } = said[locale];
      const home = getHome(locale);
      const told = home.sections.find(({ heading }) => heading === name)?.paragraphs.find((paragraph) => paragraph.includes(`${keptDays}`) && paragraph.includes(letter));
      expect(told, locale).toContain(`${meetingHours}`);
      expect(getAbout(locale).facts.find(({ label }) => label === name)?.value, locale).toContain(letter);
      expect(getHowToPlay(locale).steps.map(({ body }) => body).join(" "), locale).toContain(account);
    }
  });

  it("bring coins by the shared amounts, as gifts one opens", () => {
    for (const locale of INDEXED_LOCALES) {
      const coinsNote = getAbout(locale).coinsNotes.join(" ");
      for (const amount of Object.values(INVITE_COINS)) expect(coinsNote, locale).toContain(formatNumber(locale, amount));
      expect(coinsNote, locale).toContain(said[locale].gifts);
    }
  });
});

describe("Teams on the public pages", () => {
  const said = {
    en: { after: "Friends and letters", members: "10 players", bank: "bank", stays: "stays with the team", ends: "ends after 7 days", online: "Multiplayer", card: "with their team, trophies", account: "be in a team", crest: "crest of their team", crystal: "crystal", stay: "What is invested stays in the crystal", atTables: "at every table", later: /league|rating|letter|soon/iu },
    lv: { after: "Draugi un vēstules", members: "10 spēlētāji", bank: "bank", stays: "paliek komandai", ends: "pēc 7 dienām", online: "Daudzspēlētāju režīms", card: "komandu, trofejām", account: "būtu komandā", crest: "komandas ģerboni", crystal: "kristāl", stay: "Ieguldītais paliek kristālā", atTables: "pie katra galda", later: /līg[aāu]|reiting|vēstul|drīzumā/iu }
  };

  it("are told of in both languages, after Friends: how many are in one, what it costs, how one gets in, and whose the coins of the bank are", () => {
    const { maxMembers, requestDays } = TEAM_CONFIG;
    for (const locale of INDEXED_LOCALES) {
      const { after, members, bank, stays, ends, later } = said[locale];
      expect([members, ends].join(), locale).toMatch(new RegExp(`${maxMembers}.*${requestDays}`, "u"));
      const { sections } = getHome(locale);
      const headings = sections.map(({ heading }) => heading);
      expect(headings.indexOf("Teams"), locale).toBe(headings.indexOf(after) + 1);
      const home = sections.find(({ heading }) => heading === "Teams")!.paragraphs.join(" ");
      for (const words of [members, formatNumber(locale, TEAM_PRICE), ends, bank, stays]) expect(home, locale).toContain(words);
      const fact = getAbout(locale).facts.find(({ label }) => label === "Teams")?.value;
      for (const words of [members, bank]) expect(fact, locale).toContain(words);
      // What this release does not have is not told.
      expect(`${home} ${fact}`, locale).not.toMatch(later);
    }
  });

  it("have a crystal: how far it grows, what it pays at most, that what is invested stays in it, what comes back, and where the crest is seen", () => {
    const most = Math.max(...CRYSTAL_LEVELS.map(({ income }) => income));
    for (const locale of INDEXED_LOCALES) {
      const { crystal, stay, atTables } = said[locale];
      const home = getHome(locale).sections.find(({ heading }) => heading === "Teams")!.paragraphs.find((paragraph) => paragraph.includes(stay))!;
      for (const words of [crystal, `${CRYSTAL_LEVELS.length}`, formatNumber(locale, most), stay, formatList(locale, CRYSTAL_BACK.levels.map(String), "conjunction"), `${CRYSTAL_BACK.percent}%`, atTables]) expect(home, locale).toContain(words);
      expect(getAbout(locale).facts.find(({ label }) => label === "Teams")?.value, locale).toContain(crystal);
    }
  });

  it("have ten bonuses: from which level on, that no shop sells them, and what the one that acts in the game does and whom it shows a tile", () => {
    const words = {
      en: { bonus: "opens a bonus for all members", notSold: "not sold in the Store", eye: /Crystal Eye opens one hidden tile of another player each round, for the team alone\./u, opensAt: /Crystal Eye(?:, which the crystal opens)? at level 30/u, acts: /one hidden tile of another player.*the members of (?:the|your) team at the table see its value/u, notOnly: "Two things from the Store act during a game." },
      lv: { bonus: "atver bonusu visiem dalībniekiem", notSold: "veikalā nepārdod", eye: /Crystal Eye dalībnieks katrā raundā atklāj vienu slēptu cita spēlētāja kauliņu, un tā vērtību redz tikai komanda\./u, opensAt: /Crystal Eye,?(?: ko kristāls atver)? 30\. līmenī/u, acts: /vienu slēptu cita spēlētāja kauliņu.*tā vērtību redz (?:tavas )?komandas dalībnieki pie galda/u, notOnly: "Divas lietas no veikala darbojas pašā spēlē." }
    };
    expect(CRYSTAL_BONUSES.find(({ kind }) => kind === "eye")!.level).toBe(30);
    for (const locale of INDEXED_LOCALES) {
      const { bonus, notSold, eye, opensAt, acts, notOnly } = words[locale];
      const home = getHome(locale).sections.find(({ heading }) => heading === "Teams")!.paragraphs.at(-1)!;
      const coins = getAbout(locale).coinsNotes.join(" ");
      for (const told of [home, coins]) {
        for (const said of [bonus, notSold, `${CRYSTAL_BONUSES[0]!.level}`]) expect(told, locale).toContain(said);
        expect(told, locale).toMatch(opensAt);
        expect(told, locale).toMatch(acts);
      }
      expect(getAbout(locale).facts.find(({ label }) => label === "Teams")?.value, locale).toMatch(/bonus/u);
      // Whoever learns the game hears of all that can act in it.
      const steps = getHowToPlay(locale).steps.map(({ body }) => body).join(" ");
      expect(steps, locale).toContain(notOnly);
      expect(steps, locale).toMatch(eye);
    }
  });

  it("are on a player's card, need an account, and are seen in the lobby", () => {
    for (const locale of INDEXED_LOCALES) {
      const { online, card, account, crest } = said[locale];
      expect(getHome(locale).sections.find(({ heading }) => heading === online)?.paragraphs.at(-1), locale).toContain(card);
      expect(getHowToPlay(locale).steps[0]?.body, locale).toContain(account);
      expect(getScreenshots(locale).find(({ slug }) => slug === SCREENSHOT_FILES.lobby.slug)?.alt, locale).toContain(crest);
    }
  });
});

describe("The weekly league on the public pages", () => {
  const said = {
    en: { heading: "Weekly League", fact: "League", rounds: "7 rounds", same: "the same tiles", levels: "ten levels", account: "need an account", howTo: "play in the Weekly League", card: "their team, trophies, league level", sign: "medal of the Weekly League", kept: "coins cannot buy", away: /rating|puzzle|letter|soon/iu },
    lv: { heading: "Nedēļas līga", fact: "Līga", rounds: "7 raundus", same: "vienādus kauliņus", levels: "desmit līmeņi", account: "vajadzīgs konts", howTo: "spēlētu Nedēļas līgā", card: "komandu, trofejām, līgas līmeni", sign: "Nedēļas līgas medaļa", kept: "par monētām nevar nopirkt", away: /reiting|mīkl|vēstul|drīzumā/iu }
  };
  const { rounds, groupSize } = league.LEAGUE_CONFIG;
  const [lowest, highest] = [league.LEAGUE_LEVELS[0]!.tile, league.LEAGUE_LEVELS.at(-1)!.tile];

  it("is told of in both languages, after Teams: how much one plays a day, that a group gets the same tiles, the levels, what stays, and that it needs an account", () => {
    expect(league.LEAGUE_LEVELS).toHaveLength(10);
    for (const locale of INDEXED_LOCALES) {
      const { heading, fact, rounds: played, same, levels, account, kept, away } = said[locale];
      expect(played, locale).toMatch(new RegExp(`^${rounds} `, "u"));
      const { sections } = getHome(locale);
      const headings = sections.map((section) => section.heading);
      expect(headings.indexOf(heading), locale).toBe(headings.indexOf("Teams") + 1);
      const home = sections.find((section) => section.heading === heading)!.paragraphs.join(" ");
      for (const words of [played, `${groupSize} `, same, levels, lowest, highest, kept, account]) expect(home, locale).toContain(words);
      expect(home, locale).not.toMatch(away);
      expect(getAbout(locale).facts.find(({ label }) => label === fact)?.value, locale).toContain(levels);
    }
  });

  it("is on a player's card, needs an account, and is seen in the lobby", () => {
    for (const locale of INDEXED_LOCALES) {
      const { howTo, card, sign } = said[locale];
      expect(getHome(locale).sections[2]?.paragraphs.at(-1), locale).toContain(card);
      expect(getHowToPlay(locale).steps[0]?.body, locale).toContain(howTo);
      expect(getScreenshots(locale).find(({ slug }) => slug === SCREENSHOT_FILES.lobby.slug)?.alt, locale).toContain(sign);
    }
  });
});

describe("The puzzles and the leaderboard on the public pages", () => {
  const said = {
    en: { daily: "Daily Rewards", board: "Leaderboard", after: "Weekly League", fact: "Daily puzzles", tab: "Puzzles", same: "the same for everybody", alike: "right or wrong", practice: "practise", laurel: "laurel", soon: /letter|soon/iu },
    lv: { daily: "Ikdienas balvas", board: "Tops", after: "Nedēļas līga", fact: "Dienas mīklas", tab: "Mīklas", same: "visiem vienād", alike: "pareizas vai nepareizas", practice: "trenēties", laurel: "lauru", soon: /vēstul|drīzumā/iu }
  };

  it("tell of the puzzles of the day: where they are, what they pay, the practice after them and the title", () => {
    expect(PUZZLE_CONFIG.aDay).toBe(3);
    for (const locale of INDEXED_LOCALES) {
      const { daily, fact, tab, same, alike, practice, soon } = said[locale];
      const home = getHome(locale).sections.find(({ heading }) => heading === daily)!.paragraphs.join(" ");
      for (const words of [tab, same, alike, practice, formatNumber(locale, PUZZLE_COINS), `${PUZZLE_CONFIG.titleAt} `, "The Solver"]) expect(home, locale).toContain(words);
      expect(home, locale).not.toMatch(soon);
      expect(getAbout(locale).facts.map(({ label }) => label), locale).toContain(fact);
    }
  });

  it("tell of the three tables, after the league: what the Analyst counts and how many rounds a place needs, and which teams wear a laurel", () => {
    for (const locale of INDEXED_LOCALES) {
      const { board, after, laurel, soon } = said[locale];
      const { sections } = getHome(locale);
      const headings = sections.map(({ heading }) => heading);
      expect(headings.indexOf(board), locale).toBe(headings.indexOf(after) + 1);
      const home = sections.find(({ heading }) => heading === board)!.paragraphs;
      expect(home, locale).toHaveLength(3);
      for (const words of ["Analyst", "Match Analyst", "Domino Poker", `${ANALYST_CONFIG.leastRounds} `]) expect(home[1], locale).toContain(words);
      for (const words of ["Teams", `${TEAM_CONFIG.rankedMembers} `, laurel]) expect(home[2], locale).toContain(words);
      expect(home.join(" "), locale).not.toMatch(soon);
      expect(getAbout(locale).facts.map(({ label }) => label), locale).toContain(board);
    }
  });
});

describe("All Fives on the home and About pages", () => {
  const said = {
    en: { fact: "Third game", scoring: "multiple of five", rooms: "open rooms", board: "leaderboard" },
    lv: { fact: "Trešā spēle", scoring: "dalās ar pieciem", rooms: "atvērtajās istabās", board: "līderu tabula" }
  };

  /** The two pages' texts in a build with these switches, which are read when the modules load. */
  async function build(classic: string, fives: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classic);
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fives);
    return import("../lib/publicContent");
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("are told in both languages: how it scores, the points a match can be played to, and where it is played", async () => {
    const content = await build("on", "on");
    const { min, max } = FIVES_CONFIG.target;
    for (const locale of INDEXED_LOCALES) {
      const { fact, scoring, rooms, board } = said[locale];
      const headings = content.getHome(locale).sections.map(({ heading }) => heading);
      expect(headings.indexOf("All Fives"), locale).toBe(headings.indexOf("Classic Domino") + 1);
      const home = content.getHome(locale).sections.find(({ heading }) => heading === "All Fives")?.paragraphs.join(" ");
      for (const words of [scoring, `${min}`, `${max}`, rooms, board]) expect(home, locale).toContain(words);
      const about = content.getAbout(locale).facts.find(({ label }) => label === fact)?.value;
      for (const words of ["All Fives", scoring]) expect(about, locale).toContain(words);
    }
  });

  it.each([
    ["without All Fives", "on", ""],
    ["with its switch but without Classic Domino", "", "on"]
  ])("are not told of in a build %s", async (_name, classic, fives) => {
    const content = await build(classic, fives);
    for (const locale of INDEXED_LOCALES) {
      expect(JSON.stringify([content.getHome(locale), content.getAbout(locale), content.getScreenshots(locale)]), locale).not.toContain("All Fives");
    }
  });
});
