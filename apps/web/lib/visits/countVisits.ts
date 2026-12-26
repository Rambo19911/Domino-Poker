import type { VisitReport } from "@domino-poker/shared";

import { serverHttpBase } from "../mp/serverHttpBase";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { createVisitCounter } from "./visitCounter";

const VISIT_KEY = "domino-poker-visit";

/** `keepalive`: a report also leaves when the page closes at once. A lost one is told to nobody. */
function sendToServer(report: VisitReport): void {
  // A browser that a program steers (a test, a robot) is no visitor.
  if (navigator.webdriver) return;
  void fetch(`${serverHttpBase()}/stats/visit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
    keepalive: true
  }).catch(() => undefined);
}

/** The page's one counter. */
export const visits = createVisitCounter({
  send: sendToServer,
  storage: { read: () => readSessionStorage(VISIT_KEY), write: (text) => void writeSessionStorage(VISIT_KEY, text) },
  from: () => ({ referrer: document.referrer, host: window.location.hostname })
});
