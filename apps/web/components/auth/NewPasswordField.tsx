"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";

import { passwordStrength, type PasswordStrength, type StrengthLevel } from "../../lib/auth/passwordStrength";
import { DROP_ROOM, Litmus, litmusColor, STRIP_HEIGHT } from "../../lib/effects/litmus";
import { effectsAllowed } from "../../lib/effects/motion";
import type { AppStrings } from "../../lib/i18n";
import { PasswordField } from "./PasswordField";

const LEVEL_WORDS = { weak: "strengthWeak", fair: "strengthFair", good: "strengthGood", strong: "strengthStrong" } as const satisfies Record<StrengthLevel, keyof AppStrings>;
/** What makes a password stronger, in signs that need no language. */
const SIGNS: readonly (readonly [keyof PasswordStrength["meets"], string])[] = [
  ["length", "8+"],
  ["cases", "Aa"],
  ["digit", "123"],
  ["symbol", "#?!"]
];

/** The field for choosing a password, with a strip of indicator paper under it that shows how strong it is. */
export function NewPasswordField({ labels: t, label, value, onChange }: { readonly labels: AppStrings; readonly label: string; readonly value: string; readonly onChange: (value: string) => void }) {
  const strength = passwordStrength(value);
  const empty = value === "";
  const [r, g, b] = litmusColor(strength.share);
  return (
    <div className="litmusField" style={{ "--litmus-rgb": `${r} ${g} ${b}` } as CSSProperties}>
      <PasswordField labels={t} label={label} autoComplete="new-password" value={value} onChange={onChange} hint={t.passwordHint} />
      <LitmusStrip share={empty ? 0 : strength.share} length={value.length} />
      <div className="litmusFoot">
        <span className="litmusSigns" aria-hidden="true">
          {SIGNS.map(([what, sign]) => (
            <i key={what} data-met={strength.meets[what] || undefined}>
              {sign}
            </i>
          ))}
        </span>
        <span className="litmusLevel" role="status" data-empty={empty || undefined}>
          <span className="srOnly">{t.passwordStrength}: </span>
          {empty ? "–" : t[LEVEL_WORDS[strength.level]]}
        </span>
      </div>
    </div>
  );
}

function LitmusStrip({ share, length }: { readonly share: number; readonly length: number }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const strip = useRef<Litmus | null>(null);
  const known = useRef(0);

  useLayoutEffect(() => {
    const element = canvas.current;
    const made = element === null ? null : Litmus.on(element);
    if (element === null || made === null) return undefined;
    strip.current = made;
    const fit = (): void => made.resize(element.clientWidth, Math.min(window.devicePixelRatio || 1, 2));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => {
      observer.disconnect();
      made.stop();
      strip.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const typed = length - known.current;
    known.current = length;
    if (effectsAllowed()) strip.current?.show(share, typed);
    else strip.current?.settle(share);
  }, [share, length]);

  return <canvas ref={canvas} className="litmusStrip" style={{ height: DROP_ROOM + STRIP_HEIGHT, marginTop: -DROP_ROOM }} aria-hidden="true" />;
}
