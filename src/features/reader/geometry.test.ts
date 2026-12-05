// Tests for the reader geometry helpers, written from docs/contracts/m4-reader.md.
import { describe, expect, it } from "vitest";
import type { Rect } from "@/lib/types";
import {
  type CssRect,
  type ViewportLike,
  clientRectsToPdfRects,
  mergeLineRects,
  pdfRectsToCss,
  viewportTransform,
} from "./geometry";

const LETTER: [number, number, number, number] = [0, 0, 612, 792];
const ROTATIONS = [0, 90, 180, 270] as const;
const SCALES = [0.5, 1, 1.75] as const;
const EPS = 1e-6;

function expectClose(actual: number[], expected: number[], eps = EPS) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => {
    expect(Math.abs(v - expected[i]), `index ${i}: got ${v}, want ${expected[i]}`).toBeLessThan(eps);
  });
}

function expectCssClose(actual: CssRect[], expected: CssRect[], eps = EPS) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((a, i) => {
    const e = expected[i];
    expectClose([a.left, a.top, a.width, a.height], [e.left, e.top, e.width, e.height], eps);
  });
}

function expectPdfClose(actual: Rect[], expected: Rect[], eps = EPS) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((a, i) => {
    const e = expected[i];
    expectClose([a.x1, a.y1, a.x2, a.y2], [e.x1, e.y1, e.x2, e.y2], eps);
  });
}

/** Apply the affine [a,b,c,d,e,f] like pdf.js Util.applyTransform. */
function apply(t: number[], x: number, y: number): [number, number] {
  return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
}

const css = (left: number, top: number, width: number, height: number): CssRect => ({
  left,
  top,
  width,
  height,
});

// ---------------------------------------------------------------------------
// viewportTransform
//
// Derivation (pdf.js PageViewport constructor, offsetX = offsetY = 0, dontFlip = false):
//   centerX = (vb[0] + vb[2]) / 2, centerY = (vb[1] + vb[3]) / 2
//   rotation   0: A= 1 B= 0 C= 0 D=-1      90: A= 0 B= 1 C= 1 D= 0
//   rotation 180: A=-1 B= 0 C= 0 D= 1     270: A= 0 B=-1 C=-1 D= 0
//   if A == 0 (90/270): offX = |centerY - vb[1]|*s, offY = |centerX - vb[0]|*s,
//                       width = |vb[3]-vb[1]|*s, height = |vb[2]-vb[0]|*s
//   else              : offX = |centerX - vb[0]|*s, offY = |centerY - vb[1]|*s,
//                       width = |vb[2]-vb[0]|*s, height = |vb[3]-vb[1]|*s
//   transform = [A*s, B*s, C*s, D*s,
//                offX - A*s*centerX - C*s*centerY,
//                offY - B*s*centerX - D*s*centerY]
//
// For vb = [0,0,612,792], s = 1 (centerX = 306, centerY = 396):
//   0°  : e = 306-306 = 0,            f = 396+396 = 792  -> [ 1, 0, 0,-1,   0, 792], 612x792
//   90° : e = 396-396 = 0,            f = 306-306 = 0    -> [ 0, 1, 1, 0,   0,   0], 792x612
//   180°: e = 306+306 = 612,          f = 396-396 = 0    -> [-1, 0, 0, 1, 612,   0], 612x792
//   270°: e = 396+396 = 792,          f = 306+306 = 612  -> [ 0,-1,-1, 0, 792, 612], 792x612
// Mapping (x, y) -> (a*x + c*y + e, b*x + d*y + f).
// ---------------------------------------------------------------------------

