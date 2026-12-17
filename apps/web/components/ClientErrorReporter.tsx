"use client";

import { useEffect } from "react";

import { installClientErrorReporting } from "../lib/errors/clientErrorReporter";
import { reportClientError } from "../lib/errors/reportClientError";

/** Pieslēdz pārlūka nenoķerto kļūdu ziņošanu serverim. Neko nezīmē. */
export function ClientErrorReporter(): null {
  useEffect(() => installClientErrorReporting(window, reportClientError), []);
  return null;
}
