import { describe, expect, it } from "vitest";
import {
  buildPdfPageStats,
  detectReferencesStartPage,
  evaluatePageBudget,
} from "./pageBudget";

describe("pageBudget", () => {
  it("detects References / Bibliography heading page", () => {
    const pages = [
      "Abstract\n1 Introduction\nBody text...",
      "2 Method\nMore body text...",
      "References\n[1] Vaswani et al.",
      "[2] Devlin et al.",
    ];
    expect(detectReferencesStartPage(pages)).toBe(3);
  });

  it("detects numbered References heading", () => {
    const pages = ["Page 1", "8 References\n[1] Foo"];
    expect(detectReferencesStartPage(pages)).toBe(2);
  });

  it("returns null when no References section exists", () => {
    expect(detectReferencesStartPage(["Intro", "Results"])).toBeNull();
  });

  it("evaluates body-only vs total page budgets accurately", () => {
    const stats = buildPdfPageStats(10, 9); // 8 body pages + 2 reference pages
    expect(stats.bodyPages).toBe(8);

    const bodyCheck = evaluatePageBudget(stats, { limit: 8, bodyOnly: true });
    expect(bodyCheck.status).toBe("tight");
    expect(bodyCheck.counted).toBe(8);
    expect(bodyCheck.refPages).toBe(2);

    const totalCheck = evaluatePageBudget(stats, { limit: 8, bodyOnly: false });
    expect(totalCheck.status).toBe("over");
    expect(totalCheck.counted).toBe(10);

    const okCheck = evaluatePageBudget(stats, { limit: 9, bodyOnly: true });
    expect(okCheck.status).toBe("ok");
  });
});
