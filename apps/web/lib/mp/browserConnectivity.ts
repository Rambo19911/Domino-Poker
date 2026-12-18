import type { ConnectivityHandlers } from "./MultiplayerClient";

/**
 * Reālie pārlūka notikumi ietverti `ConnectivityWatcher` saskarnē — vienīgā vieta, kur MP klients
 * pieskaras `window`/`document` notikumiem (tāpat kā `webSocketAdapter` ir vienīgā socketa vieta).
 *
 * - `online`: tīkls ir atpakaļ.
 * - `visibilitychange` uz "visible": tabs atkal priekšplānā vai telefons atbloķēts.
 * - `pageshow` ar `persisted`: lapa atjaunota no back/forward keša. Pārlūks socketu pa to laiku
 *   aizver, bet `visibilitychange` šajā gadījumā nav garantēts.
 *
 * `offline` apzināti neklausāmies: klients turpina mēģināt līdzšinējā tempā, un `online` šos
 * mēģinājumus atlaiž (sk. `MultiplayerClient.connect`).
 */
export function watchBrowserConnectivity(handlers: ConnectivityHandlers): () => void {
  const onVisibilityChange = (): void => {
    if (document.visibilityState === "visible") handlers.onVisible();
  };
  const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) handlers.onVisible();
  };

  window.addEventListener("online", handlers.onOnline);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pageshow", onPageShow);

  return () => {
    window.removeEventListener("online", handlers.onOnline);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pageshow", onPageShow);
  };
}
