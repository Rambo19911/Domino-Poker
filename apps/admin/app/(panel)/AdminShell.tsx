"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { apiLogout, apiSession } from "@/lib/api";

import { Frame } from "./Frame";

/**
 * Around every page behind the sign-in: asks once per page whether the admin is still signed
 * in, and draws the menu. A page inside needs no check of its own. A server that does not
 * answer says nothing about the session, so the page stays: Updates is looked at just then.
 */
export function AdminShell({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isIn, setIsIn] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void apiSession().then((session) => {
      if (!isCurrent) return;
      if (session === "signed_out") router.replace("/");
      else setIsIn(true);
    });
    return () => {
      isCurrent = false;
    };
  }, [pathname, router]);

  if (!isIn) return <p className="shell muted">Loading…</p>;
  return (
    <Frame pathname={pathname} onSignOut={() => void apiLogout().then(() => router.replace("/"))}>
      {children}
    </Frame>
  );
}
