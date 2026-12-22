import { describe, expect, it } from "vitest";

import { planAppliedReleases } from "../../src/releaseNotes/appliedReleases.js";
import type { AppliedRelease } from "../../src/storage/ReleaseNotesStore.js";

const NOW = Date.UTC(2026, 11, 23, 2, 0);
const file = (version: string, built = "2026-12-01") => ({ version, built });
const noonOf = (day: string): number => Date.parse(`${day}T12:00:00Z`);
const row = (version: string, appliedAt: number, appliedWith: string | null = null): AppliedRelease => ({ version, appliedAt, appliedWith });

describe("which releases a starting server records", () => {
  it("records itself now, with or without notes of its own", () => {
    expect(planAppliedReleases({ current: "8.4", now: NOW, files: [file("8.4")], recorded: [] })).toEqual([row("8.4", NOW)]);
    expect(planAppliedReleases({ current: "8.4", now: NOW, files: [], recorded: [] })).toEqual([row("8.4", NOW)]);
  });

  it("records nothing when it only starts again", () => {
    const recorded = [row("8.4", 1), row("8.5", 2, "8.6"), row("8.6", 2)];
    expect(planAppliedReleases({ current: "8.6", now: NOW, files: [file("8.4"), file("8.5"), file("8.6")], recorded })).toEqual([]);
  });

  it("the service's first start dates older notes from the day they were built, not from today", () => {
    const files = [file("8.4", "2026-12-20"), file("8.10", "2026-12-21"), file("8.11", "2026-12-22")];
    expect(planAppliedReleases({ current: "8.11", now: NOW, files, recorded: [] })).toEqual([
      row("8.4", noonOf("2026-12-20")),
      row("8.10", noonOf("2026-12-21")),
      row("8.11", NOW)
    ]);
  });

  it("a version between the last one that ran and this one came with this one", () => {
    const files = [file("8.8"), file("8.9"), file("8.10"), file("8.11")];
    expect(planAppliedReleases({ current: "8.11", now: NOW, files, recorded: [row("8.8", 1)] })).toEqual([
      row("8.9", NOW, "8.11"),
      row("8.10", NOW, "8.11"),
      row("8.11", NOW)
    ]);
  });

  it("gives them the time of the release they came with, if that is already recorded", () => {
    expect(
      planAppliedReleases({ current: "8.6", now: NOW, files: [file("8.5"), file("8.6")], recorded: [row("8.4", 1), row("8.6", 7)] })
    ).toEqual([row("8.5", 7, "8.6")]);
  });

  it("notes written later for a version from before the records are dated from their day", () => {
    expect(
      planAppliedReleases({ current: "8.6", now: NOW, files: [file("8.0", "2026-10-01"), file("8.6")], recorded: [row("8.4", 1)] })
    ).toEqual([row("8.0", noonOf("2026-10-01")), row("8.6", NOW)]);
  });

  it("is the newest one that ran before that counts, not the first", () => {
    const recorded = [row("8.8", 2), row("8.2", 1), row("8.10", 3)];
    expect(planAppliedReleases({ current: "8.12", now: NOW, files: [file("8.9"), file("8.11")], recorded })).toEqual([
      row("8.9", noonOf("2026-12-01")),
      row("8.11", NOW, "8.12"),
      row("8.12", NOW)
    ]);
  });

  it("after a rollback the newer release's record is left alone and does not count as the one before", () => {
    const recorded = [row("8.4", 1), row("8.5", 2)];
    expect(planAppliedReleases({ current: "8.4", now: NOW, files: [file("8.4")], recorded })).toEqual([]);
    expect(planAppliedReleases({ current: "8.4", now: NOW, files: [file("8.3"), file("8.4")], recorded })).toEqual([
      row("8.3", noonOf("2026-12-01"))
    ]);
  });

  it("does not record a file newer than the server itself", () => {
    expect(planAppliedReleases({ current: "8.4", now: NOW, files: [file("8.5")], recorded: [row("8.4", 1)] })).toEqual([]);
  });
});
