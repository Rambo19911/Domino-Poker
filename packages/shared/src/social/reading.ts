import { z } from "zod";

/** A list without the entries that cannot be read: one of them must not hide the rest. */
export const readable = <T extends z.ZodType>(entry: T) =>
  z.array(z.unknown()).transform((entries): readonly z.output<T>[] =>
    entries.flatMap((one) => {
      const read = entry.safeParse(one);
      return read.success ? [read.data] : [];
    })
  );

/** A moment, on the server's clock. */
export const moment = z.number();
/** A sum that moved. */
export const coins = z.number().int().positive();
/** The number of a line or a letter; the first is 1. */
export const lineNumber = z.number().int().positive();
/** Up to which number somebody has read; 0: nothing yet. */
export const readUpTo = z.number().int().nonnegative();
