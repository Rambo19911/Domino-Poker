// @vitest-environment happy-dom
import type { social } from "@domino-poker/shared";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { useSocial, useSocialNews } from "../../lib/social/useSocial";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";

const [ANNA, BEN, CARL] = [keyOf("anna"), keyOf("ben"), keyOf("carl")];
const NOTHING_WAITS = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 };

const online = (u: typeof ANNA, place: social.Place | null = null): social.PersonState => ({ u, friend: true, online: true, place });
const offline = (u: typeof ANNA): social.PersonState => ({ u, friend: true, online: false, seenAt: null });
const state = (people: readonly social.PersonState[], unread: Partial<typeof NOTHING_WAITS> = {}) => ({ type: "SOCIAL_STATE", now: 1, online: people, unread: { ...NOTHING_WAITS, ...unread } });
const presence = (...changes: social.PersonState[]) => ({ type: "SOCIAL_PRESENCE", changes });
/** `waiting`: how many ask to be friends now, as the server counts. */
const friend = (kind: "asked" | "waits" | "accepted" | "gone", waiting: number) => ({ type: "SOCIAL_FRIEND", kind, player: { u: CARL, name: "Carl", avatar: "avatar-01" }, waiting });

/** How often each of the two was drawn. */
const drawn = { friends: 0, dot: 0 };

/** Who is online, a list made anew each time it is asked for, as a window would write it. */
function Friends() {
  drawn.friends += 1;
  const people = useSocial((now) => now && [...now.online.values()].map(({ u, place }) => `${u === ANNA ? "Anna" : "Ben"}${place === null ? "" : ` ${place.kind}`}`));
  return <p data-testid="friends">{people === null ? "not known" : people.join(", ")}</p>;
}
function Dot() {
  drawn.dot += 1;
  return <p data-testid="dot">{useSocial((now) => (now === null ? "not known" : String(now.unread.friends)))}</p>;
}
const shows = (id: "friends" | "dot"): string | null => screen.getByTestId(id).textContent;

const App = ({ token }: { readonly token: string | null }) => (
  <SocialLineProvider token={token}>
    <Friends />
    <Dot />
  </SocialLineProvider>
);
const tell = (...frames: object[]): void => act(() => frames.forEach((frame) => StubSocket.last.emit(frame)));

beforeEach(() => {
  vi.useFakeTimers();
  stubSockets();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what a component reads of the line", () => {
  it("is not known for a guest, before the server's first word, and outside the game", () => {
    const { rerender } = render(<App token={null} />);
    expect(shows("friends")).toBe("not known");
    rerender(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    expect(shows("friends")).toBe("not known");
    tell(presence(online(ANNA)));
    expect(shows("friends"), "a change of what is not known").toBe("not known");
    cleanup();
    render(<Friends />);
    expect(shows("friends")).toBe("not known");
  });

  it("follows who comes, sits down and goes", () => {
    render(<App token="token-1" />);
    act(() => void StubSocket.last.up());

    tell(state([online(ANNA)], { friends: 1 }));
    expect([shows("friends"), shows("dot")]).toEqual(["Anna", "1"]);
    tell(presence(online(ANNA, { kind: "cup" }), online(BEN)));
    expect(shows("friends")).toBe("Anna cup, Ben");
    tell(presence(offline(ANNA)));
    expect(shows("friends")).toBe("Ben");
  });

  it("has the server's number of those who ask to be friends, whatever it is told of, and counts nothing itself", () => {
    render(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    tell(state([], { friends: 1 }));
    const told = (...news: Parameters<typeof friend>): string | null => (tell(friend(...news)), shows("dot"));
    // Told twice of one ask; answered here or on another device; the one who asked has taken it back.
    expect([told("asked", 2), told("asked", 2), told("accepted", 1), told("waits", 1), told("gone", 0)]).toEqual(["2", "2", "1", "1", "0"]);
  });

  it("passes over what this page does not know", () => {
    render(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    const warned = vi.spyOn(console, "warn");
    tell(state([online(ANNA)]), { type: "SOCIAL_OF_A_LATER_RELEASE" }, { type: "SOCIAL_PRESENCE", changes: "?" });
    expect(shows("friends")).toBe("Anna");
    expect(warned).not.toHaveBeenCalled();
  });

  it("draws only who reads what has changed", () => {
    render(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)]));
    const before = { ...drawn };

    tell(presence(online(BEN)));
    expect(drawn).toEqual({ friends: before.friends + 1, dot: before.dot });
    tell({ type: "SOCIAL_PARCEL" });
    expect(drawn).toEqual({ friends: before.friends + 1, dot: before.dot });
  });

  it("draws whoever reads all who are online, and reads anew for somebody else", () => {
    function Everybody({ of }: { readonly of: typeof ANNA }) {
      const people = useSocial((now) => now?.online);
      const isHere = useSocial((now) => now?.online.has(of) ?? false);
      return <p data-testid="all">{`${people?.size} ${isHere}`}</p>;
    }
    const page = (of: typeof ANNA) => <SocialLineProvider token="token-1"><Everybody of={of} /></SocialLineProvider>;
    const { rerender } = render(page(ANNA));
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)]));
    tell(presence(online(BEN)));
    expect(screen.getByTestId("all").textContent).toBe("2 true");
    rerender(page(CARL));
    expect(screen.getByTestId("all").textContent).toBe("2 false");
  });

  it("asks nothing more of a component that is gone", () => {
    const read = vi.fn(() => null);
    const Reader = () => useSocial(read);
    const page = (shown: boolean) => <SocialLineProvider token="token-1">{shown && <Reader />}</SocialLineProvider>;
    const { rerender } = render(page(true));
    act(() => void StubSocket.last.up());
    rerender(page(false));
    read.mockClear();
    tell(state([online(ANNA)]));
    expect(read).not.toHaveBeenCalled();
  });
});

