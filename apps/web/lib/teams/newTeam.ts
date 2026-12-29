"use client";

import { crestCode, parseCrest, TEAM_CONFIG, type CrestDesign } from "@domino-poker/shared";
import { useEffect, useMemo } from "react";
import { z } from "zod";

import { useDraft } from "../social/drafts";
import type { Body } from "./teamsApi";

/** A team that is not founded yet, as the player has it by now. */
export interface Wish {
  /** Both as they were typed. */
  readonly name: string;
  readonly tag: string;
  readonly design: CrestDesign;
}

/** What one begins with. */
const FIRST: Wish = { name: "", tag: "", design: { shield: "heater", pattern: "rays", figure: "owl", ground: "emerald", accent: "black", frame: "gold" } };

const keptSchema = z.object({ name: z.string(), tag: z.string(), crest: z.string().refine((code) => parseCrest(code) !== undefined) });

function wishIn(kept: string): Wish {
  try {
    const { name, tag, crest } = keptSchema.parse(JSON.parse(kept));
    return { name, tag, design: parseCrest(crest)! };
  } catch {
    return FIRST;
  }
}

/** What is typed, no longer than it may be. Counted as the server counts, and as a player does. */
const cut = (words: string, { max }: { readonly max: number }): string => [...words].slice(0, max).join("");

/** As everybody will read them, and as they go to the server. */
export const teamOf = ({ name, tag, design }: Wish): Body<"create"> => ({ name: name.trim().replace(/\s+/gu, " "), tag: tag.trim().toUpperCase(), crest: crestCode(design) });

export interface NewTeam {
  readonly wish: Wish;
  readonly change: (what: Partial<Wish>) => void;
}

/** The team the player is putting together. It outlives the page it is made on, as any draft does; once it `isFounded`, the next one begins anew. */
export function useNewTeam(isFounded: boolean): NewTeam {
  const { now, draft } = useDraft("new-team");
  const { text } = now;
  useEffect(() => {
    if (isFounded && text !== "") draft.type("");
  });
  const wish = useMemo(() => wishIn(text), [text]);
  return {
    wish,
    change: (what) => {
      const { name, tag, design } = { ...wish, ...what };
      draft.type(JSON.stringify({ name: cut(name, TEAM_CONFIG.nameLength), tag: cut(tag, TEAM_CONFIG.tagLength), crest: crestCode(design) }));
    }
  };
}
