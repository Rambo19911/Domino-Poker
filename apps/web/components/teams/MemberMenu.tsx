"use client";

import { useEffect, type ComponentType } from "react";

import type { MemberDeed } from "../../lib/teams/model";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import type { OneWindow } from "../../lib/teams/useOneWindow";
import { MoreMenu } from "../friends/MoreMenu";
import { Presence } from "../usePresence";
import { GiveDialog } from "./GiveDialog";
import { HandOverDialog, LeaveDialog, RemoveDialog } from "./LeaveDialog";

export type Mate = InTeam["members"][number];

/** What the window of a deed is given: all its part has, and whom it is about, as they are now. */
export interface MemberWindowProps extends PartProps<InTeam> {
  readonly mate: Mate;
  /** It is done: the window goes without a sound. */
  readonly onDone: () => void;
  /** The player closes it. */
  readonly onClose: () => void;
}

/** The window each deed goes on in. A deed that has none here is offered nowhere: neither in a menu nor beside a name. */
export const MEMBER_WINDOWS: { [Of in MemberDeed]?: ComponentType<MemberWindowProps> } = { give: GiveDialog, leader: HandOverDialog, remove: RemoveDialog, leave: LeaveDialog };

const WORDS = { give: "giveCoins", leader: "makeLeader", remove: "remove", leave: "leaveTeam" } as const;

/** What can be chosen about a member: the server lets the player do it, and it has a window. */
export const deedsFor = ({ deeds }: Mate): readonly MemberDeed[] => deeds.filter((deed) => MEMBER_WINDOWS[deed] !== undefined);

export interface MemberMenuProps extends Pick<PartProps<InTeam>, "t" | "playClick"> {
  readonly mate: Mate;
  readonly onPick: (deed: MemberDeed) => void;
}

/** Three dots beside a member, where there is something to choose. */
export function MemberMenu({ mate, t, playClick, onPick }: MemberMenuProps) {
  const deeds = deedsFor(mate);
  if (deeds.length === 0) return null;
  const items = deeds.map((deed) => ({ label: t(WORDS[deed]), isDanger: deed === "remove" || deed === "leave", onPress: () => onPick(deed) }));
  return <MoreMenu label={t("memberMore", { name: mate.player.name })} items={items} playClick={playClick} />;
}

/** Which window is open, and about whom. */
export interface Picked {
  readonly deed: MemberDeed;
  /** Their public key. */
  readonly u: string;
}

/** The window that was chosen. It closes by itself once the deed is done or can not be done any more: they have left, or somebody else leads. */
export function MemberWindow({ window: { open: picked, nth, close }, ...part }: PartProps<InTeam> & { readonly window: OneWindow<Picked> }) {
  const mate = picked === null ? undefined : part.state.members.find(({ player }) => player.u === picked.u);
  const isOver = picked !== null && !mate?.deeds.includes(picked.deed);
  useEffect(() => {
    if (isOver) close();
  });
  const closeByHand = (): void => {
    part.playClick();
    close();
  };
  const Window = picked === null || isOver ? undefined : MEMBER_WINDOWS[picked.deed];
  return (
    <OverLayer>
      <Presence open={Window !== undefined}>{Window === undefined || mate === undefined ? null : <Window key={nth} {...part} mate={mate} onDone={close} onClose={closeByHand} />}</Presence>
    </OverLayer>
  );
}
