"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { apiReport, type Report, type ReportPerson } from "@/lib/api";
import { playerHref, utc } from "@/lib/format";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../../Answered";
import { PageHead } from "../../PageHead";
import { StackTable } from "../../StackTable";
import { Person, Words } from "../ReportParts";
import { CloseForm } from "./CloseForm";
import { refusalText } from "./refusalText";

/** One report with its letters: who and why at the left, what was written at the right. */
export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const [known] = useAnswer(id, () => apiReport(id));
  return (
    <>
      {known.view === undefined ? <PageHead title="Report" /> : null}
      <Answered known={known} refusalText={refusalText}>
        {(report) => <Opened key={id} report={report} />}
      </Answered>
      {known.trouble === null ? null : <Link href="/reports">Back to reports</Link>}
    </>
  );
}

function Opened({ report }: { readonly report: Report }) {
  const [isClosedNow, setIsClosedNow] = useState(false);
  const { id, reporter, reported, closedAt } = report;
  return (
    <>
      <PageHead title={`${reported.name}, reported by ${reporter.name}`} />
      <div className="player">
        <section className="panel">
          <Facts report={report} isClosedNow={isClosedNow} />
          <CloseForm id={id} isClosed={isClosedNow || closedAt !== null} onClosed={() => setIsClosedNow(true)} />
        </section>
        <section className="panel">
          <h2>The last letters of the talk</h2>
          <Letters report={report} />
        </section>
      </div>
    </>
  );
}

function Facts({ report: { reporter, reported, reason, at, closedAt }, isClosedNow }: { readonly report: Report; readonly isClosedNow: boolean }) {
  return (
    <dl className="kv">
      <dt>State</dt>
      <dd>
        <State closedAt={closedAt} isClosedNow={isClosedNow} />
      </dd>
      <dt>Reported</dt>
      <dd>
        <PersonToBan who={reported} />
      </dd>
      <dt>Reported by</dt>
      <dd>
        <PersonToBan who={reporter} />
      </dd>
      <dt>Sent (UTC)</dt>
      <dd>{utc(at)}</dd>
      <dt>In these words</dt>
      <dd>
        <Words>{reason}</Words>
      </dd>
    </dl>
  );
}

function State({ closedAt, isClosedNow }: Pick<Report, "closedAt"> & { readonly isClosedNow: boolean }) {
  if (closedAt !== null) return <span className="badge">{`Closed ${utc(closedAt)}`}</span>;
  return isClosedNow ? <span className="badge">Closed</span> : <span className="badge state-running">Open</span>;
}

function PersonToBan({ who }: { readonly who: ReportPerson }) {
  return (
    <>
      <Person who={who} />
      {who.id === null ? null : (
        <>
          {" · "}
          <Link href={`${playerHref(who.id)}#ban`}>Ban</Link>
        </>
      )}
    </>
  );
}

function Letters({ report: { letters, ...people } }: { readonly report: Report }) {
  if (letters.length === 0) return <p className="muted">No letters were left to copy.</p>;
  return (
    <StackTable
      columns={[
        { label: "Time (UTC)", cell: ({ at }) => <span className="nowrap">{utc(at)}</span> },
        { label: "From", cell: ({ by }) => people[by].name },
        { label: "Letter", cell: ({ text }) => <Words>{text}</Words> }
      ]}
      // Two letters can have the same time.
      rows={letters.map((letter, place) => ({ ...letter, place }))}
      keyOf={({ place }) => String(place)}
    />
  );
}
