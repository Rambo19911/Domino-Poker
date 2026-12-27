// @vitest-environment happy-dom
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import PersonalPage, { generateMetadata as personalMetadata } from "../app/(link)/i/[[...codes]]/page";
import TablePage, { generateMetadata as tableMetadata } from "../app/(link)/j/[[...codes]]/page";
import LinkLayout from "../app/(link)/layout";
import { friendMessagesOf } from "../lib/friends/texts";
import { SHARING_IMAGES, SITE_URL, type SharingImage } from "../lib/site";

// The links players send each other: `/j/<room code>`, `/j/<room code>/<own code>` and `/i/<own code>`. A messenger
// reads the page for its preview and runs no script; a friend's browser runs the script and is in the lobby at once.

type Props = { readonly params: Promise<{ codes?: string[] }> };
const routes: Record<string, { readonly page: (props: Props) => Promise<ReactElement>; readonly metadata: (props: Props) => Promise<Metadata> }> = {
  j: { page: TablePage, metadata: tableMetadata },
  i: { page: PersonalPage, metadata: personalMetadata }
};

/** An address as Next.js gives it to its page: the parts after the first one, still encoded. */
function open(address: string) {
  const [, kind = "", ...codes] = address.split("/");
  const props: Props = { params: Promise.resolve(codes.length === 0 ? {} : { codes }) };
  const route = routes[kind]!;
  return { metadata: () => route.metadata(props), html: async () => renderToStaticMarkup(await route.page(props)) };
}

/** Opens the page as a browser with scripts does; `went` are the places it was told to go to in the place of this page. */
async function openWithScripts(address: string) {
  const html = await open(address).html();
  document.body.innerHTML = html;
  const went: string[] = [];
  const replace = (to: string) => {
    const { pathname, hash } = new URL(to, SITE_URL);
    went.push(pathname + hash);
  };
  for (const [, code = ""] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gu)) new Function("location", code)({ replace });
  return { went, button: document.querySelector("a")! };
}

const english = friendMessagesOf("en");

describe("what a messenger shows of a link", () => {
  const previews: readonly (readonly [string, string, SharingImage, string])[] = [
    ["/j/ABCD2345", "A seat is kept for you", SHARING_IMAGES.table, "/images/links/S01-room.jpg"],
    ["/j/ABCD2345/K7Q2M9", "A seat is kept for you", SHARING_IMAGES.table, "/images/links/S01-room.jpg"],
    ["/i/K7Q2M9", "A friend invites you to play dominoes", SHARING_IMAGES.friend, "/images/links/S02-personal.jpg"]
  ];

  it.each(previews)("%s: its own sentence, picture and address, whole", async (address, sentence, image, file) => {
    const about = "Domino Poker: free, in the browser, no account needed";
    const { title, description, openGraph, twitter } = await open(address).metadata();

    expect(title).toBe(`${sentence} | Domino Poker`);
    expect(description).toBe(about);
    const picture = { url: `https://domino-poker.com${file}`, width: image.width, height: image.height, alt: expect.stringMatching(/.{40}/u) };
    // An `og:url` that says `/` would make Facebook show the start page in place of the invitation.
    expect(openGraph).toMatchObject({ type: "website", siteName: "Domino Poker", url: `https://domino-poker.com${address}`, title: sentence, description: about, images: [picture] });
    expect(twitter).toMatchObject({ card: "summary_large_image", title: sentence, description: about, images: [picture] });
  });

  it("no search engine keeps an invitation, and no other page is named as the real one", async () => {
    for (const address of ["/j/ABCD2345", "/i/K7Q2M9", "/j/wrong", "/i"]) {
      const metadata = await open(address).metadata();
      expect(metadata.robots, address).toEqual({ index: false, follow: false });
      expect(metadata.alternates, address).toBeUndefined();
    }
  });
});

