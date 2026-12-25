import { describe, expect, it } from "vitest";

import { avatarUrl, sizedAvatar } from "../lib/auth/avatarUrl";

const UPLOADED = avatarUrl("custom:0123456789abcdef0123456789abcdef:7");

describe("the size of an uploaded avatar", () => {
  it.each([[20, 48], [24, 48], [25, 96], [38, 96], [48, 96]])("shown at %i px it is asked for at %i", (shown, size) => {
    expect(sizedAvatar(UPLOADED, shown)).toBe(`${UPLOADED}&s=${size}`);
  });

  it("shown larger it is asked for whole, by the address it always had", () => {
    expect(sizedAvatar(UPLOADED, 49)).toBe(UPLOADED);
    expect(sizedAvatar(UPLOADED, 236)).toBe(UPLOADED);
  });

  it("a drawing of ours has one size", () => {
    expect(sizedAvatar(avatarUrl("avatar-03"), 20)).toBe("/assets/avatars/avatar-03.svg");
  });
});
