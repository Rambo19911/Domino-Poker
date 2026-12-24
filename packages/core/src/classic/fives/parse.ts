import { parseClassicCommand } from "../parse";
import { ARMS } from "./rules";
import type { FivesCommand } from "./types";

/** A command from outside, or `undefined`. Only the end differs from Classic's: here it is any of the four arms. */
export function parseFivesCommand(input: unknown): FivesCommand | undefined {
  const given: { readonly end?: unknown } = typeof input === "object" ? { ...input } : {};
  const command = parseClassicCommand({ ...given, end: "left" });
  if (command?.type !== "PLAY") {
    return command;
  }
  const end = ARMS.find((arm) => arm === given.end);
  return end && { ...command, end };
}
