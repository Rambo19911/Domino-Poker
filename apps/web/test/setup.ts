// A browser tells an element's computed `transform` as a matrix, in pixels. happy-dom gives
// back what the style sheet says, `translate(-50%)`, and then cannot read it. Nothing is laid
// out there, so an element has no size, and any part of its size is no pixels.
if ("DOMMatrix" in globalThis) {
  const Read = globalThis.DOMMatrix;
  globalThis.DOMMatrix = class extends Read {
    constructor(init?: string | number[]) {
      super(typeof init === "string" ? init.replace(/-?[\d.]+%/gu, "0px") : init);
    }
  };
}
