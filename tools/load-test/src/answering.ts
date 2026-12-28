import process from "node:process";

/** What a process of a load test can be asked, by name. */
export type Answers = Readonly<Record<string, (value: never) => unknown>>;

/** How it is asked: `ask` names the question, and the answer comes back under the same `id`. */
export interface Question {
  readonly id: number;
  readonly ask: string;
  readonly value?: unknown;
}
export type Answer = { readonly id: number; readonly answer: unknown } | { readonly id: number; readonly error: string };

/** Answers whoever started this process, over the channel they share, and ends with them, also when they are killed. */
export function answerQuestions(answers: Answers): void {
  process.on("message", (question: Question) => {
    void answer(answers, question).then((said) => process.send?.(said));
  });
  process.on("disconnect", () => process.exit(1));
}

async function answer(answers: Answers, { id, ask, value }: Question): Promise<Answer> {
  try {
    return { id, answer: await answers[ask]!(value as never) };
  } catch (error) {
    return { id, error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
  }
}
