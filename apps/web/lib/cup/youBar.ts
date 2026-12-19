import { cup as shared } from "@domino-poker/shared";

import type { CupFormat } from "./format";
import type { CupModel } from "./model";
import type { OwnTable } from "./ownTable";
import { refusalText } from "./problemText";
import { stageName, stageRule } from "./stageText";
import type { CupTexts } from "./texts";

/**
 * The "what happens to me" bar: the words, the countdown and the one action for
 * the status the shared package gives. Pure, so every state is a test.
 */
export type YouAction = "login" | "register" | "store" | "withdraw" | "check-in" | "table";

export interface YouBar {
  /** `attention`: something to do now. `good`: in the cup. `out`: out of it. */
  readonly tone: "plain" | "attention" | "good" | "out";
  readonly title: string;
  readonly line: string;
  /** A running countdown, with what it counts to. */
  readonly countdown: { readonly until: number; readonly label: string } | null;
  /** A big fact beside the words: the table's number. */
  readonly fact: { readonly label: string; readonly value: string } | null;
  /** `quiet`: an action one rarely wants, drawn without weight. */
  readonly action: { readonly kind: YouAction; readonly label: string; readonly quiet: boolean } | null;
}

type Words = Pick<YouBar, "title" | "line"> & Partial<Omit<YouBar, "title" | "line">>;

const bar = (words: Words): YouBar => ({ tone: "plain", countdown: null, fact: null, action: null, ...words });

/** `table`: the viewer's own table as the live topics tell it, while the account plays. */
export function youBar(cup: CupModel, t: CupTexts, f: CupFormat, table: OwnTable | null = null): YouBar {
  const player = cup.player;
  const toStart = { until: cup.startsAt, label: t("branchStartsIn") };
  const pause = f.seconds(shared.CUP_CONFIG.gapMs);
  switch (player.code) {
    case "guest":
      return player.entriesOpen
        ? bar({
            title: t("youGuestTitle"),
            line: t("youGuestLine", { fee: cup.entryFee }),
            countdown: cup.phase === "check_in" ? toStart : null,
            action: { kind: "login", label: t("youGuestButton"), quiet: false }
          })
        : bar(afterEntries(cup, t));
    case "not_registered":
      return notRegistered(cup, player.register, t, f);
    case "registered":
      return bar({
        tone: "good",
        title: t("youRegisteredTitle"),
        line: t("youRegisteredLine", { when: f.instant(player.checkInOpensAt, "day") }),
        countdown: { until: player.checkInOpensAt, label: t("youCheckInOpensIn") },
        action: player.canWithdraw ? { kind: "withdraw", label: t("youWithdrawButton"), quiet: true } : null
      });
    case "check_in_open":
      return bar({
        tone: "attention",
        title: t("youCheckInTitle"),
        line: t("youCheckInLine", { time: f.instant(player.deadline, "time") }),
        countdown: { until: player.deadline, label: t("branchStartsIn") },
        action: { kind: "check-in", label: t("youCheckInButton"), quiet: false }
      });
    case "checked_in":
      return bar({
        tone: "good",
        title: t("youCheckedInTitle"),
        line: t("youCheckedInLine", { time: f.instant(player.startsAt, "time"), pause }),
        countdown: toStart
      });
    case "playing":
      if (table !== null) return atTable(player.stage, table, t, f);
      return bar({
        tone: "good",
        title: t("youPlayingTitle"),
        line: `${t("youPlayingLine", { stage: stageName(player.stage, t), table: player.tableNo })} ${stageRule(player.stage, t)}`,
        fact: { label: t("youTable"), value: String(player.tableNo) }
      });
    case "awaiting_table":
      return bar({ tone: "good", title: t("youAwaitingTitle"), line: t("youAwaitingLine", { pause }) });
    case "eliminated":
      return bar({
        tone: "out",
        title: t("youOutTitle"),
        line:
          player.stage === null
            ? t("youOutLineNoStage")
            : `${t("youOutStage", { stage: stageName(player.stage, t) })} ${t("youOutLineNoStage")}`
      });
    case "finalist":
      return finalist(cup, player.place, t, f);
    case "no_show":
      return bar({ tone: "out", title: t("youNoShowTitle"), line: t("youNoShowLine") });
    case "cancelled":
      return bar({
        title: t("youCancelledTitle"),
        line: player.feeHeld ? t("youCancelledRefundLine", { fee: cup.entryFee }) : t("youCancelledLine")
      });
  }
}

