"use client";

import type { CSSProperties, InputHTMLAttributes } from "react";

/**
 * rust-glass / GlassKit vadīklas DOM vidē: balts kloķis, kas, turot to, paceļas un
 * kļūst par dzidru lēcu, kura lauž sliedi zem sevis (`.lgKnob` lēcu izcep
 * `lib/glass/liquidGlass.ts` ar `data-lg-optics="knob"`).
 *
 * Mijiedarbību un piekļūstamību nes īstais `<input>` (tastatūra, ekrāna lasītāji,
 * `<label>` sasaiste) — tas ir neredzams un pārklāj visu vadīklu; vizuālās daļas ir
 * `aria-hidden` un nelaiž cauri peli.
 */

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "style">;

function share(value: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

export function GlassSlider(props: NativeInput & { readonly className?: string }) {
  const { className, ...input } = props;
  const min = Number(input.min ?? 0);
  const max = Number(input.max ?? 100);
  const f = share(Number(input.value ?? input.defaultValue ?? min), min, max);
  return (
    <span
      className={className ? `gSlider ${className}` : "gSlider"}
      style={{ "--f": String(Number(f.toFixed(4))) } as CSSProperties}
    >
      <span className="gSliderTrack" aria-hidden="true">
        <span className="gSliderFill" />
      </span>
      <input {...input} type="range" className="gInput" />
      <span className="gKnob lgKnob" data-lg-optics="knob" aria-hidden="true" />
    </span>
  );
}

export function GlassSwitch(props: NativeInput & { readonly className?: string }) {
  const { className, ...input } = props;
  return (
    <span className={className ? `gSwitch ${className}` : "gSwitch"}>
      <input {...input} type="checkbox" className="gInput" />
      <span className="gSwitchTrack" aria-hidden="true" />
      <span className="gKnob lgKnob" data-lg-optics="knob" aria-hidden="true" />
    </span>
  );
}
