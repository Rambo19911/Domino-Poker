// @vitest-environment happy-dom
import { getWearable, type PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LobbyProfile } from "../../components/auth/LobbyProfile";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { CardHead } from "../../components/profile/CardHead";
import { ShopCard } from "../../components/shop/ShopCard";
import type { AuthUser } from "../../lib/auth/authApi";
import { shownTitle } from "../../lib/auth/titleLabel";
import { getAppStrings } from "../../lib/i18n";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { PUBLIC_KEY } from "../publicKey";

const HOST: PublicLoadout = { title: "reward.title.the-host" };
const MASTER: PublicLoadout = { title: "title.house-master" };

const card = (loadout: PublicLoadout) => render(<CardHead name="Marta" avatarSrc="/a.webp" loadout={loadout} title={shownTitle(loadout, "King")} />).container;
const seat = (place: "table" | "phoneTable" | "classicPhone", loadout: PublicLoadout) => render(<PlayerAvatar place={place} src="/a.webp" loadout={loadout} name="Marta" title="King" />).container;
const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01", avatarVersion: 1 };
const lobby = (loadout: PublicLoadout) =>
  render(
    <LoadoutContext.Provider value={loadout}>
      <LobbyProfile labels={getAppStrings("en")} status="authenticated" user={user} onOpen={() => {}} />
    </LoadoutContext.Provider>
  ).container;
const inStore = (id: string) =>
  render(<ShopCard labels={getAppStrings("en")} locale="en" kind="title" item={getWearable(id)!} state={{ kind: "ownedToWear" }} player={{ name: "Marta", avatarSrc: "/a.webp" }} picked={false} onPick={() => {}} />).container;
/** The words that have a look of their own, and what they say. */
const looks = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".titleLook")].map((title) => [title.dataset.title, title.textContent]);

afterEach(cleanup);

describe("a title with a look of its own", () => {
  it.each(["table", "phoneTable", "classicPhone"] as const)("has it at the table (%s), over a frame or without", (place) => {
    expect(looks(seat(place, HOST))).toEqual([["the-host", "The Host"]]);
    expect(looks(seat(place, { ...HOST, frame: "reward.frame.open-house", plate: "plate.gold" }))).toEqual([["the-host", "The Host"]]);
  });

  it("has the one of its own name: the title of the league's top is no Host", () => {
    const top: PublicLoadout = { title: "reward.title.grand-champion" };
    expect([looks(seat("table", top)), looks(card(top)), looks(inStore(top.title!))]).toEqual(Array(3).fill([["grand-champion", "Grand Champion"]]));
  });

  it("has it on the player's card", () => {
    const words = card(HOST).querySelector(".cardTitle")!;
    expect([words.textContent, looks(words.parentElement!)]).toEqual(["The Host", [["the-host", "The Host"]]]);
  });

  it("has it in the lobby, under the name", () => {
    const words = lobby(HOST).querySelector(".lobbyProfileTitle")!;
    expect([words.textContent, looks(words.parentElement!)]).toEqual(["The Host", [["the-host", "The Host"]]]);
    cleanup();
    expect(lobby(MASTER).querySelector(".lobbyProfileTitle")!.innerHTML).toBe("House Master");
  });

  it("is its words in the store too, as it is worn, and not the picture of its sign", () => {
    const item = inStore("reward.title.the-host");
    expect(looks(item)).toEqual([["the-host", "The Host"]]);
    expect(item.querySelector("img")).toBeNull();
    cleanup();
    expect(inStore("title.house-master").querySelector(".shopCardWord")!.innerHTML).toBe("House Master");
  });

  it.each([["a title of the store", MASTER, "House Master"], ["the title earned", {}, "King"], ["a title of a later version", { title: "reward.title.of-tomorrow" }, "King"]])("%s stays plain words", (_, loadout, words) => {
    const [onCard, atTable] = [card(loadout), seat("table", loadout)];
    expect(onCard.querySelector(".cardTitle")!.innerHTML).toBe(words);
    expect(atTable.querySelector(".profileTitle")!.innerHTML).toBe(words);
    expect(document.querySelector("[data-title]")).toBeNull();
  });
});
