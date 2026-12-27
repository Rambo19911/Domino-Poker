import { apiSwitch, apiSwitches, type Answer, type GameSwitch, type SwitchesView } from "@/lib/api";
import { refusalText } from "@/lib/update";

import { usedSince } from "./switchText";

export interface SwitchesState {
  /** What the server said last; `null`: nothing yet. */
  readonly view: SwitchesView | null;
  /** Why nothing can be switched now. */
  readonly trouble: string | null;
  /** The switch whose dialog is open, as it was when its button was pressed. */
  readonly asked: GameSwitch | null;
  /** The reason that is being written. */
  readonly note: string;
  readonly busy: boolean;
  /** Why the open dialog's button did not do its work. */
  readonly error: string | null;
}

export const NOTHING_KNOWN: SwitchesState = { view: null, trouble: null, asked: null, note: "", busy: false, error: null };

type SwitchesAnswer = Answer<SwitchesView>;

/** Kept as the reason: to switch on needs none from the admin, but the server asks for one. */
const ON_AGAIN = "Switched on again";

const AWAY = "The server does not answer, so nothing can be switched now. This page keeps asking.";
const NOT_SENT = "The server does not answer, so nothing was switched. Try again in a moment.";
const NOT_KNOWN = "The server did not answer, so it is not known whether this was done. This window tells it as soon as the server is back.";
const NOT_DONE = "The server is back, and this was not done. Press again.";

/** The second press of a double one would land on a dialog nobody has read. */
const TOO_SOON_MS = 500;

/** The page's state between the server's answers and the admin's presses; React only draws it. */
export class SwitchSession {
  private state = NOTHING_KNOWN;
  /** Questions are numbered, so that a slow answer never takes the place of a newer one. */
  private lastQuestion = 0;
  private lastAnswered = 0;
  private openedAt = 0;

  constructor(
    private readonly show: (state: SwitchesState) => void,
    private readonly signedOut: () => void
  ) {}

  /** Not while something is being switched: what the server said before the change could come after it. */
  readonly refresh = async (): Promise<void> => {
    if (!this.state.busy) await this.question(apiSwitches());
  };

  readonly open = (asked: GameSwitch): void => {
    this.openedAt = performance.now();
    this.set({ asked, note: "", error: null });
  };

  readonly write = (note: string): void => this.set({ note });

  readonly close = (): void => this.set({ asked: null });

  readonly confirm = async (): Promise<void> => {
    const { asked, note } = this.state;
    if (asked === null || performance.now() - this.openedAt < TOO_SOON_MS) return;
    this.set({ busy: true, error: null });
    // What is on the screen is some seconds old, and another panel may have been faster.
    const before = await this.question(apiSwitches());
    if (before.kind !== "view" || usedSince(asked, before.view) !== null) {
      this.set({ busy: false, error: whyNotSent(before) });
      return;
    }
    await this.question(apiSwitch({ key: asked.key, on: !asked.on, reason: asked.on ? note.trim() : ON_AGAIN }), (answer) => ({ busy: false, ...afterPress(answer) }));
  };

  private async question(asked: Promise<SwitchesAnswer>, more: (answer: SwitchesAnswer) => Partial<SwitchesState> = () => ({})): Promise<SwitchesAnswer> {
    const number = (this.lastQuestion += 1);
    const answer = await asked;
    const isNews = number > this.lastAnswered;
    if (isNews) this.lastAnswered = number;
    this.set({ ...(isNews ? learn(this.state, answer) : {}), ...more(answer) });
    if (answer.kind === "signed_out") this.signedOut();
    return answer;
  }

  private set(change: Partial<SwitchesState>): void {
    this.state = { ...this.state, ...change };
    this.show(this.state);
  }
}

/** What the page knows after an answer. While the server is away, what it said last stays. */
function learn({ error }: SwitchesState, answer: SwitchesAnswer): Partial<SwitchesState> {
  switch (answer.kind) {
    case "view":
      return { view: answer.view, trouble: null, error: error === NOT_KNOWN ? NOT_DONE : error };
    case "away":
      return { trouble: AWAY };
    case "refused":
      return { trouble: refusalText(answer.error) };
    case "signed_out":
      return {};
  }
}

/** `null`: the dialog says it by itself, or is about to be left. */
function whyNotSent(answer: SwitchesAnswer): string | null {
  if (answer.kind === "away") return NOT_SENT;
  return answer.kind === "refused" ? refusalText(answer.error) : null;
}

/** What becomes of the dialog once its button was answered. */
function afterPress(answer: SwitchesAnswer): Partial<SwitchesState> {
  switch (answer.kind) {
    case "view":
      return { asked: null };
    case "away":
      return { error: NOT_KNOWN };
    case "refused":
      // It says nothing about the page: that was answered a moment ago.
      return { trouble: null, error: refusalText(answer.error) };
    case "signed_out":
      return {};
  }
}
