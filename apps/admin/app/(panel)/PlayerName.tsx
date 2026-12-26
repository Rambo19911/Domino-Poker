import Link from "next/link";

import { playerHref } from "@/lib/format";

/** A player by name, with the way to the page. An account that is gone has only its id. */
export function PlayerName({ id, name }: { readonly id: string; readonly name: string | undefined }) {
  return name === undefined ? <code>{`player ${id}`}</code> : <Link href={playerHref(id)}>{name}</Link>;
}
