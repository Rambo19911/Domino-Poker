import { describe, expect, it } from "vitest";

import { avatarKey } from "../src/avatarCatalog.js";

describe("avatarKey: the avatar of an account as others are told it", () => {
  it("is the preset id of a preset", () => {
    expect(avatarKey("u7", "avatar-12", 5)).toBe("avatar-12");
  });

  it("names the account and the picture's version for an uploaded one, so another client can fetch it", () => {
    expect(avatarKey("u7", "custom", 1_734_567)).toBe("custom:u7:1734567");
  });
});
