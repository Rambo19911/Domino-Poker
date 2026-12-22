// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LobbyProfile } from "../components/auth/LobbyProfile";
import type { AuthUser } from "../lib/auth/authApi";
import { getAppStrings } from "../lib/i18n";
import { LoadoutContext } from "../lib/store/LoadoutContext";
import { PUBLIC_KEY } from "./publicKey";

afterEach(cleanup);

const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "cup_phone", avatar: "avatar-01", avatarVersion: 1 };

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

describe("LobbyProfile's own uploaded picture", () => {
  it("is asked for by the public key, not by the account's id", () => {
    const { container } = render(<LobbyProfile labels={getAppStrings("en")} status="authenticated" user={{ ...user, avatar: "custom", avatarVersion: 42 }} onOpen={() => {}} />);
    expect(container.querySelector(".lobbyProfileAvatar img")!.getAttribute("src")).toMatch(new RegExp(`/auth/avatar/${PUBLIC_KEY}\\?v=42$`));
  });
});

describe("LobbyProfile's name and title", () => {
  const words = (look: PublicLoadout) => {
    const { container } = render(
      <LoadoutContext.Provider value={look}>
        <LobbyProfile labels={getAppStrings("lv")} status="authenticated" user={user} stats={{ wins: 100, losses: 1 }} onOpen={() => {}} />
      </LoadoutContext.Provider>
    );
    const name = container.querySelector<HTMLElement>(".lobbyProfileName")!;
    return [name.textContent, name.dataset.plate, container.querySelector(".lobbyProfileTitle")!.textContent];
  };

  it("are the earned title, in the player's language, and a name on no plate", () => {
    expect(words({})).toEqual(["cup_phone", undefined, getAppStrings("lv").titleKing]);
  });

  it("are what the player chose, its title in English everywhere", () => {
    expect(words({ title: "title.golden-hand", plate: "plate.aurora" })).toEqual(["cup_phone", "aurora", "Golden Hand"]);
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
