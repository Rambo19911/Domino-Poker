import type { Metadata } from "next";

import { EarlyScript } from "../../components/BootstrapScripts";
import { SITE_NAME, SITE_URL } from "../../lib/site";
import { ABOUT, LINK_KINDS, readInvitation, type LinkKindId } from "./invitation";

interface LinkProps {
  readonly params: Promise<{ codes?: string[] }>;
}

const BUTTON_ID = "link-go-on";

/**
 * Goes where the button leads, in the place of this page, so that Back does not come here again: neither by itself nor
 * by a press while the lobby is still on its way. It reads the address from the button: one text for every link, with
 * nothing of an address in it.
 */
const GO_ON = `
  {
    const button = document.getElementById("${BUTTON_ID}");
    const goOn = () => location.replace(button.href);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      goOn();
    });
    goOn();
  }
`;

/** The page and the preview of one kind of link: what its route file gives to Next.js. */
export function linkRoute(kind: LinkKindId) {
  const { sentence, button, image } = LINK_KINDS[kind];

  /** `noindex` only here and not in robots.txt: a messenger that obeys that file would show no preview. */
  async function generateMetadata({ params }: LinkProps): Promise<Metadata> {
    const { address } = readInvitation(kind, (await params).codes);
    const images = [{ url: new URL(image.path, SITE_URL).href, width: image.width, height: image.height, alt: image.alt }];
    const words = { title: sentence, description: ABOUT, images };
    return {
      title: `${sentence} | ${SITE_NAME}`,
      description: ABOUT,
      robots: { index: false, follow: false },
      // Facebook shows the page this address names in place of the one that was shared.
      openGraph: { type: "website", siteName: SITE_NAME, url: new URL(address, SITE_URL).href, ...words },
      twitter: { card: "summary_large_image", ...words }
    };
  }

  async function Page({ params }: LinkProps) {
    const { goesTo } = readInvitation(kind, (await params).codes);
    return (
      <main className="linkPage">
        {/* After the lobby's own files on a slow line: whoever is here has just seen it in the messenger. */}
        <img src={image.path} width={image.width} height={image.height} alt="" fetchPriority="low" />
        <p>{SITE_NAME}</p>
        <h1>{sentence}</h1>
        <a className="uiButton" data-variant="primary" id={BUTTON_ID} href={goesTo}>
          {button}
        </a>
        <EarlyScript id="go-on" code={GO_ON} />
      </main>
    );
  }

  return { generateMetadata, Page };
}