/** At the viewer's own table: before play, during it, and once it is done, before the stage is. */
function atTable(stage: shared.Stage, table: OwnTable, t: CupTexts, f: CupFormat): YouBar {
  const where = { stage: stageName(stage, t), table: table.tableNo };
  const fact = { label: t("youTable"), value: String(table.tableNo) };
  if (table.state === "done" && table.fate !== null) {
    switch (table.fate) {
      case "through":
        return bar({
          tone: "good",
          title: t("youThroughTitle"),
          line: t("youThroughLine", { stage: table.next === null ? "" : stageName(table.next, t) })
        });
      case "race": {
        const race = table.race;
        const line = race === null ? "" : t("youRaceLine", { place: f.place(race.place), count: race.lucky });
        const wait = race !== null && race.live > 0 ? ` ${t("youRaceWait")}` : "";
        return bar({ tone: "good", title: t("youRaceTitle"), line: `${line}${wait}`.trim(), fact });
      }
      case "out":
        return bar({ tone: "out", title: t("youOutTitle"), line: t("youOutLineNoStage") });
    }
  }
  if (table.state === "wait") {
    return bar({
      tone: "good",
      title: t("youPlayingTitle"),
      line: t("youTableWaitLine", where),
      countdown: table.startsAt === null ? null : { until: table.startsAt, label: t("youPlayStartsIn") },
      fact
    });
  }
  const after = table.autopilot ? t("youTableAutopilot") : stageRule(stage, t);
  return bar({
    tone: "good",
    title: t("youPlayingTitle"),
    line: `${t("youTablePlayLine", { ...where, round: table.round, rounds: table.rounds })} ${after}`,
    fact
  });
}

/** For one who holds no place, once no place can be had. */
function afterEntries(cup: CupModel, t: CupTexts): Words {
  if (cup.phase === "cancelled") {
    return { title: t("youCancelledTitle"), line: t("youCancelledLine") };
  }
  return cup.phase === "finished"
    ? { title: t("youOverTitle"), line: t("youOverLine") }
    : { title: t("youClosedTitle"), line: t("youClosedLine") };
}

function notRegistered(cup: CupModel, offer: shared.RegisterOffer, t: CupTexts, f: CupFormat): YouBar {
  const register = { kind: "register", label: t("youRegisterButton", { fee: cup.entryFee }), quiet: false } as const;
  if (offer.allowed) {
    return offer.checkedInAtOnce
      ? bar({
          title: t("youLateTitle"),
          line: t("youLateLine", { time: f.instant(cup.startsAt, "time") }),
          countdown: { until: cup.startsAt, label: t("branchStartsIn") },
          action: register
        })
      : bar({ title: t("youNotInTitle"), line: t("youNotInLine", { fee: cup.entryFee }), action: register });
  }
  if (offer.reason === "CUP_INSUFFICIENT_COINS") {
    return bar({
      title: t("youCoinsTitle", { missing: offer.missingCoins }),
      line: t("youCoinsLine", { fee: cup.entryFee, balance: cup.balance ?? 0 }),
      action: { kind: "store", label: t("youStoreButton"), quiet: false }
    });
  }
  if (offer.reason === "CUP_REGISTRATION_CLOSED") {
    return bar(afterEntries(cup, t));
  }
  return bar({ title: t("youRefusedTitle"), line: refusalText(offer.reason, cup, t) });
}

function finalist(cup: CupModel, place: number | null, t: CupTexts, f: CupFormat): YouBar {
  const prize = place === null ? undefined : cup.prizes.find((entry) => entry.place === place);
  if (place === null || prize === undefined) {
    return bar({ tone: "good", title: t("youFinalistTitle"), line: t("stageFinal4") });
  }
  return bar({
    tone: "good",
    title: t("youFinalTitle", { place: f.place(place) }),
    line: t("youFinalLine", { prize: prize.amount })
  });
}

/**
 * While the account's own table is live here and not on the screen, the bar's
 * one action leads to it: in every stage, the final too, whatever the bar says.
 */
export function withTableAction(bar: YouBar, canGo: boolean, t: CupTexts): YouBar {
  return canGo ? { ...bar, action: { kind: "table", label: t("ttGoToTable"), quiet: false } } : bar;
}
