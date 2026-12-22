import { learn, NOTHING_KNOWN, refusalText, type Known, type UpdateAction, type UpdateAnswer } from "./update";

export interface SessionState {
  readonly known: Known;
  /** The button whose dialog is open. */
  readonly asked: UpdateAction | null;
  readonly busy: boolean;
  /** Why the open dialog's button did not do its work. */
  readonly error: string | null;
}

export interface SessionDeps {
  /** Neither ever rejects. */
  readonly ask: () => Promise<UpdateAnswer>;
  readonly act: (action: UpdateAction) => Promise<UpdateAnswer>;
  /** What has passed since the page was opened: not a clock, which may be wrong or be set. */
  readonly stopwatch: () => number;
  readonly signedOut: () => void;
}

const NO_ANSWER = "The server did not answer, so it is not known whether this was done. The page shows it as soon as the server is back.";

/** The update page's state between the server's answers and the admin's presses; React only draws it. */
export class UpdateSession {
  private state: SessionState = { known: NOTHING_KNOWN, asked: null, busy: false, error: null };
  private readonly listeners = new Set<() => void>();
  /** Questions are numbered, so that a slow answer never takes the place of a newer one. */
  private lastQuestion = 0;
  private lastAnswered = 0;

  constructor(private readonly deps: SessionDeps) {}

  readonly read = (): SessionState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly refresh = async (): Promise<void> => {
    await this.question(this.deps.ask, () => true);
  };

  open(action: UpdateAction): void {
    this.set({ asked: action, error: null });
  }

  close(): void {
    this.set({ asked: null });
  }

  async confirm(): Promise<void> {
    const { asked } = this.state;
    if (asked === null) {
      return;
    }
    this.set({ busy: true, error: null });
    // A button that is refused says so in its dialog: it says nothing about the page.
    const answer = await this.question(
      () => this.deps.act(asked),
      ({ kind }) => kind !== "refused"
    );
    this.set({ busy: false, ...afterPress(answer) });
  }

  private async question(ask: () => Promise<UpdateAnswer>, isAboutThePage: (answer: UpdateAnswer) => boolean): Promise<UpdateAnswer> {
    const number = (this.lastQuestion += 1);
    const answer = await ask();
    if (number > this.lastAnswered && isAboutThePage(answer)) {
      this.lastAnswered = number;
      this.set({ known: learn(this.state.known, answer, this.deps.stopwatch()) });
    }
    if (answer.kind === "signed_out") {
      this.deps.signedOut();
    }
    return answer;
  }

  private set(change: Partial<SessionState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** What becomes of the dialog once its button was answered. */
function afterPress(answer: UpdateAnswer): Partial<SessionState> {
  switch (answer.kind) {
    case "view":
      return { asked: null };
    case "signed_out":
      return {};
    case "away":
      return { error: NO_ANSWER };
    case "refused":
      return { error: refusalText(answer.error) };
  }
}
