import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { update } from "@domino-poker/shared";
import { z } from "zod";

/**
 * The small files through which this server and the updater talk (07-contract.md,
 * "On the VPS"). Each has one writer: the updater writes `pending.json` and
 * `result.json`, this server the rest. A write is a new file put in the old one's
 * place, so a reader sees one or the other, whole.
 *
 * What is read is checked here, once. No file means nothing; a file that cannot be
 * read or is not what it should be also means nothing, and is logged once until it
 * is good again: it is read every few seconds.
 *
 * The files are read and written at once, not in the background: they are a few
 * hundred bytes on the local disk, and so no two writes of one file ever cross.
 */

/** Which events the admin has had an e-mail about: this server's own note, for after a restart. */
const mailedSchema = z.object({ failed: z.string().nullable(), stalled: z.string().nullable() });
export type Mailed = z.infer<typeof mailedSchema>;

export class UpdateFiles {
  private readonly complaints = new Map<string, string>();

  constructor(
    private readonly dir: string,
    private readonly log: (line: string) => void
  ) {}

  pending(): update.PendingRelease | null {
    return this.read("pending.json", update.pendingReleaseSchema);
  }

  result(): update.UpdateResult | null {
    return this.read("result.json", update.updateResultSchema);
  }

  decision(): update.UpdateDecision | null {
    return this.read("decision.json", update.updateDecisionSchema);
  }

  command(): update.UpdateCommand | null {
    return this.read("command.json", update.updateCommandSchema);
  }

  mailed(): Mailed | null {
    return this.read("mailed.json", mailedSchema);
  }

  /** `null`: nothing waits, so there is nothing decided. */
  writeDecision(decision: update.UpdateDecision | null): void {
    if (decision === null) {
      rmSync(join(this.dir, "decision.json"), { force: true });
    } else {
      this.write("decision.json", decision);
    }
  }

  writeCommand(command: update.UpdateCommand): void {
    this.write("command.json", command);
  }

  writeMailed(mailed: Mailed): void {
    this.write("mailed.json", mailed);
  }

  private write(name: string, value: unknown): void {
    const path = join(this.dir, name);
    writeFileSync(`${path}.tmp`, JSON.stringify(value), { flush: true });
    renameSync(`${path}.tmp`, path);
  }

  private read<T>(name: string, schema: z.ZodType<T>): T | null {
    try {
      const value = schema.parse(JSON.parse(readFileSync(join(this.dir, name), "utf8")));
      this.complaints.delete(name);
      return value;
    } catch (error) {
      this.complain(name, error);
      return null;
    }
  }

  private complain(name: string, error: unknown): void {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      this.complaints.delete(name);
      return;
    }
    const reason = (error instanceof z.ZodError ? z.prettifyError(error) : String(error)).replace(/\s+/gu, " ");
    if (this.complaints.get(name) !== reason) {
      this.complaints.set(name, reason);
      this.log(`[update] ${name} cannot be read and counts as nothing: ${reason}`);
    }
  }
}
