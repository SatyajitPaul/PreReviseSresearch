// Contract: docs/contracts/m4-reader.md. Implemented by frontend-dev, tested by test-engineer.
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

/** Turn -0 into 0 so results compare cleanly with `toEqual`. */
const z = (v: number) => (v === 0 ? 0 : v);

/** Same math as pdf.js PageViewport (offsetX = offsetY = 0, dontFlip = false). */
export function viewportTransform(
  viewBox: [number, number, number, number],
  scale: number,
  rotation: 0 | 90 | 180 | 270,
): ViewportLike {
  const centerX = (viewBox[2] + viewBox[0]) / 2;
  const centerY = (viewBox[3] + viewBox[1]) / 2;
  let rotateA: number, rotateB: number, rotateC: number, rotateD: number;
  let rot = rotation % 360;
  if (rot < 0) rot += 360;
  switch (rot) {
    case 180:
      [rotateA, rotateB, rotateC, rotateD] = [-1, 0, 0, 1];
      break;
    case 90:
      [rotateA, rotateB, rotateC, rotateD] = [0, 1, 1, 0];
      break;
    case 270:
      [rotateA, rotateB, rotateC, rotateD] = [0, -1, -1, 0];
      break;
    case 0:
      [rotateA, rotateB, rotateC, rotateD] = [1, 0, 0, -1];
      break;
    default:
      throw new Error("viewportTransform: rotation must be a multiple of 90 degrees");
  }
  let offsetCanvasX: number, offsetCanvasY: number, width: number, height: number;
  if (rotateA === 0) {
    offsetCanvasX = Math.abs(centerY - viewBox[1]) * scale;
    offsetCanvasY = Math.abs(centerX - viewBox[0]) * scale;
    width = (viewBox[3] - viewBox[1]) * scale;
    height = (viewBox[2] - viewBox[0]) * scale;
  } else {
    offsetCanvasX = Math.abs(centerX - viewBox[0]) * scale;
    offsetCanvasY = Math.abs(centerY - viewBox[1]) * scale;
    width = (viewBox[2] - viewBox[0]) * scale;
    height = (viewBox[3] - viewBox[1]) * scale;
  }
  const transform = [
    rotateA * scale,
    rotateB * scale,
    rotateC * scale,
    rotateD * scale,
    offsetCanvasX - rotateA * scale * centerX - rotateC * scale * centerY,
    offsetCanvasY - rotateB * scale * centerX - rotateD * scale * centerY,
  ].map(z);
  return { width, height, transform };
}

function cornersBox(pts: [number, number][]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/** Client rects (e.g. Range.getClientRects()) -> normalised PDF rects. */
export function clientRectsToPdfRects(
  rects: CssRect[],
  pageBox: { left: number; top: number },
  viewport: ViewportLike,
): Rect[] {
  const [a, b, c, d, e, f] = viewport.transform;
  const det = a * d - b * c;
  if (det === 0) return [];
  const inv = (x: number, y: number): [number, number] => {
    const dx = x - e;
    const dy = y - f;
    return [(d * dx - c * dy) / det, (-b * dx + a * dy) / det];
  };
  return rects.map((r) => {
    const l = r.left - pageBox.left;
    const t = r.top - pageBox.top;
    const rr = l + r.width;
    const bb = t + r.height;
    const box = cornersBox([inv(l, t), inv(rr, t), inv(l, bb), inv(rr, bb)]);
    return { x1: z(box.minX), y1: z(box.minY), x2: z(box.maxX), y2: z(box.maxY) };
  });
}

/** PDF rects -> normalised CSS rects relative to the page's top-left. */
export function pdfRectsToCss(rects: Rect[], viewport: ViewportLike): CssRect[] {
  const [a, b, c, d, e, f] = viewport.transform;
  const fwd = (x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f];
  return rects.map((r) => {
    const box = cornersBox([fwd(r.x1, r.y1), fwd(r.x2, r.y1), fwd(r.x1, r.y2), fwd(r.x2, r.y2)]);
    return {
      left: z(box.minX),
      top: z(box.minY),
      width: z(box.maxX - box.minX),
      height: z(box.maxY - box.minY),
    };
  });
}

const right = (r: CssRect) => r.left + r.width;
const bottom = (r: CssRect) => r.top + r.height;

function contains(outer: CssRect, inner: CssRect) {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    right(outer) >= right(inner) &&
    bottom(outer) >= bottom(inner)
  );
}

function sameRect(p: CssRect, q: CssRect) {
  return p.left === q.left && p.top === q.top && p.width === q.width && p.height === q.height;
}

function bbox(p: CssRect, q: CssRect): CssRect {
  const left = Math.min(p.left, q.left);
  const top = Math.min(p.top, q.top);
  return {
    left,
    top,
    width: Math.max(right(p), right(q)) - left,
    height: Math.max(bottom(p), bottom(q)) - top,
  };
}

/** Clean up selection rects: drop tiny/contained ones, merge same-line neighbours. */
export function mergeLineRects(rects: CssRect[], tolerance = 3): CssRect[] {
  // 1. Drop degenerate rects.
  const sized = rects
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .map((r) => ({ left: r.left, top: r.top, width: r.width, height: r.height }));

  // 2. Drop rects fully contained in another one (of exact duplicates, keep the first).
  const kept = sized.filter(
    (r, i) => !sized.some((o, j) => j !== i && contains(o, r) && (!sameRect(o, r) || j < i)),
  );

  // 3 + 4. Merge same-line rects that touch, overlap or are within `tolerance`, until stable.
  const out = kept;
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const p = out[i];
        const q = out[j];
        const vOverlap = Math.min(bottom(p), bottom(q)) - Math.max(p.top, q.top);
        if (vOverlap < 0.5 * Math.min(p.height, q.height)) continue;
        const gap = Math.max(p.left, q.left) - Math.min(right(p), right(q));
        if (gap > tolerance) continue;
        out[i] = bbox(p, q);
        out.splice(j, 1);
        changed = true;
        break outer;
      }
    }
  }

  // 5. Reading order.
  return out.sort((p, q) => p.top - q.top || p.left - q.left);
}
