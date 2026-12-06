import { describe, expect, it } from "vitest";
import { escapeLatexCell, generateLatexTable, parseTabularText } from "./latexTable";

describe("latexTable", () => {
  it("parses Excel/TSV and quoted CSV into rectangular grids", () => {
    expect(parseTabularText("Model\tAcc\nBaseline\t84.2\nOurs\t89.7")).toEqual([
      ["Model", "Acc"],
      ["Baseline", "84.2"],
      ["Ours", "89.7"],
    ]);

    expect(parseTabularText('Name,Notes\n"Alpha, v1","Uses ""fast"" mode"\nBeta,Simple')).toEqual([
      ["Name", "Notes"],
      ["Alpha, v1", 'Uses "fast" mode'],
      ["Beta", "Simple"],
    ]);
  });

  it("escapes LaTeX special characters cleanly", () => {
    expect(escapeLatexCell("95% gain & R_1 #1 $x$")).toBe(
      "95\\% gain \\& R\\_1 \\#1 \\$x\\$",
    );
  });

  it("generates booktabs LaTeX with right-aligned numeric columns and resizebox", () => {
    const tex = generateLatexTable(
      [
        ["Method", "BLEU", "Params"],
        ["RNN", "24.6", "60"],
        ["Transformer", "28.4", "65"],
      ],
      {
        caption: "WMT 14 results.",
        label: "tab:wmt",
        resizeToLinewidth: true,
        autoAlignNumeric: true,
      },
    );
    expect(tex).toContain("\\caption{WMT 14 results.}");
    expect(tex).toContain("\\label{tab:wmt}");
    expect(tex).toContain("\\resizebox{\\linewidth}{!}{%");
    expect(tex).toContain("\\begin{tabular}{lrr}");
    expect(tex).toContain("\\toprule");
    expect(tex).toContain("\\textbf{Method} & \\textbf{BLEU} & \\textbf{Params} \\\\");
    expect(tex).toContain("\\bottomrule");
  });
});
