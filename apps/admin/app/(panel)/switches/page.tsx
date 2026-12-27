"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { pollWhileVisible } from "@/lib/poll";

import { SwitchesPanels } from "./SwitchesPanels";
import { NOTHING_KNOWN, SwitchSession } from "./switchSession";

const REFRESH_MS = 5_000;

/** The switches: which parts of the game are off, and why. It keeps asking also with a dialog open, for another panel may switch meanwhile. */
export default function SwitchesPage() {
  const router = useRouter();
  const [state, show] = useState(NOTHING_KNOWN);
  const [session] = useState(() => new SwitchSession(show, () => router.replace("/")));
  useEffect(() => pollWhileVisible(session.refresh, REFRESH_MS), [session]);
  return <SwitchesPanels state={state} presses={session} />;
}