describe("viewportTransform", () => {
  it("matches the contract example for letter, scale 1, rotation 0", () => {
    const v = viewportTransform(LETTER, 1, 0);
    expectClose(v.transform, [1, 0, 0, -1, 0, 792]);
    expect(v.width).toBeCloseTo(612, 9);
    expect(v.height).toBeCloseTo(792, 9);
  });

  it("scales width, height and transform", () => {
    const v = viewportTransform(LETTER, 2, 0);
    expect(v.width).toBeCloseTo(1224, 9);
    expect(v.height).toBeCloseTo(1584, 9);
    expectClose(v.transform, [2, 0, 0, -2, 0, 1584]);
  });

  it.each([
    [0, [1, 0, 0, -1, 0, 792], 612, 792],
    [90, [0, 1, 1, 0, 0, 0], 792, 612],
    [180, [-1, 0, 0, 1, 612, 0], 612, 792],
    [270, [0, -1, -1, 0, 792, 612], 792, 612],
  ] as const)("rotation %i gives the pdf.js transform and size", (rot, t, w, h) => {
    const v = viewportTransform(LETTER, 1, rot);
    expectClose(v.transform, [...t]);
    expect(v.width).toBeCloseTo(w, 9);
    expect(v.height).toBeCloseTo(h, 9);
  });

  it("swaps width and height at 90 and 270 for any scale", () => {
    for (const s of SCALES) {
      for (const rot of [90, 270] as const) {
        const v = viewportTransform(LETTER, s, rot);
        expect(v.width).toBeCloseTo(792 * s, 9);
        expect(v.height).toBeCloseTo(612 * s, 9);
      }
    }
  });

  // PDF corners: BL (0,0), BR (612,0), TL (0,792), TR (612,792).
  it.each([
    // 0°: page is upright; PDF top-left is CSS top-left.
    [0, { BL: [0, 792], BR: [612, 792], TL: [0, 0], TR: [612, 0] }],
    // 90° clockwise: PDF bottom-left lands at CSS top-left, PDF top-left at CSS top-right.
    [90, { BL: [0, 0], BR: [0, 612], TL: [792, 0], TR: [792, 612] }],
    // 180°: upside down; PDF bottom-left at CSS top-right.
    [180, { BL: [612, 0], BR: [0, 0], TL: [612, 792], TR: [0, 792] }],
    // 270°: PDF bottom-left at CSS bottom-right, PDF top-left at CSS bottom-left.
    [270, { BL: [792, 612], BR: [792, 0], TL: [0, 612], TR: [0, 0] }],
  ] as const)("rotation %i maps page corners as pdf.js does", (rot, m) => {
    const v = viewportTransform(LETTER, 1, rot);
    expectClose(apply(v.transform, 0, 0), [...m.BL]);
    expectClose(apply(v.transform, 612, 0), [...m.BR]);
    expectClose(apply(v.transform, 0, 792), [...m.TL]);
    expectClose(apply(v.transform, 612, 792), [...m.TR]);
  });

  it("handles a viewBox with a non-zero origin", () => {
    // vb = [10,20,622,812]: centerX = 316, centerY = 416.
    // e = 306 - 316 = -10, f = 396 + 416 = 812 -> [1,0,0,-1,-10,812].
    const v = viewportTransform([10, 20, 622, 812], 1, 0);
    expectClose(v.transform, [1, 0, 0, -1, -10, 812]);
    expect(v.width).toBeCloseTo(612, 9);
    expect(v.height).toBeCloseTo(792, 9);
    expectClose(apply(v.transform, 10, 812), [0, 0]); // PDF top-left of the box -> CSS (0,0)
    expectClose(apply(v.transform, 622, 20), [612, 792]);
  });
});

// ---------------------------------------------------------------------------
// clientRectsToPdfRects / pdfRectsToCss
// ---------------------------------------------------------------------------

/** Sample rects that fit inside the viewport (in CSS px), relative to the page origin. */
function sampleRects(v: ViewportLike): CssRect[] {
  const w = v.width;
  const h = v.height;
  return [
    css(0.1 * w, 0.05 * h, 0.4 * w, 0.02 * h), // near the top
    css(0.5 * w, 0.5 * h, 0.3 * w, 0.03 * h), // middle
    css(0, 0, w, h), // the whole page
    css(12.25, 33.5, 7.125, 9.75), // small, odd fractions
  ];
}

describe("clientRectsToPdfRects / pdfRectsToCss round trip", () => {
  for (const rot of ROTATIONS) {
    for (const s of SCALES) {
      it(`round-trips at rotation ${rot}, scale ${s}`, () => {
        const v = viewportTransform(LETTER, s, rot);
        const r = sampleRects(v);
        const pdf = clientRectsToPdfRects(r, { left: 0, top: 0 }, v);
        expectCssClose(pdfRectsToCss(pdf, v), r);
      });

      it(`round-trips with a page offset at rotation ${rot}, scale ${s}`, () => {
        const v = viewportTransform(LETTER, s, rot);
        const r = sampleRects(v);
        const pageBox = { left: 137.5, top: -2048.25 }; // page scrolled up inside the viewer
        const client = r.map((c) => css(c.left + pageBox.left, c.top + pageBox.top, c.width, c.height));
        const pdf = clientRectsToPdfRects(client, pageBox, v);
        // Same PDF rects as with no offset...
        expectPdfClose(pdf, clientRectsToPdfRects(r, { left: 0, top: 0 }, v));
        // ...and back to page-relative CSS.
        expectCssClose(pdfRectsToCss(pdf, v), r);
      });
    }
  }

  it("returns empty arrays for empty input", () => {
    const v = viewportTransform(LETTER, 1, 0);
    expect(clientRectsToPdfRects([], { left: 0, top: 0 }, v)).toEqual([]);
    expect(pdfRectsToCss([], v)).toEqual([]);
  });
});

