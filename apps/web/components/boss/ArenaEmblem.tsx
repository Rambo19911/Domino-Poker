import { ARENA_EMBLEM_LOOP, ARENA_EMBLEM_SRC } from "../../lib/boss/bossArt";
import { LivePicture } from "../live/LivePicture";

/** The Boss Arena's emblem where it is large enough to be seen moving. */
export function ArenaEmblem({ className }: { readonly className?: string }) {
  return <LivePicture className={className} still={ARENA_EMBLEM_SRC} loop={ARENA_EMBLEM_LOOP} width={512} height={512} />;
}
