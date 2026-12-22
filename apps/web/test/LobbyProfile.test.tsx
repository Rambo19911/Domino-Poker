// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LobbyProfile } from "../components/auth/LobbyProfile";
import type { AuthUser } from "../lib/auth/authApi";
import { getAppStrings } from "../lib/i18n";
import { LoadoutContext } from "../lib/store/LoadoutContext";

afterEach(cleanup);

const user: AuthUser = { id: "u1", username: "cup_phone", avatar: "avatar-01", avatarVersion: 1 };

describe("LobbyProfile's picture", () => {
  const profile = (look: PublicLoadout) =>
    render(
      <LoadoutContext.Provider value={look}>
        <LobbyProfile labels={getAppStrings("en")} status="authenticated" user={user} rankBadge="rank_1" onOpen={() => {}} />
      </LoadoutContext.Provider>
    ).container;

  it("has the frame the player wears around it, and the rank badge over the frame", () => {
    const container = profile({ frame: "frame.gold-casino" });
    const frame = container.querySelector(".frameImg")!;
    expect(frame.getAttribute("src")).toBe("/assets/shop/frame/gold-casino.webp");
    expect(frame.closest(".lobbyProfileAvatar")).toBeNull();
    expect(frame.compareDocumentPosition(container.querySelector(".avatarRankBadge")!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("stands alone without one", () => {
    const container = profile({});
    expect(container.querySelector(".frameImg")).toBeNull();
    expect(container.querySelector(".lobbyProfileAvatar img")!.getAttribute("src")).toContain("avatar-01");
  });
});

describe("LobbyProfile's words", () => {
  it("are marked with the language they are written in, so a long name is hyphenated as that language", () => {
    const { container } = render(
      <LobbyProfile labels={getAppStrings("fi")} status="authenticated" user={user} stats={{ wins: 3, losses: 1 }} onOpen={() => {}} />
    );
    const profile = container.querySelector(".lobbyProfile");
    expect(profile?.getAttribute("lang")).toBe("fi");
    expect(profile?.textContent).toContain("Voittoprosentti");
  });
});