describe("orientation and normalisation", () => {
  it("a CSS rect near the top of an unrotated page has large PDF y", () => {
    const v = viewportTransform(LETTER, 1, 0);
    const [p] = clientRectsToPdfRects([css(72, 10, 100, 12)], { left: 0, top: 0 }, v);
    // CSS top 10..22 -> PDF y 792-22 .. 792-10.
    expectPdfClose([p], [{ x1: 72, y1: 770, x2: 172, y2: 782 }]);
    expect(p.y1).toBeGreaterThan(792 / 2);
  });

  it("accounts for scale when converting to PDF points", () => {
    const v = viewportTransform(LETTER, 2, 0);
    const pdf = clientRectsToPdfRects([css(144, 20, 200, 24)], { left: 0, top: 0 }, v);
    expectPdfClose(pdf, [{ x1: 72, y1: 770, x2: 172, y2: 782 }]);
  });

  it("clientRectsToPdfRects outputs are normalised for every rotation", () => {
    for (const rot of ROTATIONS) {
      for (const s of SCALES) {
        const v = viewportTransform(LETTER, s, rot);
        for (const p of clientRectsToPdfRects(sampleRects(v), { left: 0, top: 0 }, v)) {
          expect(p.x1).toBeLessThanOrEqual(p.x2);
          expect(p.y1).toBeLessThanOrEqual(p.y2);
        }
      }
    }
  });

  it("pdfRectsToCss normalises reversed input and yields non-negative sizes", () => {
    for (const rot of ROTATIONS) {
      const v = viewportTransform(LETTER, 1.75, rot);
      const out = pdfRectsToCss([{ x1: 300, y1: 700, x2: 100, y2: 650 }], v);
      expect(out[0].width).toBeGreaterThanOrEqual(0);
      expect(out[0].height).toBeGreaterThanOrEqual(0);
      const normal = pdfRectsToCss([{ x1: 100, y1: 650, x2: 300, y2: 700 }], v);
      expectCssClose(out, normal);
    }
  });

  it.each([
    // PDF rect x 0..100, y 0..50 (bottom-left corner of the page).
    [0, css(0, 742, 100, 50)], // y' = 792 - y
    [90, css(0, 0, 50, 100)], // x' = y, y' = x
    [180, css(512, 0, 100, 50)], // x' = 612 - x, y' = y
    [270, css(742, 512, 50, 100)], // x' = 792 - y, y' = 612 - x
  ] as const)("pdfRectsToCss places a bottom-left PDF rect correctly at rotation %i", (rot, expected) => {
    const v = viewportTransform(LETTER, 1, rot);
    expectCssClose(pdfRectsToCss([{ x1: 0, y1: 0, x2: 100, y2: 50 }], v), [expected]);
  });

  it("works with a pdf.js-style viewport object (only width/height/transform used)", () => {
    const v: ViewportLike = { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] };
    expectCssClose(pdfRectsToCss([{ x1: 72, y1: 770, x2: 172, y2: 782 }], v), [css(72, 10, 100, 12)]);
  });
});

// ---------------------------------------------------------------------------
// mergeLineRects
// ---------------------------------------------------------------------------

