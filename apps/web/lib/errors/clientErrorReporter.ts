/**
 * Klienta kļūdu ziņošana: pārvērš pārlūkā notikušu kļūdu par mazu ziņojumu un nosūta to
 * serverim (`POST /stats/client-error`), lai par to var uzzināt no servera žurnāla.
 *
 * Šis fails ir tīra loģika bez tīkla un bez `window` — sūtīšanu un notikumu avotu
 * padod izsaucējs (sk. `reportClientError.ts`). Robežas sakrīt ar servera shēmu
 * (`apps/server/src/http/clientErrorRoutes.ts`): garāks teksts tiek apgriezts šeit,
 * lai ziņojums netiktu noraidīts.
 */

export type ClientErrorKind = "error" | "unhandledrejection" | "render";

export interface ClientErrorReport {
  readonly kind: ClientErrorKind;
  readonly message: string;
  readonly stack?: string;
  readonly path?: string;
  readonly version?: string;
}

export interface ClientErrorContext {
  /** Lapas adrese; vaicājuma daļa un `#` tiek nogriezti (tajos var būt privāti dati). */
  readonly path?: string | undefined;
  readonly version?: string | undefined;
}

export type ReportClientError = (kind: ClientErrorKind, reason: unknown) => void;

const MAX_MESSAGE = 500;
const MAX_STACK = 4000;
const MAX_PATH = 200;
/** Cik dažādu kļūdu ziņo viena lapas ielāde; kļūdu cilpa nedrīkst pārpludināt serveri. */
const DEFAULT_LIMIT = 5;

export function buildClientErrorReport(
  kind: ClientErrorKind,
  reason: unknown,
  context: ClientErrorContext
): ClientErrorReport {
  const stack = reason instanceof Error ? reason.stack : undefined;
  const path = context.path?.split(/[?#]/u)[0];
  return {
    kind,
    message: (describe(reason) || "Unknown error").slice(0, MAX_MESSAGE),
    ...(stack ? { stack: stack.slice(0, MAX_STACK) } : {}),
    ...(path ? { path: path.slice(0, MAX_PATH) } : {}),
    ...(context.version ? { version: context.version } : {})
  };
}

/** Kļūdas teksts no jebkā, ko var izmest vai ar ko var noraidīt solījumu. */
function describe(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === "string") return reason;
  if (reason === undefined || reason === null) return "";
  try {
    return JSON.stringify(reason) ?? String(reason);
  } catch {
    return String(reason);
  }
}

export interface ClientErrorReporterOptions {
  readonly send: (report: ClientErrorReport) => void;
  readonly context: () => ClientErrorContext;
  readonly limit?: number;
}

/**
 * Izveido ziņotāju vienai lapas ielādei: katru atšķirīgu kļūdu sūta vienreiz un apstājas
 * pēc `limit`. Nekad nemet — kļūdu ziņošana nedrīkst pati radīt kļūdas.
 */
export function createClientErrorReporter(options: ClientErrorReporterOptions): ReportClientError {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const seen = new Set<string>();
  return (kind, reason) => {
    try {
      const report = buildClientErrorReport(kind, reason, options.context());
      const key = `${report.kind}:${report.message}`;
      if (seen.has(key) || seen.size >= limit) return;
      seen.add(key);
      options.send(report);
    } catch {
      // Apzināti klusi: ziņošanas kļūme nedrīkst traucēt spēlei.
    }
  };
}

/** Pieslēdz ziņotāju pārlūka nenoķertajām kļūdām; atgriež funkciju, kas to atslēdz. */
export function installClientErrorReporting(target: Window, report: ReportClientError): () => void {
  const onError = (event: ErrorEvent): void => report("error", event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent): void =>
    report("unhandledrejection", event.reason);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
