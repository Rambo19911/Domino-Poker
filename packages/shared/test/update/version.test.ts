import { describe, expect, it } from "vitest";
import { update } from "../../src/index.js";

describe("versions", () => {
  it.each([
    ["8.9", "8.10", -1],
    ["8.10", "8.9", 1],
    ["9.0", "8.99", 1],
    ["8.4", "8.4", 0]
  ])("orders %s against %s by their numbers", (a, b, sign) => {
    expect(Math.sign(update.compareVersions(a, b))).toBe(sign);
  });

  it.each(["8.4", "10.12"])("takes %s", (v) => expect(update.versionSchema.safeParse(v).success).toBe(true));
  it.each(["../etc", "8", "8.4.1", "8.4/", " 8.4", "8.4\n", "v8.4", ""])("refuses %j as a version, so as a directory", (v) =>
    expect(update.versionSchema.safeParse(v).success).toBe(false)
  );
});
