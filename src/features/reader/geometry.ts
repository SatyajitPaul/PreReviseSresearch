// Contract stubs (docs/contracts/m4-reader.md). Implemented by frontend-dev, tested by test-engineer.
import type { Rect } from "@/lib/types";

export interface CssRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** pdf.js `PageViewport` satisfies this interface. */
export interface ViewportLike {
  width: number;
  height: number;
  /** Affine [a, b, c, d, e, f] mapping PDF user space -> CSS px (same as pdf.js PageViewport.transform). */
  transform: number[];
}

/** Same math as pdf.js PageViewport (offsetX = offsetY = 0, dontFlip = false). */
export function viewportTransform(
  _viewBox: [number, number, number, number],
  _scale: number,
  _rotation: 0 | 90 | 180 | 270,
): ViewportLike {
  throw new Error("not implemented");
}

/** Client rects (e.g. Range.getClientRects()) -> normalised PDF rects. */
export function clientRectsToPdfRects(
  _rects: CssRect[],
  _pageBox: { left: number; top: number },
  _viewport: ViewportLike,
): Rect[] {
  throw new Error("not implemented");
}

/** PDF rects -> normalised CSS rects relative to the page's top-left. */
export function pdfRectsToCss(_rects: Rect[], _viewport: ViewportLike): CssRect[] {
  throw new Error("not implemented");
}

/** Clean up selection rects: drop tiny/contained ones, merge same-line neighbours. */
export function mergeLineRects(_rects: CssRect[], _tolerance = 3): CssRect[] {
  throw new Error("not implemented");
}