describe("when the line was away", () => {
  const known = (): void => {
    render(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA), online(BEN)], { friends: 3 }));
  };

  it("keeps what it knows for as long as the line is coming back, and then holds only what the server tells anew", () => {
    known();
    act(() => StubSocket.last.end(1006));
    expect([shows("friends"), shows("dot")]).toEqual(["Anna, Ben", "3"]);

    act(() => void vi.advanceTimersByTime(1_000));
    act(() => void StubSocket.last.up());
    tell(state([online(BEN)]));
    expect([shows("friends"), shows("dot")]).toEqual(["Ben", "0"]);
  });

  it.each([4004, 4008])("knows nothing once the line has ended for good (%i)", (code) => {
    known();
    act(() => StubSocket.last.end(code));
    expect([shows("friends"), shows("dot")]).toEqual(["not known", "not known"]);
  });

  it("knows nothing old when a page hidden for long is seen again", () => {
    known();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    act(() => void vi.advanceTimersByTime(10 * 60_000));
    expect(shows("friends")).toBe("not known");
  });

  it("shows nothing of one account to the next", () => {
    const { rerender } = render(<App token="token-1" />);
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)], { friends: 3 }));
    rerender(<App token="token-2" />);
    expect([shows("friends"), shows("dot")]).toEqual(["not known", "not known"]);
  });
});

describe("whoever wants to hear the news itself", () => {
  it("hears every message once that this page understands, and hears it as it was drawn last", () => {
    const heard: string[] = [];
    function Listener({ as }: { readonly as: string }) {
      useSocialNews((message) => heard.push(`${as} ${message.type}`));
      return null;
    }
    const page = (as: string | null) => (
      <SocialLineProvider token="token-1">{as === null ? null : <Listener as={as} />}</SocialLineProvider>
    );
    const { rerender } = render(page("one"));
    act(() => void StubSocket.last.up());
    tell(state([]), friend("asked", 1), { type: "SOCIAL_OF_A_LATER_RELEASE" });
    expect(heard.splice(0)).toEqual(["one SOCIAL_STATE", "one SOCIAL_FRIEND"]);

    rerender(page("two"));
    tell({ type: "SOCIAL_PARCEL" });
    expect(heard.splice(0)).toEqual(["two SOCIAL_PARCEL"]);

    rerender(page(null));
    tell({ type: "SOCIAL_PARCEL" });
    expect(heard).toEqual([]);
  });

  it("may be anywhere, also where there is no line", () => {
    function Listener() {
      useSocialNews(() => undefined);
      return <p>here</p>;
    }
    render(<Listener />);
    expect(screen.getByText("here")).toBeTruthy();
  });
});
