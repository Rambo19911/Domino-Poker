import Link from "next/link";
import type { ReactNode } from "react";

import { whyText, type Known, type NoAnswer } from "@/lib/answer";

import { PageHead } from "./PageHead";

/** The words for a refusal, where the page has its own. */
type RefusalText = (code: string) => string;

/**
 * Why the server gave no data, for all pages alike. A page of several questions names its parts: each reason is said once,
 * with the parts it keeps back.
 */
export function Unanswered({ parts, refusalText }: { readonly parts: Readonly<Record<string, Known<unknown>>>; readonly refusalText?: RefusalText | undefined }) {
  const names = Object.keys(parts);
  const silent = Object.entries(parts).flatMap(([name, { view, trouble }]) => (trouble === null ? [] : [{ name, isOld: view !== undefined, trouble, why: whyText(trouble, refusalText) }]));
  return [...new Set(silent.map(({ why }) => why))].map((why) => {
    const same = silent.filter((one) => one.why === why);
    return (
      <p key={why} className="alert danger">
        {why}
        {same.length === names.length ? null : ` Without an answer: ${same.map(({ name }) => name).join(", ")}.`}
        {same.some(({ isOld }) => isOld) ? " What is shown is from before." : null}
        <WayBack kind={same[0]!.trouble.kind} />
      </p>
    );
  });
}

function WayBack({ kind }: Pick<NoAnswer, "kind">) {
  if (kind !== "signed_out") return null;
  return (
    <>
      {" "}
      <Link href="/">Sign in</Link>
    </>
  );
}

/** The data of one question, and why there is none or none newer. */
export function Answered<View>({ known, refusalText, children }: { readonly known: Known<View>; readonly refusalText?: RefusalText; readonly children: (view: View) => ReactNode }) {
  const { view, trouble } = known;
  return (
    <>
      <Unanswered parts={{ "": known }} refusalText={refusalText} />
      {view === undefined ? trouble === null ? <p className="muted">Loading…</p> : null : children(view)}
    </>
  );
}

/** The page of one player or one team. `gone`: what the server calls it when there is no such one. */
export function AnsweredPage<View>({
  name,
  list,
  gone,
  known,
  children
}: {
  readonly name: "Player" | "Team";
  readonly list: string;
  readonly gone: string;
  readonly known: Known<View>;
  readonly children: (view: View) => ReactNode;
}) {
  const { view, trouble } = known;
  const isGone = trouble?.kind === "refused" && trouble.error === gone;
  const isEmpty = trouble !== null && (isGone || view === undefined);
  return (
    <>
      {isEmpty ? <PageHead title={isGone ? `${name} not found` : name} /> : null}
      {isGone ? null : <Answered known={known}>{children}</Answered>}
      {isEmpty ? <Link href={list}>{`Back to ${name.toLowerCase()}s`}</Link> : null}
    </>
  );
}
