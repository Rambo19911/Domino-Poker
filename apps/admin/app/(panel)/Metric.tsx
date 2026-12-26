import Link from "next/link";

import { amount } from "@/lib/format";

/** One number. `null`: the server did not say. With `href` it is the way to where the number comes from. */
export function Metric({ label, value, href }: { readonly label: string; readonly value: number | null; readonly href?: string }) {
  const inside = (
    <>
      <span className="metricValue">{value === null ? "—" : amount(value)}</span>
      <span className="metricLabel">{label}</span>
    </>
  );
  return href === undefined ? (
    <div className="metric">{inside}</div>
  ) : (
    <Link className="metric" href={href}>
      {inside}
    </Link>
  );
}
