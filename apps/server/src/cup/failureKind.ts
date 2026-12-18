/**
 * What kind of failure it was, and nothing it carried. A database error quotes
 * the row it failed on, and a cup row holds the seed, so cup code never logs an
 * error itself: only its name and, if it has one, its code (SQLSTATE for `pg`).
 */
export function failureKind(error: unknown): string {
  if (!(error instanceof Error)) {
    return "unknown";
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${error.name} ${code}` : error.name;
}
