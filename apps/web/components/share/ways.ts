/** What a player gives on to somebody: a sentence, and the address it speaks of. */
export interface Shared {
  readonly sentence: string;
  readonly address: string;
}

interface Way {
  /** A name of its own, the same in every language. */
  readonly name: string;
  /** The path of its sign, 24 x 24. */
  readonly sign: string;
  readonly to: (shared: Shared) => string;
}

/** `encodeURIComponent`, not `URLSearchParams`: that one writes a space as "+", and some of these apps show it so. */
const link = (page: string, said: Readonly<Record<string, string>>): string =>
  `${page}?${Object.entries(said)
    .map(([name, words]) => `${name}=${encodeURIComponent(words)}`)
    .join("&")}`;

/** Plain links to the networks' own pages for sharing. Nothing of theirs is loaded before a press on one. */
export const WAYS: readonly Way[] = [
  {
    name: "WhatsApp",
    sign: "M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m.01 1.67c2.2 0 4.26.86 5.82 2.42a8.225 8.225 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23-1.48 0-2.93-.39-4.19-1.15l-.3-.17-3.12.82.83-3.04-.2-.32a8.188 8.188 0 0 1-1.26-4.38c.01-4.54 3.7-8.24 8.25-8.24M8.53 7.33c-.16 0-.43.06-.66.31-.22.25-.87.86-.87 2.07 0 1.22.89 2.39 1 2.56.14.17 1.76 2.67 4.25 3.73.59.27 1.05.42 1.41.53.59.19 1.13.16 1.56.1.48-.07 1.46-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.07-.1-.23-.16-.48-.27-.25-.14-1.47-.74-1.69-.82-.23-.08-.37-.12-.56.12-.16.25-.64.81-.78.97-.15.17-.29.19-.53.07-.26-.13-1.06-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.12-.24-.01-.39.11-.5.11-.11.27-.29.37-.44.13-.14.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.11-.56-1.35-.77-1.84-.2-.48-.4-.42-.56-.43-.14 0-.3-.01-.47-.01z",
    // It takes one text: the link is a part of it.
    to: ({ sentence, address }) => link("https://wa.me/", { text: `${sentence} ${address}` })
  },
  {
    name: "Telegram",
    sign: "M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z",
    to: ({ sentence, address }) => link("https://t.me/share/url", { url: address, text: sentence })
  },
  {
    name: "Facebook",
    sign: "M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z",
    // It takes no words, and shows the page's own.
    to: ({ address }) => link("https://www.facebook.com/sharer/sharer.php", { u: address })
  },
  {
    name: "X",
    sign: "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z",
    to: ({ sentence, address }) => link("https://x.com/intent/tweet", { text: sentence, url: address })
  }
];