describe("mergeLineRects", () => {
  it("returns empty for empty input", () => {
    expect(mergeLineRects([])).toEqual([]);
  });

  it("drops rects with width or height <= 0.5", () => {
    const out = mergeLineRects([
      css(0, 0, 0.5, 10),
      css(100, 0, 20, 0.5),
      css(200, 0, 0, 0),
      css(300, 0, 0.6, 10),
    ]);
    expectCssClose(out, [css(300, 0, 0.6, 10)]);
  });

  it("drops rects contained in another", () => {
    const out = mergeLineRects([css(10, 5, 20, 10), css(0, 0, 100, 20), css(0, 0, 100, 20)]);
    // Exact duplicates contain each other: exactly one copy must survive.
    expectCssClose(out, [css(0, 0, 100, 20)]);
  });

  it("merges same-line neighbours with a gap of exactly the tolerance", () => {
    const out = mergeLineRects([css(0, 0, 50, 10), css(53, 0, 40, 10)]);
    expectCssClose(out, [css(0, 0, 93, 10)]);
  });

  it("keeps same-line rects with gap 3.5 separate", () => {
    const out = mergeLineRects([css(0, 0, 50, 10), css(53.5, 0, 40, 10)]);
    expectCssClose(out, [css(0, 0, 50, 10), css(53.5, 0, 40, 10)]);
  });

  it("merges horizontally overlapping same-line rects into the bounding box", () => {
    const out = mergeLineRects([css(0, 0, 50, 10), css(40, 1, 30, 10)]);
    expectCssClose(out, [css(0, 0, 70, 11)]);
  });

  it("respects a custom tolerance", () => {
    expectCssClose(mergeLineRects([css(0, 0, 50, 10), css(54, 0, 40, 10)], 5), [css(0, 0, 94, 10)]);
    expect(mergeLineRects([css(0, 0, 50, 10), css(52, 0, 40, 10)], 1)).toHaveLength(2);
  });

  it("does not merge rects whose vertical overlap is < 50% of the smaller height", () => {
    // Overlap 4 of 10 = 40%.
    const out = mergeLineRects([css(0, 0, 50, 10), css(52, 6, 40, 10)]);
    expectCssClose(out, [css(0, 0, 50, 10), css(52, 6, 40, 10)]);
  });

  it("merges at exactly 50% vertical overlap", () => {
    const out = mergeLineRects([css(0, 0, 50, 10), css(52, 5, 40, 10)]);
    expectCssClose(out, [css(0, 0, 92, 15)]);
  });

  it("measures overlap against the smaller height", () => {
    // Small rect fully inside the tall rect's vertical span: 8/8 = 100% (but only 40% of 20).
    const out = mergeLineRects([css(0, 0, 50, 20), css(52, 0, 40, 8)]);
    expectCssClose(out, [css(0, 0, 92, 20)]);
  });

  it("does not merge rects on different lines", () => {
    const out = mergeLineRects([css(0, 0, 50, 10), css(0, 14, 50, 10)]);
    expectCssClose(out, [css(0, 0, 50, 10), css(0, 14, 50, 10)]);
  });

  it("merges chains of 3+ rects regardless of input order", () => {
    // a-c are 36 apart; only via b (gap 3 each side) do they join.
    const out = mergeLineRects([css(66, 0, 30, 10), css(0, 0, 30, 10), css(33, 0, 30, 10)]);
    expectCssClose(out, [css(0, 0, 96, 10)]);
    const four = mergeLineRects([
      css(99, 0, 30, 10),
      css(33, 0, 30, 10),
      css(66, 0, 30, 10),
      css(0, 0, 30, 10),
    ]);
    expectCssClose(four, [css(0, 0, 129, 10)]);
  });

  it("is stable: merging the output again changes nothing", () => {
    const input = [
      css(66, 0, 30, 10),
      css(0, 0, 30, 10),
      css(33, 1, 30, 10),
      css(0, 20, 40, 10),
      css(43, 20, 40, 10),
      css(200, 20, 10, 10),
    ];
    const once = mergeLineRects(input);
    expectCssClose(mergeLineRects(once), once);
  });

  it("sorts output by top, then left", () => {
    const out = mergeLineRects([
      css(0, 40, 50, 10),
      css(200, 0, 50, 10),
      css(0, 0, 50, 10),
      css(100, 20, 50, 10),
      css(0, 20, 50, 10),
    ]);
    expectCssClose(out, [
      css(0, 0, 50, 10),
      css(200, 0, 50, 10),
      css(0, 20, 50, 10),
      css(100, 20, 50, 10),
      css(0, 40, 50, 10),
    ]);
  });

  it("handles a realistic multi-line selection", () => {
    // Line 1: three word spans with small gaps plus a tiny artefact; line 2: one span.
    const out = mergeLineRects([
      css(72, 100, 40, 12),
      css(114, 100.5, 30, 11.5),
      css(146, 100, 60, 12),
      css(150, 102, 0.3, 8), // zero-width artefact
      css(72, 116, 120, 12),
    ]);
    expectCssClose(out, [css(72, 100, 134, 12), css(72, 116, 120, 12)]);
  });

  it("does not mutate its input", () => {
    const input = [css(53, 0, 40, 10), css(0, 0, 50, 10)];
    const copy = input.map((r) => ({ ...r }));
    mergeLineRects(input);
    expect(input).toEqual(copy);
  });
});
