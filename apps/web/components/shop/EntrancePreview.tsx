"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useLayoutEffect, useRef } from "react";

import { crystalMoves } from "../../lib/crystal/motion";
import { askForGate, crestHere, isGateHere } from "../../lib/entrance/gatePictures";
import { GATE_MS } from "../../lib/entrance/gates";
import { raiseGate, type GateScene } from "../../lib/entrance/gateScene";
import { useEarnedTitle, useLoadout } from "../../lib/store/LoadoutContext";
import { picturePath } from "../../lib/store/shopArt";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { PlayerAvatar } from "../PlayerAvatar";
import type { PreviewProps, ShopPlayer } from "./ItemPreview";
import { useSlamsPlayed } from "./SlamPreview";

/** The player as they come to a table: played as a slam is, and a still picture where tables play none. */
export function EntrancePreview({ item, player, again }: PreviewProps) {
  const worn = useLoadout();
  const title = useEarnedTitle();
  const isPlayed = useSlamsPlayed() && crystalMoves();
  if (item === null) return <PlayerAvatar place="shop" src={player.avatarSrc} loadout={worn} name={player.name} title={title} />;
  if (!isPlayed) return <img className="shopPreviewArt" src={picturePath(item.id)} alt="" draggable={false} />;
  return <GateOf key={again} player={player} worn={worn} title={title} />;
}

/** Their place at the table, and the gate that rises on it as soon as its pictures have come. */
function GateOf({ player: { name, avatarSrc }, worn, title }: { readonly player: ShopPlayer; readonly worn: PublicLoadout; readonly title: string | null }) {
  const stage = useRef<HTMLDivElement>(null);
  const crest = useWornCrest(worn)?.code ?? null;
  useLayoutEffect(() => {
    const avatar = stage.current!.querySelector<HTMLElement>(".playerProfileWrap")!;
    let scene: GateScene | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;
    const end = (): void => {
      isOver = true;
      clearTimeout(timer);
      scene?.end();
      delete avatar.dataset.entrance;
    };
    avatar.dataset.entrance = "awaited";
    void askForGate(crest).then(() => {
      if (isOver) return;
      if (!isGateHere()) return end();
      scene = raiseGate(stage.current!, avatar, { name, crest: crestHere(crest) });
      timer = setTimeout(end, GATE_MS);
    });
    return end;
  }, [name, crest]);
  return (
    <div ref={stage} className="gateStage">
      <PlayerAvatar place="table" src={avatarSrc} loadout={worn} name={name} title={title} />
    </div>
  );
}
