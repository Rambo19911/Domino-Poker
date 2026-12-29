import type { AppStrings, Locale } from "../i18n";
import type { Leader, Member } from "./model";
import type { TeamTexts } from "./texts";
import type { Team } from "./useTeam";

/** What each part of the screen of Teams is given. The coins of whoever plays are in `CoinsContext`, and who is online is on the social line. */
export interface PartProps<State> extends Pick<Team, "press" | "onWay"> {
  readonly state: State;
  readonly t: TeamTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly playClick: () => void;
}

/** Whoever is in a team. What the leader alone sees or does is told apart by `state.role`. */
export type InTeam = Member | Leader;
export type Mate = InTeam["members"][number];
