"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { notDone } from "@/lib/answer";
import { apiLogout, apiSession } from "@/lib/api";
import { usePress } from "@/lib/usePress";

import { Frame } from "./Frame";
import { StatusLine } from "./StatusLine";

/**
 * Around every page behind the sign-in: asks once per page whether the admin is still signed
 * in, and draws the menu. A page inside needs no check of its own. A server that does not
 * answer says nothing about the session, so the page stays: Updates is looked at just then.
 */
export function AdminShell({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isIn, setIsIn] = useState(false);
  const { status, press, clear } = usePress();

  useEffect(() => {
    let isCurrent = true;
    clear();
    void apiSession().then((session) => {
      if (!isCurrent) return;
      if (session === "signed_out") router.replace("/");
      else setIsIn(true);
    });
    return () => {
      isCurrent = false;
    };
  }, [pathname, router, clear]);

  const signOut = (): Promise<void> =>
    press(apiLogout, {
      onDone: () => {
        router.replace("/");
        return "Signed out.";
      },
      whyNot: notDone("Press Sign out again.")
    });

  if (!isIn) return <p className="shell muted">Loading…</p>;
  return (
    <Frame pathname={pathname} onSignOut={() => void signOut()}>
      <StatusLine status={status} />
      {children}
    </Frame>
  );
}
