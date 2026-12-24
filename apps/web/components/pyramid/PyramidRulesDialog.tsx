"use client";

import { useState, type ReactNode } from "react";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { ClassicRuleSection } from "../../lib/classic/rulesDoc";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { pyramidRules } from "../../lib/pyramid/rulesDoc";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { Dialog } from "../Dialog";
import { HelpIcon } from "../RulesDialog";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";

/** The window with the rules, to be drawn over the page, and what opens it. */
export function usePyramidRules(locale: Locale): readonly [open: () => void, window: ReactNode] {
  const [isOpen, setOpen] = useState(false);
  const turn = (next: boolean) => (): void => {
    soundEffects.play("uiClick");
    setOpen(next);
  };
  return [
    turn(true),
    <Presence key="rules" open={isOpen}>
      <PyramidRulesDialog locale={locale} onClose={turn(false)} />
    </Presence>
  ];
}

const TITLE_ID = "pyramid-rules-title";

/** The Daily Pyramid's rules, in the look every game's rules have (`.rulesDialog`). */
function PyramidRulesDialog({ locale, onClose }: { readonly locale: Locale; readonly onClose: () => void }) {
  const t = pyramidTexts(locale);
  return (
    <Dialog ariaLabelledBy={TITLE_ID} className="alertDialog rulesDialog classicDialog" onEscape={onClose} resetScrollOnMount>
      <div className="settingsHeader">
        <h2 id={TITLE_ID}>
          <HelpIcon /> {t("rulesTitle")}
        </h2>
        <IconButton className="settingsCloseButton" label={getAppStrings(locale).close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className="rulesContent">
        {pyramidRules(t).map((section) => (
          <Section key={section.id} section={section} />
        ))}
      </div>
    </Dialog>
  );
}

function Section({ section: { title, blocks } }: { readonly section: ClassicRuleSection }) {
  return (
    <section className="rulesSection">
      <h3>{title}</h3>
      {blocks.map((block, nth) =>
        block.kind === "text" ? (
          <p key={nth}>{block.text}</p>
        ) : (
          <ul key={nth}>
            {block.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}
