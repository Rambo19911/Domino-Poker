// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LobbyProfile } from "../components/auth/LobbyProfile";
import type { AuthUser } from "../lib/auth/authApi";
import { getAppStrings } from "../lib/i18n";

afterEach(cleanup);

const user: AuthUser = { id: "u1", username: "cup_phone", avatar: "avatar-01", avatarVersion: 1 };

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
