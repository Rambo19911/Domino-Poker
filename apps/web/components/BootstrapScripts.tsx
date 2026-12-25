import { getGlassBootstrapScript } from "../lib/glass/settings";
import { getThemeBootstrapScript } from "../lib/theme";

/**
 * A script the browser runs before it draws what comes after it: the server writes it into the
 * page, so it belongs first in `<body>`. Not `next/script`: its `beforeInteractive` only queues
 * the text until Next's own files have come, on a slow line seconds after the first picture.
 * The text goes into the page as it is, so it must be our own, with nothing of a player in it.
 */
export function EarlyScript({ id, code }: { readonly id: string; readonly code: string }) {
  return <script id={id} dangerouslySetInnerHTML={{ __html: code }} />;
}

/**
 * The kept theme and glass. Every root layout has them: a page without them is first drawn in
 * the standard look and then changes before the player's eyes.
 */
export function BootstrapScripts() {
  return (
    <>
      <EarlyScript id="theme-bootstrap" code={getThemeBootstrapScript()} />
      <EarlyScript id="glass-bootstrap" code={getGlassBootstrapScript()} />
    </>
  );
}
