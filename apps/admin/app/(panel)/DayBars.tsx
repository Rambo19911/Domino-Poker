"use client";

import { useState } from "react";

import { amount } from "@/lib/format";

export interface DayValue {
  /** `yyyy-mm-dd`. */
  readonly day: string;
  readonly value: number;
}

/** One number a day, the oldest first. The day pointed at is read above the bars; without one, the highest. */
export function DayBars({ label, days }: { readonly label: string; readonly days: readonly DayValue[] }) {
  const [pointed, setPointed] = useState<DayValue | null>(null);
  const [first] = days;
  const last = days.at(-1);
  if (first === undefined || last === undefined) return null;
  const highest = days.reduce((most, day) => (day.value > most.value ? day : most));
  const total = days.reduce((sum, { value }) => sum + value, 0);
  const read = pointed ?? highest;
  return (
    <figure className="dayBars">
      <figcaption>
        <span>{label}</span>
        <span className="muted">{`${pointed === null ? "Most: " : ""}${amount(read.value)} on ${read.day}`}</span>
      </figcaption>
      <div className="bars" role="img" aria-label={`${label}: ${amount(total)} in ${days.length} days, most on ${highest.day} (${amount(highest.value)})`} onPointerLeave={() => setPointed(null)}>
        {days.map((day) => (
          <div key={day.day} className="bar" onPointerEnter={() => setPointed(day)}>
            <span style={{ height: `${highest.value === 0 ? 0 : Math.round((day.value / highest.value) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="barsEnds muted">
        <span>{first.day}</span>
        <span>{last.day}</span>
      </div>
    </figure>
  );
}
