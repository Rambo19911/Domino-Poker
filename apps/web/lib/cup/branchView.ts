import type { CupFormat } from "./format";
import type { CupModel } from "./model";
import type { CupTexts } from "./texts";

/**
 * What the cup's branch on the wheel shows: the next thing that matters to the
 * one who looks. A label above, and under it a running countdown or a word.
 */
export interface BranchView {
  readonly label: string | null;
  readonly value: { readonly kind: "countdown"; readonly until: number } | { readonly kind: "text"; readonly text: string };
  /** The pulsing dot: something is happening now. */
  readonly live: boolean;
  /** The branch as a screen reader says it. A countdown is not read out second by second. */
  readonly spoken: string;
}

export function branchView(cup: CupModel, t: CupTexts, f: CupFormat): BranchView {
  const title = t("title");
  const word = (text: string, live: boolean, label: string | null = null): BranchView => ({
    label,
    value: { kind: "text", text },
    live,
    spoken: label === null ? `${title}. ${text}` : `${title}. ${text}. ${label}`
  });
  switch (cup.phase) {
    case "cancelled":
      return word(t("branchCancelled"), false);
    case "finished":
      return word(t("branchFinished"), false);
    case "starting":
      return word(t("branchStarting"), true);
    case "running":
      return cup.player.code === "playing"
        ? word(t("branchYourTable"), true, t("branchTable", { table: cup.player.tableNo }))
        : word(t("branchLive"), true);
    case "check_in":
    case "registration":
      return counting(cup, t, f);
  }
}

function counting(cup: CupModel, t: CupTexts, f: CupFormat): BranchView {
  const title = t("title");
  const starts = `${title}. ${t("branchStarts", { when: f.instant(cup.startsAt, "full") })}`;
  if (cup.player.code === "check_in_open") {
    const label = t("branchCheckInOpen");
    return { label, value: { kind: "countdown", until: cup.player.deadline }, live: true, spoken: `${title}. ${label}` };
  }
  if (cup.player.code === "registered") {
    return {
      label: t("branchCheckInIn"),
      value: { kind: "countdown", until: cup.player.checkInOpensAt },
      live: false,
      spoken: starts
    };
  }
  return {
    label: cup.phase === "check_in" ? t("branchStartsIn") : f.instant(cup.startsAt, "short"),
    value: { kind: "countdown", until: cup.startsAt },
    live: false,
    spoken: starts
  };
}
