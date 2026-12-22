import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { parseCommand, parseDecision, parsePending, parseResult, parseSwitching } from "./shapes.ts";
import type { Command, Decision, Pending, Result, Switching } from "./shapes.ts";

interface Files {
  pending: Pending;
  decision: Decision;
  command: Command;
  result: Result;
  switching: Switching;
}

/** The small files in `update/`. A missing file is `null`, and so is a damaged one, which is logged. */
export class Store {
  private readonly directory: string;
  private readonly log: (line: string) => void;
  /** What was already said about each file: a damaged one is read again every five seconds. */
  private readonly told = new Map<string, string>();

  constructor(directory: string, log: (line: string) => void) {
    this.directory = directory;
    this.log = log;
  }

  readPending = (): Pending | null => this.read("pending", parsePending);
  readDecision = (): Decision | null => this.read("decision", parseDecision);
  readCommand = (): Command | null => this.read("command", parseCommand);
  readResult = (): Result | null => this.read("result", parseResult);
  readSwitching = (): Switching | null => this.read("switching", parseSwitching);

  /** A reader sees the old file or the new one, never half of one. */
  write<Name extends keyof Files>(name: Name, value: Files[Name]): void {
    mkdirSync(this.directory, { recursive: true });
    const file = this.path(name);
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flush: true });
    renameSync(temporary, file);
  }

  remove(name: keyof Files): void {
    rmSync(this.path(name), { force: true });
  }

  /** Takes the release out of the queue, unless a newer one has taken its place in the meantime. */
  removePending(id: string): void {
    if (this.readPending()?.id === id) {
      this.remove("pending");
    }
  }

  private path(name: keyof Files): string {
    return join(this.directory, `${name}.json`);
  }

  private read<T>(name: keyof Files, parse: (value: unknown) => T | null): T | null {
    let text: string;
    try {
      text = readFileSync(this.path(name), "utf8");
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : this.damaged(name, String(error));
    }
    return parse(parsedJson(text)) ?? this.damaged(name, text);
  }

  private damaged(name: keyof Files, what: string): null {
    if (this.told.get(name) !== what) {
      this.told.set(name, what);
      this.log(`${name}.json is not readable and counts as missing: ${what.slice(0, 200)}`);
    }
    return null;
  }
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
