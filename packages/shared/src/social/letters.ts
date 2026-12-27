import { z } from "zod";

import { personSchema } from "./people.js";
import { lineNumber, moment, readUpTo } from "./reading.js";

/** One letter, as one of the two sees it. */
export const letterSchema = z.object({ seq: lineNumber, at: moment, mine: z.boolean(), text: z.string() });
export type Letter = z.infer<typeof letterSchema>;

/** A talk in the list of one of the two. */
export const threadRowSchema = z.object({
  id: z.string(),
  with: personSchema,
  /**
   * `asks`: a first letter that waits for the reader's yes. `waits`: the reader's own first letter; it goes on
   * waiting when the other one has said no or has blocked them, which is never told. `gone`: the reader has
   * declined or blocked, and the talk leaves the list.
   */
  state: z.enum(["open", "asks", "waits", "gone"]),
  last: letterSchema.omit({ seq: true }),
  /** Letters of the other one. */
  unread: z.number().int().nonnegative(),
  readSeq: readUpTo
});
export type ThreadRow = z.infer<typeof threadRowSchema>;
