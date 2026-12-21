import { SCREENSHOT_WIDTHS, screenshotSrc, type PublicImage } from "../../lib/publicScreenshots";

/**
 * A screenshot on a public page, with its caption.
 *
 * Parasts `<img>` ar `srcSet`, nevis `next/image`: WebP faili jau ir sagatavoti divos
 * izmēros, tāpēc izpildlaika optimizators un tā slodze uz VPS nedod neko klāt.
 * (`next/image` arī renderētu HTML serverī — tā nav atšķirība.) `width`/`height` novērš
 * izkārtojuma lēkāšanu (CLS). `alt` apraksta attēlu tiem, kas to neredz, un APZINĀTI
 * nedublē redzamo parakstu.
 */
export function PublicFigure({ image }: { readonly image: PublicImage }) {
  return (
    <figure className="publicFigure">
      <img
        src={screenshotSrc(image.slug, image.width)}
        srcSet={SCREENSHOT_WIDTHS.map((width) => `${screenshotSrc(image.slug, width)} ${width}w`).join(", ")}
        sizes="(max-width: 720px) 100vw, 640px"
        width={image.width}
        height={image.height}
        alt={image.alt}
        loading="lazy"
        decoding="async"
      />
      <figcaption>{image.caption}</figcaption>
    </figure>
  );
}
