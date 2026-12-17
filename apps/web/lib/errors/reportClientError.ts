import { serverHttpBase } from "../mp/serverHttpBase";
import { createClientErrorReporter, type ClientErrorReport } from "./clientErrorReporter";

/** Nosūta ziņojumu serverim; `keepalive`, lai tas aiziet arī tad, ja lapa tūlīt tiek pārlādēta. */
function sendToServer(report: ClientErrorReport): void {
  void fetch(`${serverHttpBase()}/stats/client-error`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
    keepalive: true
  }).catch(() => {
    // Bezsaistē vai serveris nav sasniedzams: ziņojums pazūd, spēle turpinās.
  });
}

/**
 * Viens ziņotājs visai lapas ielādei — to lieto gan globālie klausītāji
 * (`ClientErrorReporter`), gan kļūdas lapa (`ErrorScreen`), tāpēc tā pati kļūda,
 * noķerta abās vietās, tiek nosūtīta vienreiz.
 */
export const reportClientError = createClientErrorReporter({
  send: sendToServer,
  context: () => ({
    path: typeof window === "undefined" ? undefined : window.location.pathname,
    version: process.env.NEXT_PUBLIC_APP_VERSION
  })
});
