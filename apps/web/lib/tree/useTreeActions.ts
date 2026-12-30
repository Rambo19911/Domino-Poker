import type { TreeCollectAnswer, TreeGrowAnswer, TreeView } from "@domino-poker/shared";
import { useEffect, useRef, useState } from "react";

import { soundEffects } from "../audio/soundEffects";
import type { AuthResult } from "../auth/authApi";
import type { TellPurse } from "../auth/usePurse";
import { lessMotion } from "../effects/motion";
import type { TreePhase } from "./treeView";

/** What a button of the tree does. `ask` and `no` open and close the question before a step is bought, `grow` buys it. */
export type TreePress = "collect" | "ask" | "no" | "grow";

/** How long one fruit falls, and how long after it the next one starts. */
export const FALL_MS = 400;
export const NEXT_FALL_MS = 110;

/** The tab at this moment. */
export interface TreeNow {
  readonly phase: TreePhase;
  /** The server is asked. */
  readonly asking: boolean;
  /** The fruit falls, or the tree that has grown rises. */
  readonly motion: "falls" | "rises" | null;
  /** The coins that were just collected. */
  readonly paid: number | null;
}

/** `held`: the tree as it was when the button was pressed; it is shown until what the server did has been shown. */
type Moment = TreeNow & { readonly held: TreeView | null };

const STILL: Moment = { phase: "still", asking: false, motion: null, paid: null, held: null };

function playIfSeen(sound: "fruitPick" | "coinClaim" | "treeGrow"): void {
  if (!document.hidden) soundEffects.play(sound);
}

/** Collects from the tree and lets it grow: asks the server for it, one thing at a time, and then shows it. */
export function useTreeActions({
  tree,
  collectFruit,
  growTree,
  onBalanceChange
}: {
  readonly tree: TreeView;
  readonly collectFruit: () => Promise<AuthResult<TreeCollectAnswer>>;
  readonly growTree: (step: number) => Promise<AuthResult<TreeGrowAnswer>>;
  readonly onBalanceChange: TellPurse;
}) {
  const [{ held, ...now }, setNow] = useState<Moment>(STILL);
  const isAsking = useRef(false);
  const { isHere, falling } = usePage();

  /** `null`: the server did not do it, or the tree is no longer on the page; then the lobby knows the coins already. */
  const ask = async <Answer extends TreeGrowAnswer>(question: Promise<AuthResult<Answer>>, phase: TreePhase): Promise<Answer | null> => {
    isAsking.current = true;
    setNow({ ...STILL, phase, asking: true, held: tree });
    const reply = await question;
    isAsking.current = false;
    if (!reply.ok) {
      setNow({ ...STILL, phase: "failed" });
      return null;
    }
    if (isHere.current) return reply.data;
    onBalanceChange(reply.data.balance);
    return null;
  };

  const collect = async (): Promise<void> => {
    const answer = await ask(collectFruit(), "still");
    if (answer === null) return;
    const coins = answer.paid.reduce((sum, fruit) => sum + fruit.coins, 0);
    // Told now, while it is the server's latest word: of coins that come while the fruit falls this sum does not know.
    const showPaid = onBalanceChange(answer.balance, coins);
    if (coins === 0) return setNow(STILL);

    const land = (): void => {
      window.clearTimeout(timer);
      falling.current = null;
      showPaid();
      if (!isHere.current) return;
      setNow({ ...STILL, paid: coins });
      playIfSeen("coinClaim");
    };
    falling.current = land;
    playIfSeen("fruitPick");
    setNow({ ...STILL, motion: "falls", held: tree });
    const timer = window.setTimeout(land, FALL_MS + (tree.waiting.length - 1) * NEXT_FALL_MS);
    if (lessMotion()) land();
  };

  const grow = async (): Promise<void> => {
    const answer = await ask(growTree(tree.step + 1), "asked");
    if (answer === null) return;
    onBalanceChange(answer.balance);
    setNow({ ...STILL, motion: "rises" });
    playIfSeen("treeGrow");
  };

  const does: Readonly<Record<TreePress, () => void>> = {
    collect: () => void collect(),
    ask: () => setNow({ ...STILL, phase: "asked" }),
    no: () => setNow(STILL),
    grow: () => void grow()
  };

  const press = (what: TreePress): void => {
    if (isAsking.current) return;
    // What still falls is down at once; the button that let it fall has nothing more to do.
    const land = falling.current;
    land?.();
    if (land === null || what !== "collect") does[what]();
  };

  return { now, tree: held ?? tree, press };
}

/** Whether the tree is on the page, and how to end the fall of its fruit: when the tree goes, that is over. */
function usePage() {
  const isHere = useRef(false);
  const falling = useRef<(() => void) | null>(null);

  useEffect(() => {
    isHere.current = true;
    soundEffects.loadPlace("daily");
    // What falls then, not now.
    const onLeave = (): void => falling.current?.();
    return () => {
      isHere.current = false;
      onLeave();
    };
  }, []);

  return { isHere, falling };
}
