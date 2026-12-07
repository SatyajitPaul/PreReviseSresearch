import { beforeEach, describe, expect, it } from "vitest";
import {
  findCollectionDropTarget,
  formatDragLabel,
  hasExceededDragThreshold,
  resolveDraggedIds,
  useInternalDrag,
} from "./internalDrag";

function mockElement(
  closestResult: { getAttribute: (name: string) => string | null } | null,
): Element {
  return {
    closest: (selector: string) => (selector === "[data-collection-drop]" ? closestResult : null),
  } as unknown as Element;
}

describe("hasExceededDragThreshold", () => {
  it("returns false for movements strictly under default 6px threshold", () => {
    expect(hasExceededDragThreshold(100, 100, 100, 100)).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 105, 100)).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 100, 95)).toBe(false);
    expect(hasExceededDragThreshold(0, 0, 4, 4)).toBe(false); // hypot(4, 4) ≈ 5.66
  });

  it("returns true at or beyond default 6px threshold", () => {
    expect(hasExceededDragThreshold(100, 100, 106, 100)).toBe(true);
    expect(hasExceededDragThreshold(100, 100, 100, 94)).toBe(true);
    expect(hasExceededDragThreshold(0, 0, 5, 4)).toBe(true); // hypot(5, 4) ≈ 6.40
    expect(hasExceededDragThreshold(10, 20, -2, 8)).toBe(true);
  });

  it("respects custom threshold values", () => {
    expect(hasExceededDragThreshold(0, 0, 3, 4, 5)).toBe(true);
    expect(hasExceededDragThreshold(0, 0, 3, 4, 6)).toBe(false);
    expect(hasExceededDragThreshold(0, 0, 0, 0, 0)).toBe(true);
  });
});

describe("resolveDraggedIds", () => {
  it("drags the entire selection when the dragged row is already selected", () => {
    const selected = [2, 5, 9];
    const resolved = resolveDraggedIds(5, selected);
    expect(resolved).toEqual([2, 5, 9]);
    // Returns a defensive copy so mutating result does not mutate selection
    resolved.push(99);
    expect(selected).toEqual([2, 5, 9]);
  });

  it("drags only the clicked row when it is not in the current selection", () => {
    expect(resolveDraggedIds(7, [2, 5, 9])).toEqual([7]);
    expect(resolveDraggedIds(7, [])).toEqual([7]);
  });
});

describe("formatDragLabel", () => {
  it("formats multi-item selections as a count", () => {
    expect(formatDragLabel([1, 2, 3], "Ignored Title")).toBe("3 papers");
    expect(formatDragLabel([10, 20])).toBe("2 papers");
  });

  it("uses the trimmed title for a single paper and truncates long titles", () => {
    expect(formatDragLabel([1], "  Attention Is All You Need  ")).toBe(
      "Attention Is All You Need",
    );
    const longTitle =
      "A Very Long Academic Paper Title That Should Definitely Be Truncated Cleanly";
    const formatted = formatDragLabel([1], longTitle);
    expect(formatted.endsWith("…")).toBe(true);
    expect(formatted.length).toBeLessThanOrEqual(42);
  });

  it("falls back gracefully when title is missing or blank, and handles empty ids", () => {
    expect(formatDragLabel([1])).toBe("1 paper");
    expect(formatDragLabel([1], "   ")).toBe("1 paper");
    expect(formatDragLabel([], "Anything")).toBe("");
  });
});

describe("findCollectionDropTarget", () => {
  it("extracts a valid integer collection id from the closest drop target", () => {
    const el = mockElement({ getAttribute: (name) => (name === "data-collection-drop" ? "42" : null) });
    expect(findCollectionDropTarget(el)).toBe(42);

    const padded = mockElement({ getAttribute: () => " 7 " });
    expect(findCollectionDropTarget(padded)).toBe(7);
  });

  it("returns null for missing, non-matching, or invalid attributes", () => {
    expect(findCollectionDropTarget(null)).toBeNull();
    expect(findCollectionDropTarget(mockElement(null))).toBeNull();
    expect(findCollectionDropTarget(mockElement({ getAttribute: () => null }))).toBeNull();
    expect(findCollectionDropTarget(mockElement({ getAttribute: () => "" }))).toBeNull();
    expect(findCollectionDropTarget(mockElement({ getAttribute: () => "abc" }))).toBeNull();
    expect(findCollectionDropTarget(mockElement({ getAttribute: () => "12px" }))).toBeNull();
    expect(findCollectionDropTarget(mockElement({ getAttribute: () => "-3" }))).toBeNull();
  });
});

describe("useInternalDrag store lifecycle", () => {
  beforeEach(() => {
    useInternalDrag.getState().clear();
  });

  it("starts with idle empty state", () => {
    const state = useInternalDrag.getState();
    expect(state.draggingIds).toEqual([]);
    expect(state.label).toBe("");
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(state.overCollectionId).toBeNull();
  });

  it("transitions through start -> move -> clear cleanly", () => {
    const ids = [11, 22];
    useInternalDrag.getState().start(ids, "2 papers", 120, 240);
    ids.push(33); // Ensure store copied the input array

    let state = useInternalDrag.getState();
    expect(state.draggingIds).toEqual([11, 22]);
    expect(state.label).toBe("2 papers");
    expect(state.x).toBe(120);
    expect(state.y).toBe(240);
    expect(state.overCollectionId).toBeNull();

    useInternalDrag.getState().move(85, 310, 5);
    state = useInternalDrag.getState();
    expect(state.x).toBe(85);
    expect(state.y).toBe(310);
    expect(state.overCollectionId).toBe(5);
    expect(state.draggingIds).toEqual([11, 22]);
    expect(state.label).toBe("2 papers");

    useInternalDrag.getState().move(90, 350, null);
    state = useInternalDrag.getState();
    expect(state.overCollectionId).toBeNull();
    expect(state.x).toBe(90);
    expect(state.y).toBe(350);

    useInternalDrag.getState().clear();
    state = useInternalDrag.getState();
    expect(state.draggingIds).toEqual([]);
    expect(state.label).toBe("");
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(state.overCollectionId).toBeNull();
  });
});
