import { describe, expect, it } from "vitest";

import { parsePublicKey, publicAvatarKey } from "../src/avatarCatalog.js";

const KEY = "0123456789abcdef0123456789abcdef";

describe("the public key of an account", () => {
  it("is 32 hex digits, which are safe in an address", () => {
    expect(parsePublicKey(KEY)).toBe(KEY);
    expect(encodeURIComponent(KEY)).toBe(KEY);
  });

  it.each([
    ["an account id", "01234567-89ab-4def-8123-456789abcdef"],
    ["a short one", KEY.slice(1)],
    ["a long one", `${KEY}0`],
    ["capitals", KEY.toUpperCase()],
    ["a line after it", `${KEY}\n`],
    ["nothing", ""],
    ["no text", null]
  ])("is not %s", (_what, value) => {
    expect(parsePublicKey(value)).toBeNull();
  });
});

describe("publicAvatarKey: the avatar of an account as others are told it", () => {
  const key = parsePublicKey(KEY)!;

  it("is the preset id of a preset", () => {
    expect(publicAvatarKey(key, "avatar-12", 5)).toBe("avatar-12");
  });

  it("names an uploaded picture by the public key and its version", () => {
    expect(publicAvatarKey(key, "custom", 1_734_567)).toBe(`custom:${KEY}:1734567`);
  });
});
