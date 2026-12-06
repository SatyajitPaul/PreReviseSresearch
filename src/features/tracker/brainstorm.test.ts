import { describe, expect, it } from "vitest";
import { aiScoreTone } from "@/components/AiDetectorPanel";
import { extractSuggestedPackage } from "@/features/write/ProblemsPanel";
import { brainstormToLatexOutline } from "./BrainstormTab";
import type { BrainstormItem } from "@/lib/types";

describe("M9 helpers", () => {
  it("extracts suggested LaTeX packages cleanly", () => {
    expect(
      extractSuggestedPackage("Add \\usepackage{booktabs} to your preamble, or verify spelling."),
    ).toBe("\\usepackage{booktabs}");
    expect(extractSuggestedPackage("Escape literal ampersands as \\&.")).toBeNull();
  });

  it("classifies AI score tones accurately", () => {
    expect(aiScoreTone(null).label).toBe("Unscanned");
    expect(aiScoreTone(18).label).toBe("Low AI signal");
    expect(aiScoreTone(42).label).toBe("Moderate AI signal");
    expect(aiScoreTone(74).label).toBe("High AI signal");
  });

  it("exports non-dropped brainstorm items to a structured LaTeX outline", () => {
    const items: BrainstormItem[] = [
      {
        id: 1,
        projectId: 1,
        section: "contribution",
        title: "Sub-quadratic sparse attention",
        body: "Cuts memory by 3x.",
        status: "validated",
        position: 0,
        createdAt: "",
        modifiedAt: "",
      },
      {
        id: 2,
        projectId: 1,
        section: "contribution",
        title: "Dropped idea",
        body: "",
        status: "dropped",
        position: 1,
        createdAt: "",
        modifiedAt: "",
      },
      {
        id: 3,
        projectId: 1,
        section: "risk",
        title: "Short-context overhead",
        body: "Measure at L=128",
        status: "active",
        position: 0,
        createdAt: "",
        modifiedAt: "",
      },
    ];
    const tex = brainstormToLatexOutline("Efficient Attention", items);
    expect(tex).toContain("\\section{Introduction}");
    expect(tex).toContain("\\item \\textbf{Sub-quadratic sparse attention.} Cuts memory by 3x.");
    expect(tex).not.toContain("Dropped idea");
    expect(tex).toContain("\\section{Limitations}");
    expect(tex).toContain("Short-context overhead");
  });
});