describe("where a link leads", () => {
  it.each([
    ["/j/ABCD2345", "/#join=ABCD2345"],
    ["/j/ABCD2345/K7Q2M9", "/#join=ABCD2345&friend=K7Q2M9"],
    ["/i/K7Q2M9", "/#friend=K7Q2M9"],
    // Typed from the screen of a phone.
    ["/j/abcd2345/k7q2m9", "/#join=ABCD2345&friend=K7Q2M9"]
  ])("%s goes on to %s, by itself and by its button", async (address, to) => {
    const { went, button } = await openWithScripts(address);
    expect(went).toEqual([to]);
    expect(button.getAttribute("href")).toBe(to);
  });

  it("a press while the lobby is still on its way leaves no step in the history that Back would come to", async () => {
    const { went, button } = await openWithScripts("/j/ABCD2345");
    const press = new MouseEvent("click", { bubbles: true, cancelable: true });
    button.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(went).toEqual(["/#join=ABCD2345", "/#join=ABCD2345"]);
  });

  it.each([
    "/j",
    "/i",
    "/j/ABCD234",
    "/j/ABCD23456",
    // I, L, O, 0 and 1 are in no code.
    "/j/ABCD234O",
    "/i/K7Q2M1",
    // One kind of code in the place of the other.
    "/j/K7Q2M9",
    "/i/ABCD2345",
    "/j/ABCD2345%0A",
    "/i/%22%3E%3Cb%3EZZZ",
    '/i/"><b>ZZZ'
  ])("%s, of no agreed form, is the same page and leads to the plain lobby", async (address) => {
    const { went, button } = await openWithScripts(address);
    expect(went).toEqual(["/"]);
    expect(button.getAttribute("href")).toBe("/");

    const { html, metadata } = open(address);
    const plain = `/${address[1]}`;
    expect(await html()).toBe(await open(plain).html());
    expect(await metadata()).toEqual(await open(plain).metadata());
    expect((await metadata()).openGraph?.url).toBe(`https://domino-poker.com${plain}`);
  });

  it.each([
    // The code of who invites is cut short or has caught a dot of the sentence: the seat is still kept.
    ["/j/ABCD2345/K7Q2", "/j/ABCD2345"],
    ["/j/ABCD2345/K7Q2M9.", "/j/ABCD2345"],
    ["/j/ABCD2345/ABCD2345", "/j/ABCD2345"],
    ["/j/ABCD2345/</script><b>ZZZ", "/j/ABCD2345"],
    ["/j/ABCD2345/K7Q2M9/K7Q2M9", "/j/ABCD2345/K7Q2M9"],
    ["/i/K7Q2M9/K7Q2M9", "/i/K7Q2M9"]
  ])("%s is read as far as it is good, as %s", async (address, good) => {
    expect((await openWithScripts(address)).went).toEqual((await openWithScripts(good)).went);
    expect(await open(address).html()).toBe(await open(good).html());
    expect(await open(address).metadata()).toEqual(await open(good).metadata());
  });

  it("the script is the same for every link: nothing of an address is ever in it", async () => {
    const scriptOf = async (address: string) => /<script[\s\S]*<\/script>/u.exec(await open(address).html())?.[0];
    const script = await scriptOf("/j/ABCD2345");
    expect(script).toBeDefined();
    for (const address of ["/j/ABCD2345/K7Q2M9", "/i/K7Q2M9", "/j/wrong"]) expect(await scriptOf(address)).toBe(script);
  });
});

describe("the page a friend sees until the lobby is there", () => {
  it.each([
    ["/j/ABCD2345", english.previewTable, english.openTable, SHARING_IMAGES.table.path],
    ["/i/K7Q2M9", english.previewFriend, english.openGame, SHARING_IMAGES.friend.path]
  ])("%s says the game, one sentence and what the button does, beside the picture of the preview", async (address, sentence, button, picture) => {
    document.body.innerHTML = await open(address).html();
    expect(document.querySelector("h1")?.textContent).toBe(sentence);
    expect(document.querySelector("a")?.textContent).toBe(button);
    expect(document.querySelector("img")?.getAttribute("src")).toBe(picture);
    expect(document.querySelector("main")?.textContent).toContain("Domino Poker");
  });

  it("is an English page in the look the player keeps", () => {
    const html = renderToStaticMarkup(LinkLayout({ children: "The page" }));
    expect(html).toContain('<html lang="en">');
    expect(html.indexOf("theme-bootstrap")).toBeGreaterThan(-1);
    expect(html.indexOf("theme-bootstrap")).toBeLessThan(html.indexOf("The page"));
  });
});
