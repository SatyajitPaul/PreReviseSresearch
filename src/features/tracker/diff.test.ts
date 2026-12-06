// Tests for the side-by-side diff layout, written from docs/contracts/m7-tracker.md
// before the implementation existed.
import { describe, expect, it } from "vitest";
import type { DiffLine } from "../../lib/types";
import { toSideBySide, type SideCell } from "./diff";

const hunk = (text: string): DiffLine => ({ kind: "hunk", oldLine: null, newLine: null, text });
const ctx = (o: number, n: number, text: string): DiffLine => ({ kind: "context", oldLine: o, newLine: n, text });
const del = (o: number, text: string): DiffLine => ({ kind: "del", oldLine: o, newLine: null, text });
const add = (n: number, text: string): DiffLine => ({ kind: "add", oldLine: null, newLine: n, text });

const EMPTY: SideCell = { line: null, text: "", kind: "empty" };

describe("toSideBySide", () => {
  it("returns no rows for no lines", () => {
    expect(toSideBySide([])).toEqual([]);
  });

  it("turns a hunk header into a hunk row with empty cells", () => {
    const rows = toSideBySide([hunk("@@ -2,7 +2,7 @@")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].hunk).toBe("@@ -2,7 +2,7 @@");
    expect(rows[0].left).toEqual(EMPTY);
    expect(rows[0].right).toEqual(EMPTY);
  });

  it("shows context on both sides with old/new line numbers", () => {
    const rows = toSideBySide([ctx(4, 6, "same line")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].left).toEqual({ line: 4, text: "same line", kind: "context" });
    expect(rows[0].right).toEqual({ line: 6, text: "same line", kind: "context" });
    expect(rows[0].hunk).toBeUndefined();
  });

  it("pairs a single del with a single add", () => {
    const rows = toSideBySide([del(5, "line5"), add(5, "LINE5")]);
    expect(rows).toHaveLength(1);
    expect(rows[0].left).toEqual({ line: 5, text: "line5", kind: "del" });
    expect(rows[0].right).toEqual({ line: 5, text: "LINE5", kind: "add" });
    expect(rows[0].hunk).toBeUndefined();
  });

  it("pairs equal del/add runs row by row", () => {
    const rows = toSideBySide([del(1, "a"), del(2, "b"), add(1, "A"), add(2, "B")]);
    expect(rows.map((r) => [r.left.text, r.right.text])).toEqual([
      ["a", "A"],
      ["b", "B"],
    ]);
    expect(rows.map((r) => [r.left.line, r.right.line])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it("gives leftover dels an empty right cell", () => {
    const rows = toSideBySide([del(1, "a"), del(2, "b"), del(3, "c"), add(1, "A")]);
    expect(rows).toHaveLength(3);
    expect(rows[0].left).toEqual({ line: 1, text: "a", kind: "del" });
    expect(rows[0].right).toEqual({ line: 1, text: "A", kind: "add" });
    expect(rows[1].left).toEqual({ line: 2, text: "b", kind: "del" });
    expect(rows[1].right).toEqual(EMPTY);
    expect(rows[2].left).toEqual({ line: 3, text: "c", kind: "del" });
    expect(rows[2].right).toEqual(EMPTY);
  });

  it("gives leftover adds an empty left cell", () => {
    const rows = toSideBySide([del(4, "x"), add(4, "X"), add(5, "Y"), add(6, "Z")]);
    expect(rows).toHaveLength(3);
    expect(rows[0].left).toEqual({ line: 4, text: "x", kind: "del" });
    expect(rows[0].right).toEqual({ line: 4, text: "X", kind: "add" });
    expect(rows[1].left).toEqual(EMPTY);
    expect(rows[1].right).toEqual({ line: 5, text: "Y", kind: "add" });
    expect(rows[2].left).toEqual(EMPTY);
    expect(rows[2].right).toEqual({ line: 6, text: "Z", kind: "add" });
  });

  it("handles pure additions and pure deletions (new / deleted files)", () => {
    const added = toSideBySide([hunk("@@ -0,0 +1,2 @@"), add(1, "one"), add(2, "two")]);
    expect(added).toHaveLength(3);
    expect(added.slice(1).map((r) => r.left)).toEqual([EMPTY, EMPTY]);
    expect(added.slice(1).map((r) => r.right.line)).toEqual([1, 2]);

    const removed = toSideBySide([hunk("@@ -1,2 +0,0 @@"), del(1, "one"), del(2, "two")]);
    expect(removed).toHaveLength(3);
    expect(removed.slice(1).map((r) => r.right)).toEqual([EMPTY, EMPTY]);
    expect(removed.slice(1).map((r) => r.left.line)).toEqual([1, 2]);
  });

  it("does not pair runs across a context line", () => {
    const rows = toSideBySide([del(1, "a"), ctx(2, 1, "keep"), add(2, "b")]);
    expect(rows).toHaveLength(3);
    expect(rows[0].left.kind).toBe("del");
    expect(rows[0].right).toEqual(EMPTY);
    expect(rows[1].left.kind).toBe("context");
    expect(rows[2].left).toEqual(EMPTY);
    expect(rows[2].right.kind).toBe("add");
  });

  it("does not pair runs across a hunk header", () => {
    const rows = toSideBySide([del(1, "a"), hunk("@@ -9,1 +9,1 @@"), add(9, "b")]);
    expect(rows).toHaveLength(3);
    expect(rows[0].right).toEqual(EMPTY);
    expect(rows[1].hunk).toBe("@@ -9,1 +9,1 @@");
    expect(rows[2].left).toEqual(EMPTY);
  });

  it("does not pair an add run that comes before a del run", () => {
    // Literal reading: only "a run of del followed by a run of add" pairs up.
    const rows = toSideBySide([add(1, "new"), del(1, "old")]);
    expect(rows).toHaveLength(2);
    expect(rows[0].left).toEqual(EMPTY);
    expect(rows[0].right).toEqual({ line: 1, text: "new", kind: "add" });
    expect(rows[1].left).toEqual({ line: 1, text: "old", kind: "del" });
    expect(rows[1].right).toEqual(EMPTY);
  });

  it("lays out a realistic multi-hunk diff", () => {
    const lines: DiffLine[] = [
      hunk("@@ -2,7 +2,7 @@"),
      ctx(2, 2, "line2"),
      ctx(3, 3, "line3"),
      ctx(4, 4, "line4"),
      del(5, "line5"),
      add(5, "LINE5"),
      ctx(6, 6, "line6"),
      ctx(7, 7, "line7"),
      ctx(8, 8, "line8"),
      hunk("@@ -20,3 +20,4 @@"),
      ctx(20, 20, "line20"),
      add(21, "inserted"),
      ctx(21, 22, "line21"),
      ctx(22, 23, "line22"),
    ];
    const rows = toSideBySide(lines);
    expect(rows).toHaveLength(13);
    expect(rows.filter((r) => r.hunk !== undefined).map((r) => r.hunk)).toEqual([
      "@@ -2,7 +2,7 @@",
      "@@ -20,3 +20,4 @@",
    ]);
    expect(rows[4].left).toEqual({ line: 5, text: "line5", kind: "del" });
    expect(rows[4].right).toEqual({ line: 5, text: "LINE5", kind: "add" });
    expect(rows[10].left).toEqual(EMPTY);
    expect(rows[10].right).toEqual({ line: 21, text: "inserted", kind: "add" });
    expect(rows[11].left).toEqual({ line: 21, text: "line21", kind: "context" });
    expect(rows[11].right).toEqual({ line: 22, text: "line21", kind: "context" });
  });

  it("keeps empty-text lines (blank source lines) as real cells", () => {
    const rows = toSideBySide([ctx(1, 1, ""), del(2, ""), add(2, "x")]);
    expect(rows[0].left).toEqual({ line: 1, text: "", kind: "context" });
    expect(rows[1].left).toEqual({ line: 2, text: "", kind: "del" });
    expect(rows[1].right).toEqual({ line: 2, text: "x", kind: "add" });
  });
});
