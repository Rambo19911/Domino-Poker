"use client";

import { useEffect, useState, type ReactNode } from "react";

import { createSocialConnection } from "./socialConnection";
import { SocialLine } from "./SocialLine";
import { SocialLineContext } from "./useSocial";

/** Keeps the social line while there is an account's `token`. Whatever is inside reads it with `useSocial`. */
export function SocialLineProvider({ token, children }: { readonly token: string | null; readonly children: ReactNode }) {
  const [line] = useState(() => new SocialLine(createSocialConnection()));
  useEffect(() => (token === null ? undefined : line.keepFor(token)), [line, token]);
  return <SocialLineContext.Provider value={line}>{children}</SocialLineContext.Provider>;
}
