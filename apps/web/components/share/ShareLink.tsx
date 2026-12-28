"use client";

import { useEffect, useRef, useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import { Button } from "../ui/Button";
import { WAYS, type Shared } from "./ways";

const COPIED_MS = 1400;

export interface ShareLinkProps extends Shared {
  /** What the address leads to, for whoever hears the page. */
  readonly addressName: string;
  /** The address as it is written in the field, where the whole of it finds no room; Copy gives the whole. */
  readonly written?: string;
  readonly labels: AppStrings;
  readonly playClick: () => void;
}

/** A link with the ways to give it on: Copy, and the pages for sharing of four networks. */
export function ShareLink({ sentence, address, addressName, written = address, labels: t, playClick }: ShareLinkProps) {
  const field = useRef<HTMLInputElement>(null);
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) return undefined;
    const timer = window.setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [isCopied]);

  const copy = async (): Promise<void> => {
    playClick();
    try {
      await navigator.clipboard.writeText(address);
      setIsCopied(true);
    } catch {
      // Not allowed, or no clipboard at all, as at an address without https: the link is marked for the player's own hand.
      field.current?.focus();
      field.current?.select();
    }
  };

  return (
    <div className="shareLink">
      <div className="shareAddress">
        <input ref={field} readOnly value={written} aria-label={addressName} onFocus={(event) => event.currentTarget.select()} />
        <Button onClick={copy}>
          <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 9h11v11H9z" />
            <path d="M5 15H4V4h11v1" />
          </svg>
          {isCopied ? t.mpCopiedCode : t.mpCopyCode}
        </Button>
      </div>
      <div className="shareWays">
        {WAYS.map(({ name, sign, to }) => (
          <a key={name} href={to({ sentence, address })} target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={sign} />
            </svg>
            {name}
          </a>
        ))}
      </div>
    </div>
  );
}
