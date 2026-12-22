/**
 * An icon of two files: the still one, and the one that moves under the pointer.
 * `name` is the class of the whole; its style sheet shows one picture or the other.
 */
export function MovingIcon({ name, still, moving }: { readonly name: string; readonly still: string; readonly moving: string }) {
  return (
    <span className={name} aria-hidden="true">
      <img className={`${name}Frame static`} src={still} alt="" />
      <img className={`${name}Frame animated`} src={moving} alt="" />
    </span>
  );
}
