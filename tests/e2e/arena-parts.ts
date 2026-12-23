import type { Page } from "@playwright/test";

/** What of the arena is cut off, scrolls sideways, or lies over something else of it. */
export function outOfPlace(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const layer = document.querySelector(".bossArena")!;
    const found: string[] = [];
    const width = document.documentElement.clientWidth;
    const compact = window.innerWidth <= 820 || window.innerHeight <= 680;
    const parts = [...layer.querySelectorAll<HTMLElement>(".cupDock, .bossHead > *, .bossCard, .bossChallengesHead, .bossChallenge, .bossSignIn, .bossPoints, .bossOutcome:not(:empty), .bossFailed")];
    if (!compact) parts.push(...document.querySelectorAll<HTMLElement>(".lobbyTopBar > *"));
    // The head is one row: what does not fit in it wraps out of sight.
    const head = layer.querySelector(".bossHead")!.getBoundingClientRect();
    for (const part of layer.querySelectorAll(".bossHead > *")) {
      const box = part.getBoundingClientRect();
      if (box.top < head.bottom && box.bottom > head.bottom) found.push(`${part.className || part.tagName} is cut by the head's edge`);
    }
    for (const part of layer.querySelectorAll<HTMLElement>("*")) {
      const written = [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
      const look = getComputedStyle(part);
      if (written && part.getClientRects().length > 0 && parseFloat(look.fontSize) < 14 && Number(look.fontWeight) > 400) found.push(`small and bold: ${part.textContent}`);
    }
    const shown = parts.filter((part) => part.parentElement?.className.includes("bossHead") !== true || part.getBoundingClientRect().top < head.bottom);
    const boxes = shown.map((part) => ({ name: part.className || part.tagName, box: part.getBoundingClientRect() }));
    for (const { name, box } of boxes) if (box.left < -0.5 || box.right > width + 0.5) found.push(`${name} is off the screen`);
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) {
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 0.5 && y > 0.5) found.push(`${a.name} over ${b.name}`);
      }
    });
    for (const part of layer.querySelectorAll<HTMLElement>(".bossCard *, .bossChallenge *, .bossPoints, .bossPoints *, .bossOutcome *, .bossBody, .bossPage")) {
      if (part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline") found.push(`${part.className || part.tagName} is wider than its room: ${part.textContent?.slice(0, 40)}`);
    }
    // Two things side by side in a challenge: its words, its coins and its button.
    for (const row of layer.querySelectorAll(".bossChallenge")) {
      const inside = [...row.children].map((child) => child.getBoundingClientRect());
      inside.forEach((a, index) => {
        for (const b of inside.slice(index + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) found.push("a challenge's parts overlap");
      });
    }
    return found;
  });
}
